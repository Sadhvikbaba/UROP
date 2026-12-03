import os
import re
import json
import time
import requests
import numpy as np
from collections import deque
from typing import Dict, List, Any, Optional
from urllib.parse import urlparse
from sklearn.ensemble import IsolationForest
from sklearn.feature_extraction.text import TfidfVectorizer

PROMETHEUS_URL = os.getenv("PROMETHEUS_URL", "http://localhost:9090")
LOKI_URL = os.getenv("LOKI_URL", "http://localhost:3100")
TARGETS_FILE_PATH = os.getenv(
    "TARGETS_FILE_PATH",
    os.path.abspath(
        os.path.join(
            os.path.dirname(__file__), "..", "..", "observability", "backend", "targets", "targets.json"
        )
    ),
)


class ClientTelemetryBuffer:
    """Stores client-side reports (browser exceptions, injected chaos state, latency) per target."""
    _store: Dict[str, Dict[str, Any]] = {}

    @classmethod
    def _normalize_key(cls, url: str) -> str:
        return (url or "").rstrip("/").lower()

    @classmethod
    def record_event(
        cls,
        target_url: str,
        event_type: str,
        code: Optional[int] = None,
        latency_ms: Optional[int] = None,
        message: Optional[str] = None,
        error_trace: Optional[str] = None,
    ):
        key = cls._normalize_key(target_url)
        if key not in cls._store:
            cls._store[key] = {
                "original_url": target_url,
                "injected_status": None,
                "injected_latency_ms": None,
                "status_message": None,
                "logs": [],
                "errors": [],
            }
        entry = cls._store[key]
        if target_url:
            entry["original_url"] = target_url

        if event_type == "status":
            entry["injected_status"] = code
            entry["status_message"] = message or f"Simulated HTTP {code}"
        elif event_type == "latency":
            entry["injected_latency_ms"] = latency_ms
            entry["status_message"] = message or f"Simulated Latency {latency_ms}ms"
        elif event_type == "log":
            if message:
                entry["logs"].append(message)
        elif event_type == "runtime_error":
            trace = error_trace or message or "Uncaught TypeError: Cannot read property of undefined"
            entry["errors"].append(trace)
        elif event_type == "reset":
            entry["injected_status"] = None
            entry["injected_latency_ms"] = None
            entry["status_message"] = None
            entry["logs"] = []
            entry["errors"] = []

    @classmethod
    def get_telemetry(cls, target_url: str) -> Dict[str, Any]:
        key = cls._normalize_key(target_url)
        return cls._store.get(key, {})

    @classmethod
    def get_all_active_targets(cls) -> List[str]:
        return [
            entry.get("original_url") or key
            for key, entry in cls._store.items()
        ]


class TargetResolver:
    """Discovers targets from targets.json file, active Prometheus targets, and client telemetry."""

    @staticmethod
    def get_registered_targets() -> List[str]:
        # Deduplicate by normalized URL (strip trailing slash, lowercase) so the same target is never analyzed twice
        targets_by_norm: Dict[str, str] = {}

        def _add_target(url: Optional[str]):
            if not url or not (url.startswith("http://") or url.startswith("https://")):
                return
            norm = url.rstrip("/").lower()
            if norm not in targets_by_norm:
                targets_by_norm[norm] = url

        # 1. Try reading targets.json
        if os.path.exists(TARGETS_FILE_PATH):
            try:
                with open(TARGETS_FILE_PATH, "r", encoding="utf-8") as f:
                    content = json.load(f)
                    for item in content:
                        for target in item.get("targets", []):
                            _add_target(target)
            except Exception as e:
                print(f"[TargetResolver] Notice: reading {TARGETS_FILE_PATH} failed: {e}")

        # 2. Try querying Prometheus active targets
        try:
            resp = requests.get(f"{PROMETHEUS_URL}/api/v1/targets", timeout=3)
            if resp.status_code == 200:
                data = resp.json().get("data", {}).get("activeTargets", [])
                for target in data:
                    discovered_labels = target.get("discoveredLabels", {})
                    instance = discovered_labels.get("__param_target") or target.get("labels", {}).get("instance")
                    _add_target(instance)
        except Exception:
            pass

        # 3. Include any targets actively reporting client telemetry
        for t in ClientTelemetryBuffer.get_all_active_targets():
            _add_target(t)

        return list(targets_by_norm.values())


