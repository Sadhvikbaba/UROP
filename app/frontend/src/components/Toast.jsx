import React from "react";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";

export function Toast({ toast, onDismiss }) {
  if (!toast) return null;

  const isSuccess = toast.type === "success";
  const isDanger = toast.type === "danger";

  return (
    <div
      style={{
        position: "fixed",
        bottom: "2rem",
        right: "2rem",
        zIndex: 2000,
        minWidth: 320,
        maxWidth: 480,
        background: isSuccess
          ? "rgba(6, 78, 59, 0.95)"
          : isDanger
          ? "rgba(127, 29, 29, 0.95)"
          : "rgba(30, 41, 59, 0.95)",
        border: `1px solid ${
          isSuccess
            ? "rgba(16, 185, 129, 0.4)"
            : isDanger
            ? "rgba(239, 68, 68, 0.4)"
            : "rgba(99, 102, 241, 0.4)"
        }`,
        boxShadow: "0 12px 32px rgba(0, 0, 0, 0.5)",
        borderRadius: "var(--radius-sm)",
        backdropFilter: "blur(12px)",
        color: "#ffffff",
        padding: "0.9rem 1.25rem",
        display: "flex",
        alignItems: "center",
        gap: "0.75rem",
        animation: "modalEnter 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      {isSuccess ? (
        <CheckCircle2 size={18} style={{ color: "#86efac", flexShrink: 0 }} />
      ) : isDanger ? (
        <AlertTriangle size={18} style={{ color: "#fca5a5", flexShrink: 0 }} />
      ) : (
        <Info size={18} style={{ color: "#93c5fd", flexShrink: 0 }} />
      )}

      <span style={{ fontSize: "0.9rem", flex: 1, lineHeight: 1.4 }}>
        {toast.message}
      </span>

      <button
        onClick={onDismiss}
        style={{
          background: "transparent",
          border: "none",
          color: "rgba(255, 255, 255, 0.7)",
          cursor: "pointer",
          padding: 2,
        }}
      >
        <X size={15} />
      </button>
    </div>
  );
}
