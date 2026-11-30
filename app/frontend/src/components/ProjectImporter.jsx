import React, { useState, useEffect } from "react";
import { Search, Lock, Globe, Key, ArrowRight, Loader2, RefreshCw } from "lucide-react";
import { GithubIcon } from "./GithubIcon";
import { api } from "../services/api";

export function ProjectImporter({
  user,
  onProjectCreated,
  onSaveGithubToken,
  showToast,
  importerRef,
}) {
  const [quickToken, setQuickToken] = useState("");
  const [savingToken, setSavingToken] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [repositories, setRepositories] = useState([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [repoError, setRepoError] = useState(null);

  const [selectedRepo, setSelectedRepo] = useState(null);
  const [branches, setBranches] = useState([]);
  const [selectedBranch, setSelectedBranch] = useState("");
  const [deployedUrl, setDeployedUrl] = useState("");
  const [submittingProject, setSubmittingProject] = useState(false);

  // Load repositories whenever user has a valid GitHub token
  useEffect(() => {
    if (user?.hasGithubToken) {
      loadRepos();
    } else {
      setRepositories([]);
      setSelectedRepo(null);
    }
  }, [user?.hasGithubToken]);

  const loadRepos = async (query = "") => {
    setLoadingRepos(true);
    setRepoError(null);
    try {
      const data = await api.github.getRepositories(query);
      setRepositories(data.repositories || []);
    } catch (err) {
      setRepoError(err.message || "Failed to load GitHub repositories.");
    } finally {
      setLoadingRepos(false);
    }
  };

  const handleQuickTokenSave = async (e) => {
    e.preventDefault();
    if (!quickToken.trim()) return;

    setSavingToken(true);
    try {
      await onSaveGithubToken(quickToken.trim());
      setQuickToken("");
      showToast("GitHub Personal Access Token saved successfully!", "success");
    } catch (err) {
      showToast(err.message || "Failed to save GitHub token", "danger");
    } finally {
      setSavingToken(false);
    }
  };

  const handleSelectRepo = async (repo) => {
    setSelectedRepo(repo);
    setSelectedBranch(repo.defaultBranch || "main");
    setBranches([{ name: repo.defaultBranch || "main" }]);

    try {
      const data = await api.github.getBranches(repo.owner, repo.name);
      if (data.branches && data.branches.length > 0) {
        setBranches(data.branches);
      }
    } catch (err) {
      console.warn("Could not fetch branches, using default branch", err);
    }
  };

  const handleCancelSelection = () => {
    setSelectedRepo(null);
    setBranches([]);
    setSelectedBranch("");
    setDeployedUrl("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedRepo || !deployedUrl.trim()) return;

    setSubmittingProject(true);
    try {
      await api.projects.create({
        name: selectedRepo.name,
        repoOwner: selectedRepo.owner,
        repoName: selectedRepo.name,
        defaultBranch: selectedBranch || selectedRepo.defaultBranch,
        deployedUrl: deployedUrl.trim(),
      });

      showToast("🚀 Project successfully imported and linked to observability targets!", "success");
      handleCancelSelection();
      onProjectCreated();
    } catch (err) {
      showToast(err.message || "Failed to create project", "danger");
    } finally {
      setSubmittingProject(false);
    }
  };

  const filteredRepos = repositories.filter(
    (r) =>
      r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.fullName.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <section className="importer-card" ref={importerRef}>
      <div className="importer-header">
        <div className="importer-title">
          <div className="brand-icon" style={{ width: 34, height: 34, fontSize: "1.1rem" }}>
            <GithubIcon size={18} />
          </div>
          <h3>Import Git Repository (Vercel-style)</h3>
        </div>

        <div className="badge-tag">
          {user?.hasGithubToken ? (
            <span style={{ color: "var(--success)" }}>● GitHub: Connected</span>
          ) : (
            <span style={{ color: "var(--warning)" }}>⚠️ GitHub: Not Connected</span>
          )}
        </div>
      </div>

      {/* Step 1: Connect GitHub Token if not yet configured */}
      {user && !user.hasGithubToken && (
        <div
          style={{
            background: "rgba(99, 102, 241, 0.08)",
            border: "1px solid rgba(99, 102, 241, 0.25)",
            borderRadius: "var(--radius-sm)",
            padding: "1.25rem",
            marginBottom: "1.5rem",
          }}
        >
          <p style={{ fontSize: "0.9rem", marginBottom: "0.75rem", color: "#c7d2fe" }}>
            🔑 <strong>Connect GitHub:</strong> Enter your Personal Access Token (classic with <code>repo</code> permissions) to import your repositories.
          </p>
          <form onSubmit={handleQuickTokenSave} style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <input
              type="password"
              className="form-input"
              placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
              value={quickToken}
              onChange={(e) => setQuickToken(e.target.value)}
              style={{ flex: 1, minWidth: 260 }}
              required
            />
            <button type="submit" className="btn btn-primary" disabled={savingToken}>
              {savingToken ? <Loader2 size={16} className="spinner" /> : <Key size={16} />}
              <span>{savingToken ? "Saving..." : "Save & Fetch Repos"}</span>
            </button>
          </form>
        </div>
      )}

      {/* Step 2: Select Repository */}
      <div>
        <div className="repo-search-bar">
          <Search size={18} className="search-icon" />
          <input
            type="text"
            className="form-input repo-search-input"
            placeholder="Search repositories (e.g. portfolio, backend-api)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            disabled={!user || !user.hasGithubToken}
          />
        </div>

        <div className="repo-list">
          {!user ? (
            <div style={{ padding: "2.5rem", textAlign: "center", color: "var(--text-muted)" }}>
              Please log in to import and monitor your GitHub repositories.
            </div>
          ) : !user.hasGithubToken ? (
            <div style={{ padding: "2.5rem", textAlign: "center", color: "var(--text-muted)" }}>
              Connect your GitHub token above to load your repositories.
            </div>
          ) : loadingRepos ? (
            <div style={{ padding: "2.5rem", textAlign: "center", color: "var(--text-muted)" }}>
              <div className="spinner" style={{ width: 28, height: 28, margin: "0 auto 0.75rem" }}></div>
              Loading your GitHub repositories...
            </div>
          ) : repoError ? (
            <div style={{ padding: "2rem", textAlign: "center", color: "var(--danger)" }}>
              {repoError}
              <div style={{ marginTop: "0.75rem" }}>
                <button className="btn btn-secondary btn-sm" onClick={() => loadRepos(searchQuery)}>
                  <RefreshCw size={14} /> Retry
                </button>
              </div>
            </div>
          ) : filteredRepos.length === 0 ? (
            <div style={{ padding: "2.5rem", textAlign: "center", color: "var(--text-muted)" }}>
              No repositories found matching your search.
            </div>
          ) : (
            filteredRepos.map((repo) => (
              <div
                key={repo.fullName}
                className={`repo-item ${selectedRepo?.fullName === repo.fullName ? "selected" : ""}`}
                onClick={() => handleSelectRepo(repo)}
              >
                <div className="repo-info">
                  <img src={repo.ownerAvatar} alt={repo.owner} className="repo-avatar" />
                  <div>
                    <div className="repo-name">{repo.name}</div>
                    <div className="repo-meta">
                      {repo.owner} • {repo.language || "Code"} • Updated {new Date(repo.updatedAt).toLocaleDateString()}
                    </div>
                  </div>
                </div>

                <div>
                  <span className="badge-tag">
                    {repo.isPrivate ? <Lock size={12} /> : <Globe size={12} />}
                    {repo.isPrivate ? "Private" : "Public"}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Step 3: Configure Deployed URL & Submit Form */}
      {selectedRepo && (
        <form
          onSubmit={handleSubmit}
          style={{
            marginTop: "1.5rem",
            borderTop: "1px solid var(--border-subtle)",
            paddingTop: "1.5rem",
            animation: "fadeIn 0.3s ease",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
              gap: "1.25rem",
              marginBottom: "1.25rem",
            }}
          >
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Selected Repository</label>
              <input
                type="text"
                className="form-input"
                value={selectedRepo.fullName}
                readOnly
                style={{ background: "rgba(0,0,0,0.3)", color: "var(--indigo)", fontWeight: 600 }}
              />
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Branch to Monitor & Repair</label>
              <select
                className="form-input"
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
              >
                {branches.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name} {b.name === selectedRepo.defaultBranch ? "(default)" : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-group">
            <label>Deployed Site / Target URL (Monitored by Prometheus Blackbox)</label>
            <input
              type="url"
              className="form-input"
              placeholder="https://my-app.netlify.app or http://localhost:5000"
              value={deployedUrl}
              onChange={(e) => setDeployedUrl(e.target.value)}
              required
            />
            <small style={{ color: "var(--text-muted)", fontSize: "0.8rem", marginTop: "0.35rem", display: "block" }}>
              The ML probe monitors this live URL. If it fails or logs errors, Sweeyam AI repairs the code in the repository above.
            </small>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "1rem" }}>
            <button type="button" className="btn btn-secondary" onClick={handleCancelSelection}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submittingProject}>
              {submittingProject ? (
                <>
                  <Loader2 size={16} className="spinner" />
                  <span>Saving Project...</span>
                </>
              ) : (
                <>
                  <ArrowRight size={16} />
                  <span>Save & Start Monitoring</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