class PrometheusCollector:
    """Fetches probe metrics (availability, status codes, response latency) from Prometheus."""

    def __init__(self, base_url: str = PROMETHEUS_URL):
        self.base_url = base_url

    def _query(self, promql: str) -> Optional[List[Dict[str, Any]]]:
        try:
            resp = requests.get(
                f"{self.base_url}/api/v1/query",
                params={"query": promql},
                timeout=2,
            )
            if resp.status_code == 200:
                return resp.json().get("data", {}).get("result", [])
        except Exception:
            return None
        return []

    def get_target_metrics(self, target_url: str) -> Dict[str, Any]:
        """Collects uptime, HTTP status, and latency for a target URL."""
        metrics: Dict[str, Any] = {
            "target": target_url,
            "probe_success": None,
            "status_code": None,
            "latency_seconds": None,
            "raw_available": False,
        }

        # 1. Probe Success (1 = UP, 0 = DOWN)
        success_results = self._query(f'probe_success{{instance="{target_url}"}}')
        if success_results is None:
            # Prometheus is currently unreachable, fail fast without extra timeouts
            return metrics

        if not success_results:
            success_results = self._query(f'probe_success{{__param_target="{target_url}"}}')
        if success_results:
            try:
                metrics["probe_success"] = float(success_results[0]["value"][1])
                metrics["raw_available"] = True
            except (ValueError, IndexError):
                pass

        # 2. HTTP Status Code
        status_results = self._query(f'probe_http_status_code{{instance="{target_url}"}}')
        if not status_results:
            status_results = self._query(f'probe_http_status_code{{__param_target="{target_url}"}}')
        if status_results:
            try:
                metrics["status_code"] = int(float(status_results[0]["value"][1]))
                metrics["raw_available"] = True
            except (ValueError, IndexError):
                pass

        # 3. HTTP Probe Duration / Latency
        duration_results = self._query(f'probe_duration_seconds{{instance="{target_url}"}}')
        if not duration_results:
            duration_results = self._query(f'probe_http_duration_seconds{{instance="{target_url}"}}')
        if duration_results:
            try:
                metrics["latency_seconds"] = float(duration_results[0]["value"][1])
                metrics["raw_available"] = True
            except (ValueError, IndexError):
                pass

        return metrics


class LokiCollector:
    """Fetches log streams from Grafana Loki."""

    def __init__(self, base_url: str = LOKI_URL):
        self.base_url = base_url

    def query_logs(self, target_url: str, limit: int = 100, lookback_seconds: int = 300) -> List[str]:
        """Queries recent logs from Loki that match the target domain/container."""
        logs: List[str] = []
        try:
            parsed_domain = urlparse(target_url).netloc or target_url
            start_ns = int((time.time() - lookback_seconds) * 1e9)
            end_ns = int(time.time() * 1e9)

            # Query all container logs or matching logs
            query_expr = '{job=~".+"}'
            params = {
                "query": query_expr,
                "limit": limit,
                "start": start_ns,
                "end": end_ns,
                "direction": "BACKWARD",
            }
            resp = requests.get(f"{self.base_url}/loki/api/v1/query_range", params=params, timeout=4)
            if resp.status_code == 200:
                results = resp.json().get("data", {}).get("result", [])
                for stream in results:
                    values = stream.get("values", [])
                    for _, line in values:
                        # If domain or target matches, or contains general errors
                        if parsed_domain in line or "error" in line.lower() or "exception" in line.lower():
                            logs.append(line)
        except Exception:
            pass

        return logs


