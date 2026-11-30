import os
import json
from typing import Optional, List
from fastapi import FastAPI, BackgroundTasks, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from apscheduler.schedulers.background import BackgroundScheduler
from dotenv import load_dotenv
from analyzer import run_analysis, TargetResolver, ClientTelemetryBuffer

load_dotenv()

app = FastAPI(
    title="Sweeyam Multi-Modal Observability ML Analyzer",
    description="Analyzes Prometheus metrics and Loki logs to detect anomalies requiring code/service repair.",
    version="1.0.0",
)

# Enable CORS for frontend interaction
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

scheduler = BackgroundScheduler()

# Store latest analysis run in-memory for API query
latest_reports = []


def to_python(obj):
    if isinstance(obj, dict):
        return {k: to_python(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [to_python(i) for i in obj]
    elif hasattr(obj, "item"):
        return obj.item()
    else:
        return obj


def scheduled_job():
    global latest_reports
    try:
        results = run_analysis()
        latest_reports = [to_python(output) for output in results]
    except Exception as e:
        print("[ERROR] during scheduled ML analysis:", str(e))


@app.on_event("startup")
def start_scheduler():
    # Run analysis every 30 seconds
    scheduler.add_job(
        scheduled_job,
        trigger="interval",
        seconds=30,
        id="observability-ml-job",
        replace_existing=True,
    )
    scheduler.start()
    print("[INFO] ML Anomaly Detection Scheduler started (polling Prometheus + Loki every 30s)")


@app.on_event("shutdown")
def shutdown_scheduler():
    scheduler.shutdown()
    print("[INFO] ML Anomaly Detection Scheduler stopped")


@app.get("/health")
def health():
    return {
        "status": "running",
        "service": "Sweeyam Multi-Modal ML Analyzer",
        "scheduler_running": scheduler.running,
    }


@app.get("/targets")
def get_targets():
    """Returns the list of URLs currently being monitored."""
    targets = TargetResolver.get_registered_targets()
    return {"targets": targets, "count": len(targets)}


@app.post("/analyze")
def trigger_analysis(target_url: Optional[str] = Query(None, description="Optional specific URL to analyze")):
    """Trigger on-demand analysis across all targets or a specific URL."""
    global latest_reports
    targets = [target_url] if target_url else None
    results = run_analysis(targets=targets)
    safe_results = [to_python(output) for output in results]

    if not target_url:
        latest_reports = safe_results

    anomalies = [r for r in safe_results if r.get("needs_repair")]
    return {
        "total_analyzed": len(safe_results),
        "anomalies_detected": len(anomalies),
        "results": safe_results,
    }


@app.get("/reports/latest")
def get_latest_reports():
    """Fetches the latest analysis report."""
    return {
        "total_targets": len(latest_reports),
        "anomalies_count": len([r for r in latest_reports if r.get("needs_repair")]),
        "reports": latest_reports,
    }


class TelemetryReportRequest(BaseModel):
    target: Optional[str] = "https://code-fudji.vercel.app/"
    event_type: str  # "status", "latency", "log", "runtime_error", "reset"
    code: Optional[int] = None
    latency_ms: Optional[int] = None
    message: Optional[str] = None
    error_trace: Optional[str] = None


@app.post("/telemetry/report")
def report_telemetry(payload: TelemetryReportRequest):
    """Ingests client-side and chaos simulation events from frontend tests."""
    global latest_reports
    target = payload.target or "https://code-fudji.vercel.app/"
    ClientTelemetryBuffer.record_event(
        target_url=target,
        event_type=payload.event_type,
        code=payload.code,
        latency_ms=payload.latency_ms,
        message=payload.message,
        error_trace=payload.error_trace,
    )

    # Immediately run analysis for this target to output live diagnosis
    results = run_analysis(targets=[target])
    safe_results = [to_python(output) for output in results]

    # Update latest report cache
    target_norm = target.rstrip("/").lower()
    updated = False
    for idx, rep in enumerate(latest_reports):
        if rep.get("target", "").rstrip("/").lower() == target_norm:
            latest_reports[idx] = safe_results[0]
            updated = True
            break
    if not updated and safe_results:
        latest_reports.append(safe_results[0])

    report = safe_results[0] if safe_results else {}
    return {
        "success": True,
        "event_type": payload.event_type,
        "target": target,
        "anomaly_detected": report.get("anomaly_detected", False),
        "needs_repair": report.get("needs_repair", False),
        "fused_anomaly_score": report.get("fused_anomaly_score", 0.0),
        "reasons": report.get("reason", "Normal operation"),
        "report": report,
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)