const http = require("http");
const fs = require("fs");
const path = require("path");
const url = require("url");

const PORT = process.env.PORT || 5000;
const INDEX_HTML = path.join(__dirname, "index.html");

// Server Chaos State
let state = {
  statusCode: 200,
  latencyMs: 0,
  statusMessage: "OK",
};

const requestHandler = (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  // Set CORS headers
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  // Chaos Control APIs (called from UI buttons)
  if (req.method === "POST" && pathname === "/api/chaos/status") {
    const code = parseInt(parsedUrl.query.code || "200", 10);
    const message = parsedUrl.query.message || "Simulated Status";
    state.statusCode = code;
    state.statusMessage = message;

    console.error(`[CHAOS ALERT] Server status changed to HTTP ${code} - ${message}`);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: true, state }));
    return;
  }

  if (req.method === "POST" && pathname === "/api/chaos/latency") {
    const ms = parseInt(parsedUrl.query.ms || "0", 10);
    state.latencyMs = ms;

    console.warn(`[CHAOS ALERT] Injected latency delay set to ${ms}ms`);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: true, state }));
    return;
  }

  if (req.method === "POST" && pathname === "/api/chaos/reset") {
    state.statusCode = 200;
    state.latencyMs = 0;
    state.statusMessage = "OK";

    console.log(`[CHAOS RESET] Server restored to HTTP 200 OK with 0ms latency.`);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: true, state }));
    return;
  }

  if (req.method === "POST" && pathname === "/api/chaos/log") {
    const logMsg = parsedUrl.query.msg || "Simulated Error Log";
    console.error(`[CRITICAL ERROR] ${logMsg}`);
    console.error(`Traceback (most recent call last):\n  File "app.py", line 42, in handle_request\n  TypeError: Cannot read property of undefined`);

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: true, logged: logMsg }));
    return;
  }

  // Main endpoint (probed by Blackbox exporter and viewed in browser)
  const delay = state.latencyMs;
  setTimeout(() => {
    // If the server is in error mode and this is a probe or root request
    if (state.statusCode !== 200 && (pathname === "/" || pathname === "/probe")) {
      res.writeHead(state.statusCode, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: state.statusMessage,
          statusCode: state.statusCode,
          anomaly: true,
        })
      );
      return;
    }

    // Healthy probe endpoint
    if (pathname === "/probe") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "healthy", statusCode: 200, anomaly: false, state }));
      return;
    }

    // Serve index.html
    if (pathname === "/" || pathname === "/index.html") {
      fs.readFile(INDEX_HTML, (err, content) => {
        if (err) {
          res.writeHead(500, { "Content-Type": "text/plain" });
          res.end("Error loading index.html");
          return;
        }
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(content);
      });
      return;
    }

    // Default 404 for unknown routes
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Route not found", status: 404 }));
  }, delay);
};

const server = http.createServer(requestHandler);

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`========================================================`);
    console.log(`🚀 Anomaly & Chaos Test Server running on http://localhost:${PORT}`);
    console.log(`📂 Open http://localhost:${PORT} in your browser to interact.`);
    console.log(`🎯 Add http://localhost:${PORT} to targets.json for Blackbox probes.`);
    console.log(`========================================================`);
  });
}

module.exports = requestHandler;