class MetricAnomalyDetector:
    """Analyzes Prometheus metrics using thresholding and active IsolationForest."""

    def __init__(self, min_samples: Optional[int] = None, buffer_size: Optional[int] = None):
        self.model = IsolationForest(contamination=0.1, random_state=42)
        self.min_samples = min_samples if min_samples is not None else int(os.getenv("IF_MIN_SAMPLES", "5"))
        self.buffer_size = buffer_size if buffer_size is not None else int(os.getenv("IF_BUFFER_SIZE", "200"))
        self.history_buffers: Dict[str, deque] = {}

    @staticmethod
    def _normalize_target(target: Optional[str]) -> str:
        return (target or "default").rstrip("/").lower()

    def _run_isolation_forest(
        self,
        target_url: Optional[str],
        probe_success: Optional[float],
        status_code: Optional[int],
        latency: Optional[float],
    ) -> Dict[str, Any]:
        target_key = self._normalize_target(target_url)
        if target_key not in self.history_buffers:
            self.history_buffers[target_key] = deque(maxlen=self.buffer_size)

        feature_vector = [
            float(probe_success) if probe_success is not None else 1.0,
            float(status_code) if status_code is not None else 200.0,
            float(latency) if latency is not None else 0.0,
        ]
        buffer = self.history_buffers[target_key]
        buffer.append(feature_vector)

        if_info: Dict[str, Any] = {
            "active": False,
            "sample_count": len(buffer),
            "min_samples": self.min_samples,
            "prediction": 1,
            "decision_score": 0.0,
            "if_score": 0.0,
        }

        if len(buffer) < self.min_samples:
            return if_info

        X = np.array(list(buffer), dtype=float)
        predictions = self.model.fit_predict(X)
        decision_scores = self.model.decision_function(X)

        latest_pred = int(predictions[-1])
        latest_decision = float(decision_scores[-1])
        if_score = 0.0
        if latest_pred == -1:
            # Map negative decision margin into a bounded [0.25, 0.55] anomaly contribution
            if_score = float(min(max(0.25 - latest_decision, 0.25), 0.55))

        if_info.update(
            {
                "active": True,
                "prediction": latest_pred,
                "decision_score": round(latest_decision, 4),
                "if_score": round(if_score, 3),
            }
        )
        return if_info

    def evaluate(self, metrics: Dict[str, Any]) -> Dict[str, Any]:
        probe_success = metrics.get("probe_success")
        status_code = metrics.get("status_code")
        latency = metrics.get("latency_seconds")

        score = 0.0
        reasons = []
        if_info: Dict[str, Any] = {
            "active": False,
            "sample_count": 0,
            "min_samples": self.min_samples,
            "prediction": 1,
            "decision_score": 0.0,
            "if_score": 0.0,
        }

        # If metric data is present
        if metrics.get("raw_available"):
            # 1. Total Failure (Uptime 0)
            if probe_success is not None and probe_success == 0.0:
                score += 0.85
                reasons.append(f"Probe failed: Endpoint is unreachable or returning non-2xx/3xx")

            # 2. HTTP Status Code Evaluation
            if status_code is not None:
                if status_code >= 500:
                    score += 0.90
                    reasons.append(f"Critical server error response (HTTP {status_code})")
                elif status_code == 404:
                    score += 0.70
                    reasons.append(f"Resource not found (HTTP 404)")
                elif status_code >= 400:
                    score += 0.50
                    reasons.append(f"Client error status (HTTP {status_code})")

            # 3. Latency Outlier Check
            if latency is not None:
                if latency > 3.0:
                    score += 0.60
                    reasons.append(f"Severe latency spike ({latency:.2f}s > 3.0s threshold)")
                elif latency > 1.5:
                    score += 0.30
                    reasons.append(f"High response latency ({latency:.2f}s)")

            # 4. Active IsolationForest Multivariate Outlier Detection
            if_info = self._run_isolation_forest(
                target_url=metrics.get("target"),
                probe_success=probe_success,
                status_code=status_code,
                latency=latency,
            )
            if if_info["active"] and if_info["prediction"] == -1:
                score += if_info["if_score"]
                reasons.append(
                    f"IsolationForest detected multivariate metric outlier "
                    f"(samples={if_info['sample_count']}, if_score={if_info['if_score']:.2f})"
                )
        else:
            # When Prometheus metrics are not yet reporting for this target
            score = 0.0

        return {
            "metric_anomaly_score": min(score, 1.0),
            "reasons": reasons,
            "isolation_forest": if_info,
        }


