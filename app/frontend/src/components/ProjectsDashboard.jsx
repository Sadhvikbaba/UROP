import React from "react";
import {
  ExternalLink,
  AlertOctagon,
  CheckCircle,
  Trash2,
  Sparkles,
  RefreshCw,
  Copy,
  Check,
} from "lucide-react";
import { GithubIcon } from "./GithubIcon";

export function ProjectsDashboard({
  user,
  projects,
  loading,
  onRefresh,
  onDeleteProject,
  onStartRepair,
  onOpenAuth,
}) {
  const [copiedUrl, setCopiedUrl] = React.useState(null);

  const copyToClipboard = (url) => {
    navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(null), 2000);
  };

  const healthyCount = projects.filter(
    (p) => p.status !== "ANOMALY" && (!p.open_anomalies || p.open_anomalies.length === 0)
  ).length;
  const anomalyCount = projects.length - healthyCount;

  return (
    <section>
      <div className="section-header">
        <div className="section-title">
          <span>Active Projects & Observability Status</span>
          {projects.length > 0 && (
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <span className="badge-tag" style={{ color: "var(--success)" }}>
                ● {healthyCount} Healthy
              </span>
              {anomalyCount > 0 && (
                <span className="badge-tag" style={{ color: "var(--danger)" }}>
                  ⚠️ {anomalyCount} Anomaly
                </span>
              )}
            </div>
          )}
        </div>

        <button
          className="btn btn-secondary btn-sm"
          onClick={onRefresh}
          disabled={loading}
          title="Refresh projects and anomaly statuses"
        >
          <RefreshCw size={14} className={loading ? "spinner" : ""} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="projects-grid">
        {!user ? (
          <div
            style={{
              padding: "3.5rem 2rem",
              textAlign: "center",
              color: "var(--text-muted)",
              gridColumn: "1 / -1",
              background: "var(--bg-card)",
              borderRadius: "var(--radius-md)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <h3 style={{ color: "var(--text-primary)", marginBottom: "0.5rem" }}>
              Welcome to Sweeyam
            </h3>
            <p style={{ maxWidth: 480, margin: "0 auto 1.25rem" }}>
              Log in or create an account to start monitoring your web services and enable AI code repairs.
            </p>
            <button className="btn btn-primary" onClick={() => onOpenAuth("login")}>
              Log In Now
            </button>
          </div>
        ) : loading && projects.length === 0 ? (
          <div
            style={{
              padding: "3.5rem 2rem",
              textAlign: "center",
              color: "var(--text-muted)",
              gridColumn: "1 / -1",
            }}
          >
            <div className="spinner" style={{ width: 36, height: 36, margin: "0 auto 1rem" }}></div>
            Loading monitored projects...
          </div>
        ) : projects.length === 0 ? (
          <div
            style={{
              padding: "3.5rem 2rem",
              textAlign: "center",
              color: "var(--text-muted)",
              gridColumn: "1 / -1",
              background: "var(--bg-card)",
              borderRadius: "var(--radius-md)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <h4 style={{ color: "var(--text-primary)", marginBottom: "0.4rem" }}>
              No Monitored Projects Yet
            </h4>
            <p style={{ maxWidth: 460, margin: "0 auto 1.25rem" }}>
              Use the repository importer above to connect your first GitHub project and live URL.
            </p>
          </div>
        ) : (
          projects.map((project) => {
            const hasAnomaly =
              project.status === "ANOMALY" ||
              (project.open_anomalies && project.open_anomalies.length > 0);
            const latestAnomaly = project.open_anomalies && project.open_anomalies[0];

            return (
              <div
                key={project.id}
                className={`project-card ${hasAnomaly ? "has-anomaly" : ""}`}
              >
                <div className="project-card-header">
                  <span className="project-name">{project.name}</span>
                  <span className={`status-badge ${hasAnomaly ? "anomaly" : "healthy"}`}>
                    {hasAnomaly ? (
                      <>
                        <AlertOctagon size={12} />
                        <span>Anomaly Detected</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle size={12} />
                        <span>Healthy</span>
                      </>
                    )}
                  </span>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.75rem" }}>
                  <a
                    href={project.deployed_url}
                    target="_blank"
                    rel="noreferrer"
                    className="project-url"
                    style={{ marginBottom: 0 }}
                  >
                    <span>{project.deployed_url}</span>
                    <ExternalLink size={13} />
                  </a>
                  <button
                    onClick={() => copyToClipboard(project.deployed_url)}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: copiedUrl === project.deployed_url ? "var(--success)" : "var(--text-muted)",
                      cursor: "pointer",
                      padding: "2px 4px",
                    }}
                    title="Copy URL"
                  >
                    {copiedUrl === project.deployed_url ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </div>

                <div className="project-repo-meta">
                  <GithubIcon size={14} style={{ color: "var(--text-muted)" }} />
                  <span>
                    <a
                      href={`https://github.com/${project.repo_owner}/${project.repo_name}`}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "inherit", textDecoration: "none", fontWeight: 500 }}
                    >
                      {project.repo_owner}/{project.repo_name}
                    </a>
                  </span>
                  <span className="badge-tag" style={{ marginLeft: "auto", fontSize: "0.7rem" }}>
                    {project.default_branch}
                  </span>
                </div>

                {hasAnomaly ? (
                  <div className="anomaly-alert-box">
                    <strong>🚨 Runtime Anomaly Detected:</strong>
                    <p>
                      {latestAnomaly
                        ? latestAnomaly.reasons || "Probe ping failure or 500 error logged."
                        : "Endpoint probe failure or runtime error detected."}
                    </p>

                    <button
                      className="btn btn-danger btn-full"
                      style={{ marginTop: "0.75rem" }}
                      onClick={() =>
                        onStartRepair(project.id, latestAnomaly ? latestAnomaly.id : null)
                      }
                    >
                      <Sparkles size={16} />
                      <span>Correct It with Gemini AI</span>
                    </button>
                  </div>
                ) : (
                  <div
                    style={{
                      fontSize: "0.85rem",
                      color: "var(--text-muted)",
                      margin: "0.85rem 0",
                      display: "flex",
                      alignItems: "center",
                      gap: "0.5rem",
                    }}
                  >
                    <CheckCircle size={14} style={{ color: "var(--success)" }} />
                    <span>Blackbox probes passing (200 OK). No errors in Loki logs.</span>
                  </div>
                )}

                <div className="project-footer">
                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                    Added {new Date(project.created_at).toLocaleDateString()}
                  </span>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => onDeleteProject(project.id)}
                    title="Delete project from monitoring"
                  >
                    <Trash2 size={13} />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
