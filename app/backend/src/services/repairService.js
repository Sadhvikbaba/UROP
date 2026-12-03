const { query, isDbConnected, inMemoryStore } = require("../config/db");
const githubService = require("./githubService");
const geminiService = require("./geminiService");
const { getUserToken } = require("../controllers/githubController");

/**
 * Checks if a PENDING repair already exists for the given anomaly ID.
 */
async function findExistingPendingRepair(anomalyId) {
  if (!anomalyId) return null;

  if (isDbConnected()) {
    const res = await query(
      `SELECT * FROM repairs WHERE anomaly_id = $1 AND status = 'PENDING' ORDER BY created_at DESC LIMIT 1`,
      [anomalyId]
    );
    return res && res.rows.length > 0 ? res.rows[0] : null;
  }

  const parsedId = parseInt(anomalyId, 10);
  return (
    inMemoryStore.repairs.find(
      (r) => r.anomaly_id === parsedId && r.status === "PENDING"
    ) || null
  );
}

/**
 * Fetches repository files from GitHub, synthesizes a repair patch via Gemini AI,
 * and persists the repair record as PENDING.
 */
async function createRepairForAnomaly({ anomaly = null, project, githubToken = null }) {
  if (!project) {
    throw new Error("Project is required to generate a repair");
  }

  const projectId = project.proj_id || project.project_id || project.id;
  const token = await getUserToken(project.user_id, githubToken);

  let filesToInspect = [];
  if (token) {
    try {
      const tree = await githubService.getRepoTree(
        token,
        project.repo_owner,
        project.repo_name,
        project.default_branch || "main"
      );

      const primaryFiles = tree
        .filter(
          (f) =>
            (f.path.endsWith(".js") ||
              f.path.endsWith(".ts") ||
              f.path.endsWith(".py") ||
              f.path.endsWith(".html") ||
              f.path.endsWith(".json")) &&
            !f.path.includes("node_modules") &&
            !f.path.includes("package-lock")
        )
        .slice(0, 5);

      for (const f of primaryFiles) {
        try {
          const contentObj = await githubService.getFileContent(
            token,
            project.repo_owner,
            project.repo_name,
            f.path,
            project.default_branch || "main"
          );
          filesToInspect.push(contentObj);
        } catch (e) {
          console.warn(`[File Fetch Warning] ${f.path}: ${e.message}`);
        }
      }
    } catch (err) {
      console.warn(`[GitHub Tree Warning] ${err.message}`);
    }
  }

  if (filesToInspect.length === 0) {
    filesToInspect.push({
      path: "server.js",
      content: `// Sample application entrypoint\nconst express = require('express');\nconst app = express();\n\napp.get('/', (req, res) => {\n  res.send('Running');\n});\n\napp.listen(3000);`,
    });
  }

  const diagnosis = anomaly
    ? `${anomaly.reasons} (Target URL: ${anomaly.target_url})`
    : `High error rate and 500 responses on ${project.deployed_url}`;

  const repairPatch = await geminiService.generateRepairPatch({
    projectName: project.name || project.project_name,
    repoOwner: project.repo_owner,
    repoName: project.repo_name,
    errorDiagnosis: diagnosis,
    targetUrl: project.deployed_url,
    files: filesToInspect,
  });

  let repairRecord = null;
  const anomalyIdVal = anomaly ? anomaly.id : null;

  if (isDbConnected()) {
    const repRes = await query(
      `INSERT INTO repairs (anomaly_id, project_id, diff_content, repaired_files, status)
       VALUES ($1, $2, $3, $4, 'PENDING')
       RETURNING *`,
      [
        anomalyIdVal,
        projectId,
        repairPatch.diffSummary,
        JSON.stringify(repairPatch.repairedFiles),
      ]
    );
    repairRecord = repRes.rows[0];
  } else {
    repairRecord = {
      id: inMemoryStore.repairs.length + 1,
      anomaly_id: anomalyIdVal,
      project_id: projectId,
      diff_content: repairPatch.diffSummary,
      repaired_files: repairPatch.repairedFiles,
      status: "PENDING",
      created_at: new Date(),
    };
    inMemoryStore.repairs.push(repairRecord);
  }

  return {
    repairRecord,
    repairPatch,
    project: {
      id: projectId,
      name: project.name || project.project_name,
      repo: `${project.repo_owner}/${project.repo_name}`,
      branch: project.default_branch || "main",
    },
  };
}

module.exports = {
  findExistingPendingRepair,
  createRepairForAnomaly,
};