class LogAnomalyDetector:
    """Analyzes Loki log streams with NLP & heuristic pattern classification."""

    CRITICAL_PATTERNS = [
        r"(?i)\b(fatal|panic|unhandledpromise|uncaughtexception|segmentation\s+fault|nullpointerexception|syntaxerror|typeerror|referenceerror)\b",
        r"(?i)\b(database\s+connection\s+refused|deadlock\s+detected|out\s+of\s+memory|oomkilled)\b",
        r"(?i)\b(traceback\s+\(most\s+recent\s+call\s+last\):|stack\s+trace:)\b",
        r"(?i)\b(500\s+internal\s+server\s+error|502\s+bad\s+gateway|503\s+service\s+unavailable|504\s+gateway\s+timeout)\b",
    ]

    WARNING_PATTERNS = [
        r"(?i)\b(warn|warning|deprecat|timeout|retry\s+failed|slow\s+query)\b",
        r"(?i)\b(connection\s+reset|broken\s+pipe|high\s+cpu)\b",
    ]

    def evaluate(self, logs: List[str]) -> Dict[str, Any]:
        if not logs:
            return {
                "log_anomaly_score": 0.0,
                "matched_errors": [],
                "reasons": [],
            }

        score = 0.0
        reasons = []
        matched_errors = []

        combined_text = "\n".join(logs)

        # Check for critical crash/code exception patterns
        for pattern in self.CRITICAL_PATTERNS:
            matches = re.findall(pattern, combined_text)
            if matches:
                score += 0.75
                reasons.append(f"Critical code exception/crash detected in logs: '{matches[0]}'")
                break

        # Check for warning patterns
        for pattern in self.WARNING_PATTERNS:
            matches = re.findall(pattern, combined_text)
            if matches:
                score += 0.25
                reasons.append(f"Warning pattern in logs: '{matches[0]}'")
                break

        # Collect top error snippets for root-cause diagnosis
        for line in logs:
            for pattern in self.CRITICAL_PATTERNS + self.WARNING_PATTERNS:
                if re.search(pattern, line):
                    matched_errors.append(line.strip()[:200])
                    break
            if len(matched_errors) >= 3:
                break

        return {
            "log_anomaly_score": min(score, 1.0),
            "matched_errors": matched_errors,
            "reasons": reasons,
        }


