const express = require("express");
const cors = require("cors");
const path = require("path");
const dotenv = require("dotenv");
const { initDB } = require("./config/db");
const apiRoutes = require("./routes/api");
const { startRepairWorker } = require("./workers/repairWorker");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4001;

// Middleware
app.use(cors());
app.use(express.json());

// Serve Frontend Static Files (Check for Vite build output in dist)
const FRONTEND_DIR = path.resolve(__dirname, "..", "..", "frontend");
const DIST_DIR = path.join(FRONTEND_DIR, "dist");
const fs = require("fs");

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
} else {
  app.use(express.static(FRONTEND_DIR));
}

// API Routes
app.use("/api", apiRoutes);

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    service: "Sweeyam Main Service",
    timestamp: new Date(),
  });
});

// Fallback to index.html for SPA routing
app.get("*", (req, res) => {
  if (fs.existsSync(path.join(DIST_DIR, "index.html"))) {
    res.sendFile(path.join(DIST_DIR, "index.html"));
  } else {
    res.sendFile(path.join(FRONTEND_DIR, "index.html"));
  }
});

// Start Server & Initialize Database
async function start() {
  await initDB();
  if (process.env.DISABLE_EMBEDDED_WORKER !== "true") {
    startRepairWorker();
  }
  app.listen(PORT, () => {
    console.log(`========================================================`);
    console.log(`🚀 Sweeyam Main Service Backend running on port ${PORT}`);
    console.log(`🌐 Web App Dashboard: http://localhost:${PORT}`);
    console.log(`🔌 API Endpoints Base: http://localhost:${PORT}/api`);
    console.log(`========================================================`);
  });
}

start();
