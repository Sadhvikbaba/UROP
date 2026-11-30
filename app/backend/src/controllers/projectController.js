const fs = require("fs");
const path = require("path");
const { query, isDbConnected, inMemoryStore } = require("../config/db");

// Targets file path in observability backend
const TARGETS_FILE = path.resolve(
  __dirname,
  "..",
  "..",
  "..",
  "observability",
  "backend",
  "targets",
  "targets.json"
);

// Sync target URL with Prometheus targets.json file
function syncTargetWithObservability(deployedUrl) {
  try {
    if (fs.existsSync(TARGETS_FILE)) {
      const content = JSON.parse(fs.readFileSync(TARGETS_FILE, "utf-8") || "[]");
      const exists = content.some(
        (item) => item.targets && item.targets.includes(deployedUrl)
      );

      if (!exists) {
        content.push({
          targets: [deployedUrl],
          labels: {
            job: "blackbox",
            instance: deployedUrl,
          },
        });
        fs.writeFileSync(TARGETS_FILE, JSON.stringify(content, null, 2));
        console.log(`[Observability Sync] Added ${deployedUrl} to targets.json`);
      }
    }
  } catch (err) {
    console.warn(`[Observability Sync Warning] Could not sync targets.json: ${err.message}`);
  }
}

// 1. Create / Onboard new Project
async function createProject(req, res) {
  try {
    const { name, repoOwner, repoName, defaultBranch, deployedUrl } = req.body;
    const userId = req.user.id;

    if (!name || !repoOwner || !repoName || !deployedUrl) {
      return res.status(400).json({
        error: "Missing required fields",
        message:
          "Project name, GitHub repository (owner/name), and deployed site URL are required.",
      });
    }

    // Validate URL
    const cleanUrl = deployedUrl.trim();
    if (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://")) {
      return res.status(400).json({
        error: "Invalid Deployed URL",
        message:
          "Deployed site URL must start with http:// or https:// (e.g. https://my-app.vercel.app)",
      });
    }

    const branch = defaultBranch ? defaultBranch.trim() : "main";

    let project = null;

    if (isDbConnected()) {
      const result = await query(
        `INSERT INTO projects (user_id, name, repo_owner, repo_name, default_branch, deployed_url, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'HEALTHY')
         RETURNING id, user_id, name, repo_owner, repo_name, default_branch, deployed_url, status, created_at`,
        [userId, name.trim(), repoOwner.trim(), repoName.trim(), branch, cleanUrl]
      );
      project = result.rows[0];
    } else {
      project = {
        id: inMemoryStore.projects.length + 1,
        user_id: userId,
        name: name.trim(),
        repo_owner: repoOwner.trim(),
        repo_name: repoName.trim(),
        default_branch: branch,
        deployed_url: cleanUrl,
        status: "HEALTHY",
        created_at: new Date(),
      };
      inMemoryStore.projects.push(project);
    }

    // Sync target with Prometheus targets.json
    syncTargetWithObservability(cleanUrl);

    return res.status(201).json({
      success: true,
      message: "Project successfully onboarded to Sweeyam Observability",
      project,
    });
  } catch (err) {
    console.error("[Create Project Error]", err);
    return res.status(500).json({
      error: "Failed to create project",
      message: err.message,
    });
  }
}

// 2. Get All Projects for Authenticated User
async function getProjects(req, res) {
  try {
    const userId = req.user.id;
    let projects = [];

    if (isDbConnected()) {
      const result = await query(
        `SELECT p.*, 
          COALESCE(json_agg(a.*) FILTER (WHERE a.id IS NOT NULL AND a.status = 'OPEN'), '[]') as open_anomalies
         FROM projects p
         LEFT JOIN anomalies a ON a.project_id = p.id
         WHERE p.user_id = $1
         GROUP BY p.id
         ORDER BY p.created_at DESC`,
        [userId]
      );
      projects = result.rows;
    } else {
      projects = inMemoryStore.projects
        .filter((p) => p.user_id === userId)
        .map((p) => {
          const open_anomalies = inMemoryStore.anomalies.filter(
            (a) => a.project_id === p.id && a.status === "OPEN"
          );
          return {
            ...p,
            open_anomalies,
          };
        });
    }

    return res.json({
      success: true,
      count: projects.length,
      projects,
    });
  } catch (err) {
    console.error("[Get Projects Error]", err);
    return res.status(500).json({
      error: "Failed to retrieve projects",
      message: err.message,
    });
  }
}

// 3. Delete Project
async function deleteProject(req, res) {
  try {
    const projectId = parseInt(req.params.id, 10);
    const userId = req.user.id;

    if (isDbConnected()) {
      await query("DELETE FROM projects WHERE id = $1 AND user_id = $2", [
        projectId,
        userId,
      ]);
    } else {
      const idx = inMemoryStore.projects.findIndex(
        (p) => p.id === projectId && p.user_id === userId
      );
      if (idx !== -1) inMemoryStore.projects.splice(idx, 1);
    }

    return res.json({ success: true, message: "Project deleted successfully" });
  } catch (err) {
    return res.status(500).json({ error: "Failed to delete project" });
  }
}

module.exports = {
  createProject,
  getProjects,
  deleteProject,
};
