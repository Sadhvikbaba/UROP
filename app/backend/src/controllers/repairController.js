const { query, isDbConnected, inMemoryStore } = require("../config/db");
const githubService = require("../services/githubService");
const repairService = require("../services/repairService");
const { getUserToken } = require("./githubController");

// 1. Generate AI Code Repair (Step 1 of "Correct It")
async function generateRepair(req, res) {
  try {
    const { anomalyId, projectId, forceRegenerate } = req.body;
    const userId = req.user.id;

    if (!anomalyId && !projectId) {
      return res.status(400).json({
        error: "Missing parameters",
        message: "Either anomalyId or projectId must be provided",
      });
    }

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
      } else if (projectId) {
        const pRes = await query("SELECT * FROM projects WHERE id = $1", [
          projectId,
        ]);
        if (pRes && pRes.rows.length > 0) project = pRes.rows[0];
      }
    } else {
      if (anomalyId) {
        anomaly = inMemoryStore.anomalies.find((a) => a.id === parseInt(anomalyId, 10));
        if (anomaly) {
          project = inMemoryStore.projects.find((p) => p.id === anomaly.project_id);
        }
      } else if (projectId) {
        project = inMemoryStore.projects.find((p) => p.id === parseInt(projectId, 10));
      }
    }

    if (!project) {
      return res.status(404).json({ error: "Project or Anomaly not found" });
    }

    const resolvedProjId = project.proj_id || project.project_id || project.id;

    // Return pre-generated repair from Redis AI worker if available
    if (anomaly && !forceRegenerate) {
      const existingRepair = await repairService.findExistingPendingRepair(anomaly.id);
      if (existingRepair) {
        const parsedFiles = Array.isArray(existingRepair.repaired_files)
          ? existingRepair.repaired_files
          : typeof existingRepair.repaired_files === "string"
          ? JSON.parse(existingRepair.repaired_files)
          : [];

        return res.json({
          success: true,
          cachedByWorker: true,
          repairId: existingRepair.id,
          project: {
            id: resolvedProjId,
            name: project.name || project.project_name,
            repo: `${project.repo_owner}/${project.repo_name}`,
            branch: project.default_branch || "main",
          },
          rootCauseAnalysis: anomaly.reasons || "Root cause analyzed by background AI worker.",
          suggestedCommitMessage: `fix(${project.name || project.project_name}): automated anomaly repair by Sweeyam AI`,
          repairedFiles: parsedFiles,
          diffSummary: existingRepair.diff_content,
        });
      }
    }

    const { repairRecord, repairPatch, project: projectSummary } =
      await repairService.createRepairForAnomaly({
        anomaly,
        project,
        githubToken: req.headers["x-github-token"] || null,
      });

    return res.json({
      success: true,
      repairId: repairRecord.id,
      project: projectSummary,
      ...repairPatch,
    });
  } catch (err) {
    console.error("[Generate Repair Error]", err);
    return res.status(500).json({
      error: "Failed to generate AI repair",
      message: err.message,
    });
  }
}

// 2. Commit & Apply Repair directly to GitHub
async function applyRepairToGithub(req, res) {
  try {
    const { repairId, commitMessage, createPR } = req.body;
    const userId = req.user.id;

    if (!repairId) {
      return res.status(400).json({ error: "repairId is required" });
    }

    let repair = null;
    let project = null;

    if (isDbConnected()) {
      const rRes = await query(
        `SELECT r.*, p.repo_owner, p.repo_name, p.default_branch, p.user_id, p.id as proj_id
         FROM repairs r
         JOIN projects p ON p.id = r.project_id
         WHERE r.id = $1`,
        [repairId]
      );
      if (rRes && rRes.rows.length > 0) {
        repair = rRes.rows[0];
        project = repair;
      }
    } else {
      repair = inMemoryStore.repairs.find((r) => r.id === parseInt(repairId, 10));
      if (repair) {
        project = inMemoryStore.projects.find((p) => p.id === repair.project_id);
      }
    }

    if (!repair || !project) {
      return res.status(404).json({ error: "Repair record not found" });
    }

    const token = await getUserToken(userId, req.headers["x-github-token"]);
    if (!token) {
      return res.status(400).json({
        error: "GitHub Token Missing",
        message: "Please configure your GitHub Personal Access Token to commit changes.",
      });
    }

    const filesToUpdate = Array.isArray(repair.repaired_files)
      ? repair.repaired_files
      : typeof repair.repaired_files === "string"
      ? JSON.parse(repair.repaired_files)
      : [];

    let githubResult = null;

    if (createPR) {
      // Create PR flow
      githubResult = await githubService.createRepairPullRequest(
        token,
        project.repo_owner,
        project.repo_name,
        project.default_branch || "main",
        filesToUpdate,
        commitMessage || "fix: automated anomaly repair by Sweeyam AI",
        repair.diff_content || "Sweeyam AI automated bug repair"
      );
    } else {
      // Direct commit flow (commit each file to default branch)
      for (const file of filesToUpdate) {
        githubResult = await githubService.commitFile(
          token,
          project.repo_owner,
          project.repo_name,
          file.path,
          file.content,
          commitMessage || `fix(${file.path}): automated repair by Sweeyam AI`,
          project.default_branch || "main"
        );
      }
    }

    // Mark Repair and Anomaly as RESOLVED
    if (isDbConnected()) {
      await query(
        "UPDATE repairs SET status = 'RESOLVED', commit_sha = $1, pr_url = $2 WHERE id = $3",
        [githubResult.commitSha || null, githubResult.prUrl || null, repair.id]
      );
      if (repair.anomaly_id) {
        await query("UPDATE anomalies SET status = 'RESOLVED' WHERE id = $1", [
          repair.anomaly_id,
        ]);
      }
      await query("UPDATE projects SET status = 'HEALTHY' WHERE id = $1", [
        project.proj_id || project.id,
      ]);
    } else {
      repair.status = "RESOLVED";
      repair.commit_sha = githubResult.commitSha || null;
      repair.pr_url = githubResult.prUrl || null;
      if (repair.anomaly_id) {
        const anom = inMemoryStore.anomalies.find((a) => a.id === repair.anomaly_id);
        if (anom) anom.status = "RESOLVED";
      }
      const p = inMemoryStore.projects.find((p) => p.id === repair.project_id);
      if (p) p.status = "HEALTHY";
    }

    return res.json({
      success: true,
      message: createPR
        ? "Pull request opened successfully on GitHub"
        : "Automated fix committed directly to repository on GitHub",
      result: githubResult,
    });
  } catch (err) {
    console.error("[Apply Repair Error]", err);
    return res.status(500).json({
      error: "Failed to apply repair to GitHub",
      message: err.message,
    });
  }
}

module.exports = {
  generateRepair,
  applyRepairToGithub,
};
