const githubService = require("../services/githubService");
const { query, isDbConnected, inMemoryStore } = require("../config/db");

// Helper to get user's token from DB/Memory or header
async function getUserToken(userId, reqHeaderToken) {
  if (reqHeaderToken) return reqHeaderToken;

  if (isDbConnected()) {
    const res = await query("SELECT github_token FROM users WHERE id = $1", [
      userId,
    ]);
    if (res && res.rows.length > 0 && res.rows[0].github_token) {
      return res.rows[0].github_token;
    }
  } else {
    const user = inMemoryStore.users.find((u) => u.id === userId);
    if (user && user.github_token) return user.github_token;
  }

  return process.env.GITHUB_DEFAULT_TOKEN || null;
}

// 1. List Repositories
async function getRepositories(req, res) {
  try {
    const search = req.query.search || "";
    const page = parseInt(req.query.page || "1", 10);
    const token = await getUserToken(
      req.user.id,
      req.headers["x-github-token"]
    );

    if (!token) {
      return res.status(400).json({
        error: "GitHub Token Missing",
        message:
          "Please configure your GitHub Personal Access Token to import repositories.",
      });
    }

    const repos = await githubService.listRepositories(token, search, page);
    return res.json({ success: true, count: repos.length, repositories: repos });
  } catch (err) {
    return res.status(500).json({
      error: "GitHub API Error",
      message: err.message,
    });
  }
}

// 2. List Branches for a repository
async function getBranches(req, res) {
  try {
    const { owner, repo } = req.params;
    const token = await getUserToken(
      req.user.id,
      req.headers["x-github-token"]
    );

    const branches = await githubService.listBranches(token, owner, repo);
    return res.json({ success: true, branches });
  } catch (err) {
    return res.status(500).json({
      error: "Failed to fetch branches",
      message: err.message,
    });
  }
}

module.exports = {
  getRepositories,
  getBranches,
  getUserToken,
};
