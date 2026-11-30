const { Pool } = require("pg");
const dotenv = require("dotenv");

dotenv.config();

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgres://${process.env.DB_USER || "postgres"}:${
      process.env.DB_PASSWORD || "postgres"
    }@${process.env.DB_HOST || "localhost"}:${
      process.env.DB_PORT || 5432
    }/${process.env.DB_NAME || "sweeyam_db"}`,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

// In-memory fallback cache in case Postgres is not ready or for standalone dev
const inMemoryStore = {
  users: [],
  projects: [],
  anomalies: [],
  repairs: [],
};

let isConnected = false;

// Initialize Database Tables
async function initDB() {
  try {
    const client = await pool.connect();
    isConnected = true;
    console.log("✅ [Database] Successfully connected to PostgreSQL");

    // 1. Users Table
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        github_token TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 2. Projects Table
    await client.query(`
      CREATE TABLE IF NOT EXISTS projects (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        repo_owner VARCHAR(255) NOT NULL,
        repo_name VARCHAR(255) NOT NULL,
        default_branch VARCHAR(100) DEFAULT 'main',
        deployed_url TEXT NOT NULL,
        status VARCHAR(50) DEFAULT 'HEALTHY',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 3. Anomalies Table
    await client.query(`
      CREATE TABLE IF NOT EXISTS anomalies (
        id SERIAL PRIMARY KEY,
        project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
        target_url TEXT NOT NULL,
        fused_score NUMERIC(4,3),
        reasons TEXT,
        status VARCHAR(50) DEFAULT 'OPEN',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 4. Repairs Table
    await client.query(`
      CREATE TABLE IF NOT EXISTS repairs (
        id SERIAL PRIMARY KEY,
        anomaly_id INTEGER REFERENCES anomalies(id) ON DELETE CASCADE,
        project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
        diff_content TEXT,
        repaired_files JSONB,
        commit_sha VARCHAR(100),
        pr_url TEXT,
        status VARCHAR(50) DEFAULT 'PENDING',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    client.release();
    console.log("✅ [Database] Tables verified & initialized successfully");
  } catch (err) {
    isConnected = false;
    console.warn(
      `⚠️ [Database] PostgreSQL is unavailable (${err.message}). Using resilient in-memory database store.`
    );
  }
}

// Resilient query wrapper
async function query(text, params = []) {
  if (isConnected) {
    try {
      return await pool.query(text, params);
    } catch (err) {
      console.error("[Database Query Error]", err.message);
      throw err;
    }
  }
  return null;
}

module.exports = {
  pool,
  query,
  initDB,
  isDbConnected: () => isConnected,
  inMemoryStore,
};
