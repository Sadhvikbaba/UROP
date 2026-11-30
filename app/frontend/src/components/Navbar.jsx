import React from "react";
import { Zap, LogOut, LogIn, CheckCircle2, AlertTriangle } from "lucide-react";
import { GithubIcon } from "./GithubIcon";

export function Navbar({
  user,
  onOpenAuth,
  onOpenGithubModal,
  onLogout,
}) {
  return (
    <nav className="navbar">
      <a href="#" className="brand">
        <div className="brand-icon">
          <Zap size={20} />
        </div>
        <span>Sweeyam</span>
        <span className="brand-badge">AI Self-Healing</span>
      </a>

      <div className="nav-actions">
        {user ? (
          <>
            <div className="user-badge">
              <span className="user-dot"></span>
              <span>{user.email}</span>
            </div>

            <button
              className="btn btn-secondary btn-sm"
              onClick={onOpenGithubModal}
              title="Configure GitHub Personal Access Token"
            >
              <GithubIcon size={15} />
              <span>
                {user.hasGithubToken ? "GitHub Connected" : "Connect GitHub"}
              </span>
              {user.hasGithubToken ? (
                <CheckCircle2 size={13} style={{ color: "var(--success)" }} />
              ) : (
                <AlertTriangle size={13} style={{ color: "var(--warning)" }} />
              )}
            </button>

            <button className="btn btn-secondary btn-sm" onClick={onLogout}>
              <LogOut size={15} />
              <span>Log Out</span>
            </button>
          </>
        ) : (
          <button className="btn btn-primary btn-sm" onClick={() => onOpenAuth("login")}>
            <LogIn size={15} />
            <span>Log In</span>
          </button>
        )}
      </div>
    </nav>
  );
}
