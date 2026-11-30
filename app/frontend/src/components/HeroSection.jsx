import React from "react";
import { PlusCircle, Activity, Sparkles, GitBranch } from "lucide-react";

export function HeroSection({ onScrollToImporter, stats }) {
  return (
    <section className="hero-section">
      <div className="hero-text">
        <h1>Autonomous Observability & AI Self-Healing</h1>
        <p>
          Connect your GitHub repository and deployed URL. When anomalies are
          detected by our ML probe engine, Gemini AI diagnoses the failure and
          commits the fix back to GitHub with one click.
        </p>

        <div className="hero-stats">
          <div className="stat-chip">
            <Activity size={15} style={{ color: "var(--cyan)" }} />
            <span>Active Probes: <strong>{stats.totalProjects}</strong></span>
          </div>
          <div className="stat-chip">
            <Sparkles size={15} style={{ color: "var(--purple)" }} />
            <span>AI Model: <strong>Gemini 1.5 Pro</strong></span>
          </div>
          <div className="stat-chip">
            <GitBranch size={15} style={{ color: "var(--indigo)" }} />
            <span>Git Sync: <strong>Automated PR / Commit</strong></span>
          </div>
        </div>
      </div>

      <div>
        <button className="btn btn-primary" onClick={onScrollToImporter}>
          <PlusCircle size={18} />
          <span>Import New Project</span>
        </button>
      </div>
    </section>
  );
}
