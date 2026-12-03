# ⚡ Sweeyam — Autonomous Observability & AI Code Repair

**Sweeyam** is an autonomous self-healing DevOps platform that continuously monitors live deployed web applications using Prometheus Blackbox probes and Loki log aggregation. When runtime anomalies, latency spikes, or HTTP 500 failures are detected by the multi-modal ML engine (thresholds + active `IsolationForest` + log NLP), anomalies are dispatched to the backend webhook and queued in Redis (`sweeyam:repair_queue`) for an AI worker to diagnose and synthesize Gemini AI code repairs or Pull Requests on GitHub.

---

## 🚀 Quick Run (Infrastructure, Backend & Dashboard)

### 0. Start PostgreSQL & Redis Containers (Recommended)
From the `app` directory:
```powershell
cd app

# Start PostgreSQL (5432) and Redis (6379)
docker compose up -d
```
> **Note:** If you already have a Redis container running on port `6379` (for example `redis-stack`), start only PostgreSQL to avoid a port conflict:
> ```powershell
> docker compose up -d postgres
> ```
> Both PostgreSQL and Redis also fall back seamlessly to in-memory stores if unavailable during standalone local development.

---

### 1. Start the Backend API Server & AI Repair Worker
In a terminal window:
```powershell
# Navigate to the backend directory
cd app/backend

# Install dependencies (first time only)
npm install

# Start the backend server + embedded Redis AI repair worker (runs on http://localhost:4001)
npm start
```
> **Notes:**
> - To enable Gemini AI code synthesis, configure `GEMINI_API_KEY=your_gemini_api_key` in `app/backend/.env`.
> - The embedded AI worker automatically consumes jobs from Redis queue `sweeyam:repair_queue` (`BLPOP`) to pre-generate `PENDING` repairs. To run the worker as a separate process instead, set `DISABLE_EMBEDDED_WORKER=true` and run `npm run worker` in another terminal.
> - Verify backend health & Redis queue connectivity at **[http://localhost:4001/health](http://localhost:4001/health)** and **[http://localhost:4001/api/queue/status](http://localhost:4001/api/queue/status)**.

---

### 2. Start the React Frontend Dashboard
In a new terminal window:
```powershell
# Navigate to the frontend directory
cd app/frontend

# Install dependencies (first time only)
npm install

# Start the Vite development server (runs on http://localhost:5173)
npm run dev
```
Open **[http://localhost:5173](http://localhost:5173)** in your browser to access the Sweeyam dashboard.

*(Optional Production Build)*:
```powershell
cd app/frontend
npm run build
```
Once built into `app/frontend/dist`, visiting **[http://localhost:4001](http://localhost:4001)** directly serves the production React bundle via the Express server.

---

## 🛠️ Running the Full End-to-End Stack

For complete closed-loop observability, automated anomaly detection, and Redis-queued AI repair generation:

### 3. Start Observability Containers (Prometheus, Loki, Blackbox, Grafana)
In a new terminal window:
```powershell
cd observability

# Start Prometheus, Blackbox Exporter, Loki, Promtail, Grafana, and Targets Backend
docker compose up -d
```
- **Target Ingestion API**: [http://localhost:4000](http://localhost:4000)
- **Prometheus UI**: [http://localhost:9090](http://localhost:9090)
- **Blackbox Exporter**: [http://localhost:9115](http://localhost:9115)
- **Loki API**: [http://localhost:3100](http://localhost:3100)
- **Grafana Dashboard**: [http://localhost:3000](http://localhost:3000)

---

### 4. Start the ML Multi-Modal Anomaly Detection Engine
In a new terminal window:
```powershell
cd ML/fastapi

# Create and activate a Python virtual environment (first time only)
python -m venv .venv
.\.venv\Scripts\Activate.ps1

# Install Python requirements
pip install -r requirements.txt

# Start the FastAPI analyzer service (runs on http://localhost:8000)
python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```
- Every 30 seconds, the ML engine queries Prometheus metrics and Loki logs, maintains a per-target metric history buffer (`IF_MIN_SAMPLES=5`, `IF_BUFFER_SIZE=200`), and runs `IsolationForest.fit_predict()` alongside threshold and log-pattern checks.
- Whenever `needs_repair` is `True`, it automatically dispatches the anomaly to `http://localhost:4001/api/anomalies/webhook` (which records the anomaly and enqueues it into Redis `sweeyam:repair_queue`), with direct Redis queue push fallback if the backend webhook is unreachable or `REDIS_DIRECT_PUSH=true`.
- Verify status at **[http://localhost:8000/health](http://localhost:8000/health)** and **[http://localhost:8000/queue/status](http://localhost:8000/queue/status)**.

---

### 5. Start the Chaos Testing Target Server (Optional Demo)
To simulate live endpoint crashes and test automated AI repair generation:
```powershell
cd tests

# Run the test application (runs on http://localhost:5000)
node server.js
```
Open **[http://localhost:5000](http://localhost:5000)** to view the test app and use the interactive chaos buttons to trigger simulated HTTP 500 errors or latency delays.

---

## 📋 Port Reference Summary

| Service | Technology | Port | URL |
| :--- | :--- | :--- | :--- |
| **Frontend App** | React 19 + Vite | `5173` | [http://localhost:5173](http://localhost:5173) |
| **Backend API & Worker** | Node.js Express + ioredis | `4001` | [http://localhost:4001](http://localhost:4001) |
| **Chaos Test App** | Node.js HTTP | `5000` | [http://localhost:5000](http://localhost:5000) |
| **ML Anomaly Engine** | FastAPI + Scikit-Learn | `8000` | [http://localhost:8000](http://localhost:8000) |
| **Observability Backend** | Node.js Target Sync | `4000` | [http://localhost:4000](http://localhost:4000) |
| **Prometheus** | Prometheus | `9090` | [http://localhost:9090](http://localhost:9090) |
| **Blackbox Exporter** | Prometheus Blackbox | `9115` | [http://localhost:9115](http://localhost:9115) |
| **Loki** | Grafana Loki | `3100` | [http://localhost:3100](http://localhost:3100) |
| **Grafana** | Grafana | `3000` | [http://localhost:3000](http://localhost:3000) |
| **PostgreSQL** | Postgres 15 | `5432` | `localhost:5432` |
| **Redis** | Redis Alpine / Stack | `6379` | `localhost:6379` |
