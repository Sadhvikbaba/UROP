const { query, isDbConnected, inMemoryStore } = require("../config/db");
const emailService = require("../services/emailService");
const redisQueueService = require("../services/redisQueueService");

// 1. Ingest Anomaly (from ML Model or Alert Hook)
async function reportAnomaly(req, res) {
  try {
    const { targetUrl, fusedScore, reasons } = req.body;

    if (!targetUrl) {
      return res.status(400).json({ error: "targetUrl is required" });
    }

    const cleanTarget = targetUrl.trim();
    let project = null;
    let user = null;

    // Find matching project (normalize trailing slashes and case)
    if (isDbConnected()) {
      const projRes = await query(
        `SELECT p.*, u.email as user_email 
         FROM projects p 
         JOIN users u ON u.id = p.user_id 
         WHERE RTRIM(LOWER(p.deployed_url), '/') = RTRIM(LOWER($1), '/')
         LIMIT 1`,
        [cleanTarget]
      );

      if (projRes && projRes.rows.length > 0) {
        project = projRes.rows[0];
      }
    } else {
      const normalizedTarget = cleanTarget.replace(/\/+$/, "").toLowerCase();
      project = inMemoryStore.projects.find(
        (p) => p.deployed_url.replace(/\/+$/, "").toLowerCase() === normalizedTarget
      );
      if (project) {
        user = inMemoryStore.users.find((u) => u.id === project.user_id);
        if (user) project.user_email = user.email;
      }
    }

    if (!project) {
      return res.status(404).json({
        error: "Project not found",
        message: `No project registered with deployed URL "${cleanTarget}".`,
      });
    }

    let anomaly = null;

    if (isDbConnected()) {
      const anomRes = await query(
        `INSERT INTO anomalies (project_id, target_url, fused_score, reasons, status)
         VALUES ($1, $2, $3, $4, 'OPEN')
         RETURNING *`,
        [project.id, cleanTarget, fusedScore || 0.85, reasons || "Critical anomaly detected"]
      );
      anomaly = anomRes.rows[0];

      // Update project status to ANOMALY
      await query("UPDATE projects SET status = 'ANOMALY' WHERE id = $1", [
        project.id,
      ]);
    } else {
      anomaly = {
        id: inMemoryStore.anomalies.length + 1,
        project_id: project.id,
        target_url: cleanTarget,
        fused_score: fusedScore || 0.85,
        reasons: reasons || "Critical anomaly detected",
        status: "OPEN",
        created_at: new Date(),
      };
      inMemoryStore.anomalies.push(anomaly);
      project.status = "ANOMALY";
    }

    // Trigger Notification Email to User
    if (project.user_email) {
      await emailService.sendAnomalyAlert({
        userEmail: project.user_email,
        projectName: project.name,
        targetUrl: cleanTarget,
        fusedScore: fusedScore || 0.85,
        reasons: reasons || "Critical anomaly detected",
        anomalyId: anomaly.id,
      });
    }

    // Enqueue anomaly repair task in Redis queue for asynchronous AI worker processing
    const queueInfo = await redisQueueService.enqueueRepairTask({
      source: "backend_webhook",
      anomalyId: anomaly.id,
      projectId: project.id,
      userId: project.user_id,
      targetUrl: cleanTarget,
      fusedScore: fusedScore || 0.85,
      reasons: reasons || "Critical anomaly detected",
    });

    return res.status(201).json({
      success: true,
      message: "Anomaly logged, notification sent, and repair task queued",
      anomaly,
      notifiedEmail: project.user_email,
      queue: queueInfo,
    });
  } catch (err) {
    console.error("[Report Anomaly Error]", err);
    return res.status(500).json({ error: "Failed to report anomaly", message: err.message });
  }
}

// 2. Get Anomalies for User
async function getAnomalies(req, res) {
  try {
    const userId = req.user.id;
    let anomalies = [];

    if (isDbConnected()) {
      const result = await query(
        `SELECT a.*, p.name as project_name, p.repo_owner, p.repo_name, p.default_branch
         FROM anomalies a
         JOIN projects p ON p.id = a.project_id
         WHERE p.user_id = $1
         ORDER BY a.created_at DESC`,
        [userId]
      );
      anomalies = result.rows;
    } else {
      const userProjects = inMemoryStore.projects.filter(
        (p) => p.user_id === userId
      );
      const projIds = userProjects.map((p) => p.id);
      anomalies = inMemoryStore.anomalies
        .filter((a) => projIds.includes(a.project_id))
        .map((a) => {
          const proj = userProjects.find((p) => p.id === a.project_id);
          return {
            ...a,
            project_name: proj ? proj.name : "Unknown",
            repo_owner: proj ? proj.repo_owner : "",
            repo_name: proj ? proj.repo_name : "",
            default_branch: proj ? proj.default_branch : "main",
          };
        });
    }

    return res.json({ success: true, count: anomalies.length, anomalies });
  } catch (err) {
    return res.status(500).json({ error: "Failed to retrieve anomalies" });
  }
}

// 3. Get Redis Queue & Worker Status
async function getQueueStatus(req, res) {
  try {
    const status = await redisQueueService.getQueueStatus();
    return res.json({ success: true, ...status });
  } catch (err) {
    return res.status(500).json({ error: "Failed to check queue status", message: err.message });
  }
}

module.exports = {
  reportAnomaly,
  getAnomalies,
  getQueueStatus,
};
