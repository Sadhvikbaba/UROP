const Redis = require("ioredis");

const QUEUE_NAME = process.env.REDIS_QUEUE_NAME || "sweeyam:repair_queue";
const inMemoryQueue = [];

let producerClient = null;
let consumerClient = null;
let redisAvailable = false;
let warnedUnavailable = false;
let consumerRunning = false;
let activeHandler = null;
let drainingInMemory = false;

function buildRedisClient(name) {
  const options = {
    maxRetriesPerRequest: 1,
    connectTimeout: 2500,
    lazyConnect: true,
    retryStrategy(times) {
      // Back off up to 10s between reconnect attempts so local dev without Docker stays quiet
      return Math.min(times * 1000, 10000);
    },
  };

  const client = process.env.REDIS_URL
    ? new Redis(process.env.REDIS_URL, options)
    : new Redis({
        host: process.env.REDIS_HOST || "127.0.0.1",
        port: parseInt(process.env.REDIS_PORT || "6379", 10),
        password: process.env.REDIS_PASSWORD || undefined,
        ...options,
      });

  client.on("ready", () => {
    redisAvailable = true;
    warnedUnavailable = false;
    console.log(`✅ [Redis Queue:${name}] Connected to Redis (${QUEUE_NAME})`);
  });

  client.on("error", (err) => {
    redisAvailable = false;
    if (!warnedUnavailable) {
      warnedUnavailable = true;
      console.warn(
        `⚠️ [Redis Queue] Redis unavailable (${err.message}). Using resilient in-memory fallback queue.`
      );
    }
  });

  client.on("close", () => {
    redisAvailable = false;
  });

  return client;
}

async function ensureProducer() {
  if (!producerClient) {
    producerClient = buildRedisClient("producer");
    try {
      await producerClient.connect();
    } catch {
      // Handled gracefully by error listener and fallback queue
    }
  }
  return producerClient;
}

async function drainInMemoryQueue() {
  if (drainingInMemory || !activeHandler) return;
  drainingInMemory = true;
  try {
    while (inMemoryQueue.length > 0 && consumerRunning) {
      const task = inMemoryQueue.shift();
      try {
        await activeHandler(task);
      } catch (err) {
        console.error("[AI Worker Fallback Error]", err.message);
      }
    }
  } finally {
    drainingInMemory = false;
  }
}

/**
 * Enqueues an anomaly repair task onto Redis (or in-memory fallback if Redis is offline).
 */
async function enqueueRepairTask(task) {
  const payload = {
    ...task,
    queuedAt: task.queuedAt || new Date().toISOString(),
  };

  const client = await ensureProducer();
  if (client && client.status === "ready") {
    try {
      const queueLength = await client.rpush(QUEUE_NAME, JSON.stringify(payload));
      console.log(`📥 [Redis Queue] Enqueued repair task for ${payload.targetUrl || payload.projectId} (depth=${queueLength})`);
      return {
        queued: true,
        mode: "redis",
        queueName: QUEUE_NAME,
        queueLength,
      };
    } catch (err) {
      console.warn(`[Redis Queue] Push failed (${err.message}), using in-memory fallback`);
    }
  }

  inMemoryQueue.push(payload);
  console.log(`📥 [In-Memory Queue] Enqueued repair task for ${payload.targetUrl || payload.projectId} (depth=${inMemoryQueue.length})`);
  // Trigger immediate processing if worker is running in-process
  setImmediate(() => {
    drainInMemoryQueue().catch(() => {});
  });

  return {
    queued: true,
    mode: "in_memory_fallback",
    queueName: QUEUE_NAME,
    queueLength: inMemoryQueue.length,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function consumeLoop() {
  if (!consumerClient) {
    consumerClient = buildRedisClient("worker");
    try {
      await consumerClient.connect();
    } catch {
      // Will retry in loop
    }
  }

  while (consumerRunning) {
    if (inMemoryQueue.length > 0) {
      await drainInMemoryQueue();
    }

    if (consumerClient && consumerClient.status === "ready") {
      try {
        const result = await consumerClient.blpop(QUEUE_NAME, 5);
        if (result && result[1]) {
          const task = JSON.parse(result[1]);
          await activeHandler(task);
        }
      } catch (err) {
        if (consumerRunning) {
          console.warn(`[Redis Worker Loop Warning] ${err.message}`);
          await sleep(2000);
        }
      }
    } else {
      await sleep(2000);
    }
  }
}

function startQueueConsumer(handler) {
  if (consumerRunning) return;
  activeHandler = handler;
  consumerRunning = true;
  console.log(`🤖 [Redis Queue] Starting AI repair worker consumer on "${QUEUE_NAME}"`);
  consumeLoop().catch((err) => {
    console.error("[Redis Worker Fatal Error]", err);
    consumerRunning = false;
  });
}

async function stopQueueConsumer() {
  consumerRunning = false;
  const clients = [producerClient, consumerClient].filter(Boolean);
  for (const client of clients) {
    try {
      await client.quit();
    } catch {
      client.disconnect();
    }
  }
  producerClient = null;
  consumerClient = null;
}

async function getQueueStatus() {
  const client = await ensureProducer();
  let redisLength = null;
  const connected = Boolean(client && client.status === "ready");
  if (connected) {
    try {
      redisLength = await client.llen(QUEUE_NAME);
    } catch {
      redisLength = null;
    }
  }

  return {
    queueName: QUEUE_NAME,
    redisConnected: connected,
    redisQueueLength: redisLength,
    inMemoryQueueLength: inMemoryQueue.length,
    workerRunning: consumerRunning,
    mode: connected ? "redis" : "in_memory_fallback",
  };
}

module.exports = {
  QUEUE_NAME,
  enqueueRepairTask,
  startQueueConsumer,
  stopQueueConsumer,
  getQueueStatus,
  isRedisAvailable: () => redisAvailable,
};

