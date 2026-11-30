import React, { useState, useEffect, useRef } from "react";
import { Navbar } from "./components/Navbar";
import { HeroSection } from "./components/HeroSection";
import { ProjectImporter } from "./components/ProjectImporter";
import { ProjectsDashboard } from "./components/ProjectsDashboard";
import { AuthModal } from "./components/AuthModal";
import { GithubTokenModal } from "./components/GithubTokenModal";
import { RepairModal } from "./components/RepairModal";
import { Toast } from "./components/Toast";
import { api, getToken, setToken } from "./services/api";

export function App() {
  const [user, setUser] = useState(null);
  const [projects, setProjects] = useState([]);
  const [loadingProjects, setLoadingProjects] = useState(false);

  // Modals
  const [authModal, setAuthModal] = useState({ isOpen: false, mode: "login" });
  const [githubModalOpen, setGithubModalOpen] = useState(false);
  const [repairModal, setRepairModal] = useState({ isOpen: false, data: null, loading: false });

  // Notifications
  const [toast, setToast] = useState(null);
  const importerRef = useRef(null);

  const showToast = (message, type = "info") => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4500);
  };

  // Check auth session on load
  useEffect(() => {
    const initSession = async () => {
      const token = getToken();
      if (!token) return;

      try {
        const profile = await api.auth.getProfile();
        setUser(profile);
        loadProjects();
      } catch (err) {
        console.warn("Session expired or invalid, logging out", err);
        handleLogout();
      }
    };

    initSession();
  }, []);

  const loadProjects = async () => {
    setLoadingProjects(true);
    try {
      const data = await api.projects.getAll();
      setProjects(data.projects || []);
    } catch (err) {
      console.error("Failed to load projects", err);
    } finally {
      setLoadingProjects(false);
    }
  };

  const handleAuthSuccess = async (mode, credentials) => {
    const data =
      mode === "login"
        ? await api.auth.login(credentials)
        : await api.auth.register(credentials);

    setToken(data.token);
    setUser(data.user);
    showToast(
      mode === "login" ? "Welcome back!" : "Account registered successfully!",
      "success"
    );
    loadProjects();
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setProjects([]);
    showToast("Logged out successfully.", "info");
  };

  const handleSaveGithubToken = async (token) => {
    await api.auth.updateGithubToken(token);
    setUser((prev) => (prev ? { ...prev, hasGithubToken: true } : prev));
  };

  const handleDeleteProject = async (id) => {
    if (!window.confirm("Are you sure you want to stop monitoring this project?")) return;

    try {
      await api.projects.delete(id);
      showToast("Project removed from monitoring.", "info");
      loadProjects();
    } catch (err) {
      showToast(err.message || "Failed to delete project", "danger");
    }
  };

  const handleStartRepair = async (projectId, anomalyId) => {
    setRepairModal({ isOpen: true, data: null, loading: true });

    try {
      const data = await api.repairs.generate({ projectId, anomalyId });
      setRepairModal({ isOpen: true, data, loading: false });
    } catch (err) {
      showToast(err.message || "Failed to generate AI repair patch", "danger");
      setRepairModal({ isOpen: false, data: null, loading: false });
    }
  };

  const scrollToImporter = () => {
    importerRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <>
      <Navbar
        user={user}
        onOpenAuth={(mode) => setAuthModal({ isOpen: true, mode })}
        onOpenGithubModal={() => setGithubModalOpen(true)}
        onLogout={handleLogout}
      />

      <main className="main-wrapper">
        <HeroSection
          onScrollToImporter={scrollToImporter}
          stats={{
            totalProjects: projects.length,
          }}
        />

        <ProjectImporter
          user={user}
          importerRef={importerRef}
          onProjectCreated={loadProjects}
          onSaveGithubToken={handleSaveGithubToken}
          showToast={showToast}
        />

        <ProjectsDashboard
          user={user}
          projects={projects}
          loading={loadingProjects}
          onRefresh={loadProjects}
          onDeleteProject={handleDeleteProject}
          onStartRepair={handleStartRepair}
          onOpenAuth={(mode) => setAuthModal({ isOpen: true, mode })}
        />
      </main>

      {/* Modals */}
      <AuthModal
        isOpen={authModal.isOpen}
        initialMode={authModal.mode}
        onClose={() => setAuthModal({ isOpen: false, mode: "login" })}
        onAuthSuccess={handleAuthSuccess}
      />

      <GithubTokenModal
        isOpen={githubModalOpen}
        onClose={() => setGithubModalOpen(false)}
        onSaveToken={handleSaveGithubToken}
      />

      <RepairModal
        isOpen={repairModal.isOpen}
        loading={repairModal.loading}
        repairData={repairModal.data}
        onClose={() => setRepairModal({ isOpen: false, data: null, loading: false })}
        onRepairApplied={loadProjects}
        showToast={showToast}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}

export default App;
