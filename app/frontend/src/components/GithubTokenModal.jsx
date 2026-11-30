import React, { useState } from "react";
import { X, Key, Loader2, AlertCircle } from "lucide-react";
import { GithubIcon } from "./GithubIcon";

export function GithubTokenModal({ isOpen, onClose, onSaveToken }) {
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!token.trim()) return;

    setError(null);
    setLoading(true);
    try {
      await onSaveToken(token.trim());
      setToken("");
      onClose();
    } catch (err) {
      setError(err.message || "Failed to save GitHub token");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="auth-card" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
        <button className="modal-close-btn" onClick={onClose}>
          <X size={18} />
        </button>

        <div className="importer-title" style={{ marginBottom: "1rem" }}>
          <div className="brand-icon" style={{ width: 34, height: 34 }}>
            <GithubIcon size={18} />
          </div>
          <h3 style={{ fontSize: "1.25rem" }}>Configure GitHub Access</h3>
        </div>

        <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", marginBottom: "1.25rem", lineHeight: 1.5 }}>
          Sweeyam uses your GitHub Personal Access Token to list repositories, inspect code when an anomaly occurs, and push Gemini AI automated code patches back to GitHub.
        </p>

        {error && (
          <div className="alert-banner">
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>Personal Access Token (classic)</label>
            <input
              type="password"
              className="form-input"
              placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
            />
            <small style={{ color: "var(--text-muted)", fontSize: "0.75rem", marginTop: "0.35rem", display: "block" }}>
              Must have <code>repo</code> scope for commit and PR creation.
            </small>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "1.5rem" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 size={16} className="spinner" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Key size={16} />
                  <span>Save Token</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
