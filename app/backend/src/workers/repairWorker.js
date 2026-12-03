const dotenv = require("dotenv");
dotenv.config();

const { query, initDB, isDbConnected, inMemoryStore } = require("../config/db");
const redisQueueService = require("../services/redisQueueService");
const repairService = require("../services/repairService");

async function resolveProjectAndAnomaly(task) {
  const { anomalyId, projectId, targetUrl, fusedScore, reasons } = task;
  let project = null;
  let anomaly = null;

  if (isDbConnected()) {
    if (anomalyId) {
      const aRes = await query(
        `SELECT a.*, p.id as proj_id, p.name as project_name, p.repo_owner, p.repo_name, p.default_branch, p.deployed_url, p.user_id
         FROM anomalies a
         JOIN projects p ON p.id = a.project_id
         WHERE a.id = $1`,
        [anomalyId]
      );
      if (aRes && aRes.rows.length > 0) {
        anomaly = aRes.rows[0];
        project = anomaly;
      }
    }

    if (!project && projectId) {
      const pRes = await query("SELECT * FROM projects WHERE id = $1", [projectId]);
      if (pRes && pRes.rows.length > 0) project = pRes.rows[0];
    }

    if (!project && targetUrl) {
      const cleanTarget = targetUrl.trim();
      const pRes = await query(
        `SELECT * FROM projects WHERE RTRIM(LOWER(deployed_url), '/') = RTRIM(LOWER($1), '/') LIMIT 1`,
        [cleanTarget]
      );
      if (pRes && pRes.rows.length > 0) project = pRes.rows[0];
    }

    // If task was pushed directly from ML to Redis without going through the webhook, create the anomaly row
    if (project && !anomaly) {
      const projId = project.proj_id || project.id;
      const anomRes = await query(
        `INSERT INTO anomalies (project_id, target_url, fused_score, reasons, status)
         VALUES ($1, $2, $3, $4, 'OPEN')
         RETURNING *`,
        [
          projId,
          targetUrl || project.deployed_url,
          fusedScore || 0.85,
          reasons || "Anomaly detected via Redis queue",
        ]
      );
      anomaly = anomRes.rows[0];
      await query("UPDATE projects SET status = 'ANOMALY' WHERE id = $1", [projId]);
    }
  } else {
    if (anomalyId) {
      anomaly = inMemoryStore.anomalies.find((a) => a.id === parseInt(anomalyId, 10));
      if (anomaly) {
        project = inMemoryStore.projects.find((p) => p.id === anomaly.project_id);
      }
    }

    if (!project && projectId) {
      project = inMemoryStore.projects.find((p) => p.id === parseInt(projectId, 10));
    }

    if (!project && targetUrl) {
      const cleanTarget = targetUrl.trim().replace(/\/+$/, "").toLowerCase();
      project = inMemoryStore.projects.find(
        (p) => p.deployed_url.replace(/\/+$/, "").toLowerCase() === cleanTarget
      );
    }

    if (project && !anomaly) {
      anomaly = {
        id: inMemoryStore.anomalies.length + 1,
        project_id: project.id,
        target_url: targetUrl || project.deployed_url,
        fused_score: fusedScore || 0.85,
        reasons: reasons || "Anomaly detected via Redis queue",
        status: "OPEN",
        created_at: new Date(),
      };
      inMemoryStore.anomalies.push(anomaly);
      project.status = "ANOMALY";
    }
  }

  return { project, anomaly };
}

/**
 * Processes a single queued anomaly task by invoking Gemini AI code repair synthesis.
 */
async function processAnomalyTask(task) {
  console.log(`🤖 [AI Worker] Picked up anomaly task:`, {
    anomalyId: task.anomalyId || null,
    projectId: task.projectId || null,
    targetUrl: task.targetUrl || null,
  });

  const { project, anomaly } = await resolveProjectAndAnomaly(task);
  if (!project) {
    console.warn(
      `⚠️ [AI Worker] Skipping task: no registered project matched targetUrl="${task.targetUrl}"`
    );
    return null;
  }

  if (anomaly) {
    const existing = await repairService.findExistingPendingRepair(anomaly.id);
    if (existing) {
      console.log(
        `ℹ️ [AI Worker] Pending repair #${existing.id} already exists for anomaly #${anomaly.id}; skipping duplicate generation.`
      );
      return existing;
    }
  }

  const result = await repairService.createRepairForAnomaly({
    anomaly,
    project,
  });

  console.log(
    `✅ [AI Worker] Generated AI repair #${result.repairRecord.id} for ${result.project.repo} (anomaly #${anomaly ? anomaly.id : "N/A"})`
  );
  return result.repairRecord;
}

function startRepairWorker() {
  redisQueueService.startQueueConsumer(processAnomalyTask);
}

async function stopRepairWorker() {
  await redisQueueService.stopQueueConsumer();
}

// Allow running as a standalone worker process (`npm run worker`)
if (require.main === module) {
  (async () => {
    await initDB();
    startRepairWorker();
  })();
}

module.exports = {
  processAnomalyTask,
  startRepairWorker,
  stopRepairWorker,
};