class MultiModalAnomalyEngine:
    """Fuses Prometheus metrics + Loki log analysis into actionable repair decisions."""

    def __init__(self):
        self.prom_collector = PrometheusCollector()
        self.loki_collector = LokiCollector()
        self.metric_detector = MetricAnomalyDetector()
        self.log_detector = LogAnomalyDetector()

    def analyze_target(
        self,
        target_url: str,
        custom_metrics: Optional[Dict[str, Any]] = None,
        custom_logs: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """Analyzes a specific target using both Prometheus metrics and Loki logs."""
        # 1. Fetch metrics & logs (or use supplied overrides for unit testing)
        metrics = custom_metrics if custom_metrics is not None else self.prom_collector.get_target_metrics(target_url)
        logs = custom_logs if custom_logs is not None else self.loki_collector.query_logs(target_url)

        # 1.1 Fuse client-side telemetry (frontend simulation & runtime errors)
        telemetry = ClientTelemetryBuffer.get_telemetry(target_url)
        if telemetry:
            injected_status = telemetry.get("injected_status")
            injected_latency = telemetry.get("injected_latency_ms")
            client_logs = telemetry.get("logs", [])
            client_errors = telemetry.get("errors", [])

            if injected_status is not None:
                metrics["status_code"] = injected_status
                metrics["probe_success"] = 0.0 if injected_status >= 400 else 1.0
                metrics["raw_available"] = True

            if injected_latency is not None and injected_latency > 0:
                metrics["latency_seconds"] = max(
                    metrics.get("latency_seconds") or 0.0,
                    float(injected_latency) / 1000.0,
                )
                metrics["raw_available"] = True

            if client_logs or client_errors:
                logs = list(logs) + list(client_logs) + list(client_errors)

        # 2. Run detectors
        metric_eval = self.metric_detector.evaluate(metrics)
        log_eval = self.log_detector.evaluate(logs)

        # 3. Decision Fusion
        metric_score = metric_eval["metric_anomaly_score"]
        log_score = log_eval["log_anomaly_score"]

        # Combined fused score (weighted based on presence of direct evidence)
        fused_score = max(metric_score, log_score) * 0.6 + (metric_score + log_score) * 0.2
        fused_score = min(fused_score, 1.0)

        # Determine if repair is needed
        # Needs repair if:
        # - Metric anomaly is severe (probe failed, 5xx server error, or severe latency)
        # - Log anomaly has critical exceptions/crashes
        # - Or combined score is above threshold 0.50
        has_critical_metric = metric_score >= 0.70
        has_critical_log = log_score >= 0.70
        needs_repair = has_critical_metric or has_critical_log or fused_score >= 0.50

        all_reasons = metric_eval["reasons"] + log_eval["reasons"]
        reason_summary = " | ".join(all_reasons) if all_reasons else "Normal operation"

        result = {
            "target": target_url,
            "needs_repair": needs_repair,
            "anomaly_detected": needs_repair,
            "fused_anomaly_score": round(fused_score, 3),
            "metric_analysis": {
                "score": round(metric_score, 3),
                "metrics": metrics,
                "reasons": metric_eval["reasons"],
                "isolation_forest": metric_eval.get("isolation_forest", {}),
            },
            "log_analysis": {
                "score": round(log_score, 3),
                "matched_error_count": len(log_eval["matched_errors"]),
                "sample_errors": log_eval["matched_errors"],
                "reasons": log_eval["reasons"],
            },
            "reason": reason_summary,
            "timestamp": time.time(),
        }

        # If anomaly detected and needs repair -> PRINT THAT URL
        if needs_repair:
            severity = "CRITICAL" if (has_critical_metric and has_critical_log) else "HIGH" if (has_critical_metric or has_critical_log) else "MEDIUM"
            print("=" * 80)
            print(f"[ALERT: ANOMALY DETECTED & NEEDS REPAIR]")
            print(f"   Target URL : {target_url}")
            print(f"   Severity   : {severity} (Score: {result['fused_anomaly_score']})")
            print(f"   Diagnosis  : {reason_summary}")
            if metrics.get("status_code"):
                print(f"   Status Code: {metrics['status_code']} | Probe Success: {metrics.get('probe_success')}")
            if log_eval["matched_errors"]:
                print(f"   Log Traces : {log_eval['matched_errors'][0]}")
            print("=" * 80)

        return result


# Global engine instance
_engine = MultiModalAnomalyEngine()


def run_analysis(targets: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    """Main entry point: Runs anomaly analysis over all registered targets."""
    if not targets:
        targets = TargetResolver.get_registered_targets()

    if not targets:
        # Default fallback targets if targets.json or Prometheus has not registered yet
        targets = [
            "https://my-portfolio-khaki-two-52.vercel.app",
            "https://sweeyamdemo.netlify.app",
        ]

    results = []
    for target in targets:
        analysis = _engine.analyze_target(target)
        results.append(analysis)

    return results
