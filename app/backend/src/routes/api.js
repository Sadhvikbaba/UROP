const express = require("express");
const router = express.Router();
const { authenticateToken } = require("../middleware/auth");
const authController = require("../controllers/authController");
const githubController = require("../controllers/githubController");
const projectController = require("../controllers/projectController");
const anomalyController = require("../controllers/anomalyController");
const repairController = require("../controllers/repairController");

// --- 1. Auth Routes (Public) ---
router.post("/auth/register", authController.register);
router.post("/auth/login", authController.login);

// --- 2. User & Profile Routes (Protected) ---
router.get("/auth/me", authenticateToken, authController.getProfile);
router.post("/auth/github-token", authenticateToken, authController.updateGithubToken);

// --- 3. GitHub Integration Routes (Protected) ---
router.get("/github/repositories", authenticateToken, githubController.getRepositories);
router.get("/github/repositories/:owner/:repo/branches", authenticateToken, githubController.getBranches);

// --- 4. Project Management Routes (Protected) ---
router.post("/projects", authenticateToken, projectController.createProject);
router.get("/projects", authenticateToken, projectController.getProjects);
router.delete("/projects/:id", authenticateToken, projectController.deleteProject);

// --- 5. Anomaly Ingestion & Retrieval ---
// Webhook for ML Anomaly Engine or alerting services (Public / Service Auth)
router.post("/anomalies/webhook", anomalyController.reportAnomaly);
router.post("/anomalies", anomalyController.reportAnomaly);
router.get("/anomalies", authenticateToken, anomalyController.getAnomalies);
router.get("/queue/status", anomalyController.getQueueStatus);

// --- 6. Gemini AI Code Repair & GitHub Commit (Protected) ---
router.post("/repairs/generate", authenticateToken, repairController.generateRepair);
router.post("/repairs/apply", authenticateToken, repairController.applyRepairToGithub);

module.exports = router;
