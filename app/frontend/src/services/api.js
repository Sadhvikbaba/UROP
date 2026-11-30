const API_BASE = "/api";

export function getToken() {
  return localStorage.getItem("sweeyam_token");
}

export function setToken(token) {
  if (token) {
    localStorage.setItem("sweeyam_token", token);
  } else {
    localStorage.removeItem("sweeyam_token");
  }
}

async function request(endpoint, options = {}) {
  const token = getToken();
  const headers = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const errorMsg = data.message || data.error || `Request failed with status ${response.status}`;
    const err = new Error(errorMsg);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

export const api = {
  auth: {
    login: (credentials) =>
      request("/auth/login", {
        method: "POST",
        body: JSON.stringify(credentials),
      }),
    register: (userData) =>
      request("/auth/register", {
        method: "POST",
        body: JSON.stringify(userData),
      }),
    getProfile: () => request("/auth/me"),
    updateGithubToken: (githubToken) =>
      request("/auth/github-token", {
        method: "POST",
        body: JSON.stringify({ githubToken }),
      }),
  },

  github: {
    getRepositories: (search = "") =>
      request(`/github/repositories?search=${encodeURIComponent(search)}`),
    getBranches: (owner, repo) =>
      request(`/github/repositories/${owner}/${repo}/branches`),
  },

  projects: {
    getAll: () => request("/projects"),
    create: (project) =>
      request("/projects", {
        method: "POST",
        body: JSON.stringify(project),
      }),
    delete: (id) =>
      request(`/projects/${id}`, {
        method: "DELETE",
      }),
  },

  repairs: {
    generate: ({ projectId, anomalyId }) =>
      request("/repairs/generate", {
        method: "POST",
        body: JSON.stringify({ projectId, anomalyId }),
      }),
    apply: ({ repairId, commitMessage, createPR }) =>
      request("/repairs/apply", {
        method: "POST",
        body: JSON.stringify({ repairId, commitMessage, createPR }),
      }),
  },
};
