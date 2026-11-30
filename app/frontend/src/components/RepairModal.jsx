import React, { useState, useEffect } from "react";
import { Sparkles, X, GitPullRequest, GitCommit, Check, Loader2, FileCode, AlertTriangle } from "lucide-react";
import { api } from "../services/api";

export function RepairModal({ isOpen, onClose, repairData, loading, onRepairApplied, showToast }) {
  const [commitMessage, setCommitMessage] = useState("");
  const [createPR, setCreatePR] = useState(false);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (repairData) {
      setCommitMessage(
        repairData.suggestedCommitMessage || "fix: automated self-healing repair by Sweeyam AI"
      );
      setCreatePR(false);
    }
  }, [repairData]);

  if (!isOpen) return null;

  const handleApply = async () => {
    if (!repairData) return;

    setApplying(true);
    try {
      const result = await api.repairs.apply({
        repairId: repairData.repairId,
        commitMessage: commitMessage.trim(),
        createPR: createPR,
      });

      showToast(`🎉 Fix successfully applied to GitHub! ${result.message || ""}`, "success");
      onRepairApplied();
      onClose();
    } catch (err) {
      showToast(err.message || "Failed to push fix to GitHub", "danger");
    } finally {
      setApplying(false);
    }
  };

  const modifiedFile = repairData?.repairedFiles && repairData.repairedFiles[0];
  const diffText = modifiedFile?.content || repairData?.diffSummary || "";

  // Render colored diff lines
  const renderDiffLines = (text) => {
    if (!text) return "No diff content available.";
    const lines = text.split("\n");
    return lines.map((line, idx) => {
      let color = "#e2e8f0";
      let bg = "transparent";

      if (line.startsWith("+") && !line.startsWith("+++")) {
        color = "#86efac";
        bg = "rgba(16, 185, 129, 0.1)";
      } else if (line.startsWith("-") && !line.startsWith("---")) {
        color = "#fca5a5";
        bg = "rgba(239, 68, 68, 0.1)";
      } else if (line.startsWith("@@")) {
        color = "#c084fc";
      }

      return (
        <div
          key={idx}
          style={{
            backgroundColor: bg,
            color: color,
            padding: "1px 6px",
            borderRadius: 3,
            lineHeight: 1.5,
          }}
        >
          {line || " "}
        </div>
      );
    });
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="repair-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <div className="brand-icon" style={{ width: 34, height: 34, fontSize: "1rem" }}>
              <Sparkles size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: "1.2rem" }}>Gemini AI Autonomous Code Repair</h3>
              <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                {repairData?.project
                  ? `${repairData.project.name} (${repairData.project.repo})`
                  : "Target Monitored Application"}
              </span>
            </div>
          </div>
          <button className="modal-close-btn" style={{ position: "static" }} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {loading ? (
            <div className="ai-loader">
              <div className="spinner"></div>
              <h4 style={{ marginBottom: "0.5rem" }}>Gemini AI is Synthesizing Code Repair...</h4>
              <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", maxWidth: 480 }}>
                Analyzing runtime stack traces, inspecting repository code, and generating a verified patch.
              </p>
            </div>
          ) : repairData ? (
            <div>
              {/* Root Cause Banner */}
              <div
                style={{
                  background: "rgba(99, 102, 241, 0.1)",
                  border: "1px solid rgba(99, 102, 241, 0.3)",
                  borderRadius: "var(--radius-sm)",
                  padding: "1rem 1.25rem",
                  marginBottom: "1.25rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.35rem" }}>
                  <Sparkles size={14} style={{ color: "var(--indigo)" }} />
                  <strong style={{ color: "#a5b4fc", fontSize: "0.85rem", textTransform: "uppercase" }}>
                    Root Cause Diagnosis
                  </strong>
                </div>
                <p style={{ fontSize: "0.92rem", color: "#e0e7ff", lineHeight: 1.5 }}>
                  {repairData.rootCauseAnalysis || "Anomaly detected and corrected."}
                </p>
              </div>

              {/* Commit Message */}
              <div className="form-group">
                <label>Commit Message</label>
                <input
                  type="text"
                  className="form-input"
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  placeholder="fix: autonomous AI repair"
                />
              </div>

              {/* Diff Container */}
              <div className="diff-container">
                <div className="diff-header">
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <FileCode size={14} />
                    <span>{modifiedFile ? modifiedFile.path : "Repaired File Patch"}</span>
                  </div>
                  <span className="badge-tag">AI Generated Patch</span>
                </div>
                <div className="diff-content">{renderDiffLines(diffText)}</div>
              </div>
            </div>
          ) : (
            <div style={{ padding: "2rem", textAlign: "center", color: "var(--danger)" }}>
              <AlertTriangle size={24} style={{ margin: "0 auto 0.5rem" }} />
              Failed to load repair details. Please try again.
            </div>
          )}
        </div>

        {!loading && repairData && (
          <div className="modal-footer">
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                fontSize: "0.85rem",
                color: "var(--text-secondary)",
                marginRight: "auto",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={createPR}
                onChange={(e) => setCreatePR(e.target.checked)}
              />
              <span>Create Pull Request instead of direct commit</span>
            </label>

            <button className="btn btn-secondary" onClick={onClose} disabled={applying}>
              Cancel
            </button>

            <button className="btn btn-primary" onClick={handleApply} disabled={applying}>
              {applying ? (
                <>
                  <Loader2 size={16} className="spinner" />
                  <span>Pushing to GitHub...</span>
                </>
              ) : createPR ? (
                <>
                  <GitPullRequest size={16} />
                  <span>Create GitHub PR</span>
                </>
              ) : (
                <>
                  <GitCommit size={16} />
                  <span>Push Fix to GitHub</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
