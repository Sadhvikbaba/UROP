import os
import json
import time
import requests
from typing import Optional, List, Dict, Any
from fastapi import FastAPI, BackgroundTasks, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from apscheduler.schedulers.background import BackgroundScheduler
from dotenv import load_dotenv
from analyzer import run_analysis, TargetResolver, ClientTelemetryBuffer

try:
    import redis
except ImportError:
    redis = None

load_dotenv()

BACKEND_WEBHOOK_URL = os.getenv(
    "BACKEND_WEBHOOK_URL",
    "http://localhost:4001/api/anomalies/webhook",
)
REDIS_URL = os.getenv("REDIS_URL", "")
REDIS_HOST = os.getenv("REDIS_HOST", "localhost")
REDIS_PORT = int(os.getenv("REDIS_PORT", "6379"))
REDIS_QUEUE_NAME = os.getenv("REDIS_QUEUE_NAME", "sweeyam:repair_queue")
REDIS_DIRECT_PUSH = os.getenv("REDIS_DIRECT_PUSH", "false").lower() == "true"
ANOMALY_DISPATCH_COOLDOWN = int(os.getenv("ANOMALY_DISPATCH_COOLDOWN", "120"))

_redis_client = None
_last_dispatched: Dict[str, float] = {}


def _get_redis_client():
    """Returns a connected Redis client if available, else None."""
    global _redis_client
    if redis is None:
        return None
    if _redis_client is not None:
        return _redis_client
    try:
        if REDIS_URL:
            client = redis.Redis.from_url(
                REDIS_URL,
                decode_responses=True,
                socket_connect_timeout=2,
                socket_timeout=2,
            )
        else:
            client = redis.Redis(
                host=REDIS_HOST,
                port=REDIS_PORT,
                decode_responses=True,
                socket_connect_timeout=2,
                socket_timeout=2,
            )
        client.ping()
        _redis_client = client
        return _redis_client
    except Exception:
        return None


def _push_to_redis_queue(report: Dict[str, Any]) -> bool:
    """Pushes an anomaly repair payload directly onto the Redis queue."""
    global _redis_client
    client = _get_redis_client()
    if client is None:
        return False

    task_payload = {
        "source": "ml_analyzer",
        "targetUrl": report.get("target"),
        "fusedScore": report.get("fused_anomaly_score"),
        "reasons": report.get("reason"),
        "metricAnalysis": report.get("metric_analysis"),
        "logAnalysis": report.get("log_analysis"),
        "queuedAt": time.time(),
    }
    try:
        client.rpush(REDIS_QUEUE_NAME, json.dumps(task_payload))
        print(f"[Redis Push] Enqueued anomaly task for {report.get('target')} into {REDIS_QUEUE_NAME}")
        return True
    except Exception as e:
        print(f"[Redis Push Warning] Failed to enqueue task: {e}")
        _redis_client = None
        return False


def dispatch_anomaly_alert(report: Dict[str, Any], force: bool = False) -> Dict[str, Any]:
    """Dispatches anomaly alerts to Express webhook (which queues Redis) with direct Redis fallback."""
    if not report or not report.get("needs_repair"):
        return {"dispatched": False, "reason": "no_repair_needed"}

    target = report.get("target", "")
    target_key = target.rstrip("/").lower()
    now = time.time()

    if not force:
        last_ts = _last_dispatched.get(target_key, 0.0)
        if now - last_ts < ANOMALY_DISPATCH_COOLDOWN:
            return {"dispatched": False, "reason": "cooldown_active"}

    webhook_sent = False
    webhook_status = None
    redis_pushed = False

    payload = {
        "targetUrl": target,
        "fusedScore": report.get("fused_anomaly_score", 0.0),
        "reasons": report.get("reason", "Anomaly detected"),
        "metricAnalysis": report.get("metric_analysis"),
        "logAnalysis": report.get("log_analysis"),
        "timestamp": report.get("timestamp", now),
    }

    try:
        resp = requests.post(BACKEND_WEBHOOK_URL, json=payload, timeout=5)
        webhook_status = resp.status_code
        if 200 <= resp.status_code < 300:
            webhook_sent = True
            print(f"[Webhook] Dispatched anomaly for {target} -> {BACKEND_WEBHOOK_URL} ({resp.status_code})")
        else:
            print(f"[Webhook Warning] {BACKEND_WEBHOOK_URL} returned {resp.status_code}: {resp.text[:200]}")
    except Exception as e:
        print(f"[Webhook Warning] Failed to reach {BACKEND_WEBHOOK_URL}: {e}")

    # Push directly to Redis if explicitly configured OR if backend webhook did not accept it
    if REDIS_DIRECT_PUSH or (not webhook_sent and (webhook_status is None or webhook_status >= 500)):
        redis_pushed = _push_to_redis_queue(report)

    if webhook_sent or redis_pushed:
        _last_dispatched[target_key] = now

    return {
        "dispatched": webhook_sent or redis_pushed,
        "webhook_sent": webhook_sent,
        "webhook_status": webhook_status,
        "redis_pushed": redis_pushed,
    }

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
        for report in latest_reports:
            if report.get("needs_repair"):
                dispatch_anomaly_alert(report, force=False)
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

    dispatches = []
    for report in safe_results:
        if report.get("needs_repair"):
            dispatches.append({
                "target": report.get("target"),
                **dispatch_anomaly_alert(report, force=True),
            })

    anomalies = [r for r in safe_results if r.get("needs_repair")]
    return {
        "total_analyzed": len(safe_results),
        "anomalies_detected": len(anomalies),
        "dispatches": dispatches,
        "results": safe_results,
    }


@app.get("/queue/status")
def get_queue_status():
    """Returns Redis queue connectivity and depth."""
    client = _get_redis_client()
    if client is None:
        return {
            "redis_connected": False,
            "queue_name": REDIS_QUEUE_NAME,
            "queue_length": None,
        }
    try:
        length = client.llen(REDIS_QUEUE_NAME)
        return {
            "redis_connected": True,
            "queue_name": REDIS_QUEUE_NAME,
            "queue_length": length,
        }
    except Exception as e:
        return {
            "redis_connected": False,
            "queue_name": REDIS_QUEUE_NAME,
            "error": str(e),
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
    if payload.event_type == "reset":
        _last_dispatched.pop(target_norm, None)

    updated = False
    for idx, rep in enumerate(latest_reports):
        if rep.get("target", "").rstrip("/").lower() == target_norm:
            latest_reports[idx] = safe_results[0]
            updated = True
            break
    if not updated and safe_results:
        latest_reports.append(safe_results[0])

    report = safe_results[0] if safe_results else {}
    dispatch_info = dispatch_anomaly_alert(report, force=True) if report.get("needs_repair") else {"dispatched": False}
    return {
        "success": True,
        "event_type": payload.event_type,
        "target": target,
        "anomaly_detected": report.get("anomaly_detected", False),
        "needs_repair": report.get("needs_repair", False),
        "fused_anomaly_score": report.get("fused_anomaly_score", 0.0),
        "reasons": report.get("reason", "Normal operation"),
        "dispatch": dispatch_info,
        "report": report,
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)