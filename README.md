# ⚡ Sweeyam — Autonomous Observability & AI Code Repair

**Sweeyam** is an autonomous self-healing DevOps platform that continuously monitors live deployed web applications using Prometheus Blackbox probes and Loki log aggregation. When runtime anomalies, latency spikes, or HTTP 500 failures are detected, an ML probe engine correlates the signals, synthesizes a root-cause diagnosis, and prompts Gemini AI to automatically generate, verify, and commit code patches or Pull Requests directly to GitHub.

---

## 🚀 Quick Run (App & Dashboard)

Run the Sweeyam Web Platform (React Frontend + Express Backend) in 2 simple steps.

### 1. Start the Backend API Server
```powershell
# Navigate to the backend directory
cd app/backend

# Install dependencies (first time only)
npm install

# Start the backend server (runs on http://localhost:4001)
npm start
```
> **Note:** The backend automatically connects to PostgreSQL if available, or falls back seamlessly to an in-memory database store for instant local development.
> To enable Gemini AI code synthesis, add your API key to `app/backend/.env`:
> `GEMINI_API_KEY=your_gemini_api_key`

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

For complete closed-loop observability and automated anomaly detection:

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
- **Grafana Dashboard**: [http://localhost:3000](http://localhost:3000)

---

### 4. Start the ML Multi-Modal Anomaly Detection Engine
In a new terminal window:
```powershell
cd ML/fastapi

# Install Python requirements
pip install -r requirements.txt

# Start the FastAPI analyzer service (runs on http://localhost:8000)
python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```
The ML engine queries Prometheus metrics and Loki logs every 30 seconds to evaluate health scores and flags anomalies to the main backend webhook.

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
| **Backend API** | Node.js Express | `4001` | [http://localhost:4001](http://localhost:4001) |
| **Chaos Test App** | Node.js HTTP | `5000` | [http://localhost:5000](http://localhost:5000) |
| **ML Anomaly Engine** | FastAPI + Scikit-Learn | `8000` | [http://localhost:8000](http://localhost:8000) |
| **Observability Backend** | Node.js Target Sync | `4000` | [http://localhost:4000](http://localhost:4000) |
| **Prometheus** | Prometheus | `9090` | [http://localhost:9090](http://localhost:9090) |
| **Grafana** | Grafana | `3000` | [http://localhost:3000](http://localhost:3000) |
