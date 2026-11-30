const { Octokit } = require("@octokit/rest");

function getClient(token) {
  const authToken = token || process.env.GITHUB_DEFAULT_TOKEN;
  if (!authToken) {
    throw new Error(
      "GitHub access token is required. Please add your GitHub Personal Access Token in settings."
    );
  }
  return new Octokit({ auth: authToken });
}

// 1. List user repositories (Vercel-like selector)
async function listRepositories(token, search = "", page = 1, perPage = 30) {
  const octokit = getClient(token);
  try {
    const { data: repos } = await octokit.rest.repos.listForAuthenticatedUser({
      sort: "updated",
      direction: "desc",
      per_page: perPage,
      page: page,
      visibility: "all",
      affiliation: "owner,collaborator,organization_member",
    });

    let filtered = repos;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = repos.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          (r.full_name && r.full_name.toLowerCase().includes(q))
      );
    }

    return filtered.map((r) => ({
      id: r.id,
      name: r.name,
      fullName: r.full_name,
      owner: r.owner.login,
      ownerAvatar: r.owner.avatar_url,
      description: r.description,
      isPrivate: r.private,
      defaultBranch: r.default_branch || "main",
      htmlUrl: r.html_url,
      updatedAt: r.updated_at,
      language: r.language,
    }));
  } catch (err) {
    console.error("[GitHub listRepositories Error]", err.message);
    throw new Error(`Failed to fetch repositories from GitHub: ${err.message}`);
  }
}

// 2. List Branches for a repository
async function listBranches(token, owner, repo) {
  const octokit = getClient(token);
  try {
    const { data: branches } = await octokit.rest.repos.listBranches({
      owner,
      repo,
      per_page: 50,
    });
    return branches.map((b) => ({
      name: b.name,
      commitSha: b.commit.sha,
    }));
  } catch (err) {
    throw new Error(`Failed to list branches for ${owner}/${repo}: ${err.message}`);
  }
}

// 3. Get repository file tree (recursive)
async function getRepoTree(token, owner, repo, branch = "main") {
  const octokit = getClient(token);
  try {
    // Get commit for branch
    const { data: refData } = await octokit.rest.repos.getBranch({
      owner,
      repo,
      branch,
    });
    const commitSha = refData.commit.sha;

    // Get tree
    const { data: treeData } = await octokit.rest.git.getTree({
      owner,
      repo,
      tree_sha: commitSha,
      recursive: "true",
    });

    return (treeData.tree || [])
      .filter((item) => item.type === "blob")
      .map((item) => ({
        path: item.path,
        sha: item.sha,
        size: item.size,
      }));
  } catch (err) {
    throw new Error(`Failed to get tree for ${owner}/${repo}: ${err.message}`);
  }
}

// 4. Fetch content of a specific file
async function getFileContent(token, owner, repo, filePath, branch = "main") {
  const octokit = getClient(token);
  try {
    const { data } = await octokit.rest.repos.getContent({
      owner,
      repo,
      path: filePath,
      ref: branch,
    });

    if (data.type !== "file") {
      throw new Error(`Path ${filePath} is a directory, not a file.`);
    }

    const content = Buffer.from(data.content, "base64").toString("utf-8");
    return {
      path: filePath,
      sha: data.sha,
      content,
    };
  } catch (err) {
    throw new Error(`Failed to read file ${filePath}: ${err.message}`);
  }
}

// 5. Commit updated file directly to repository
async function commitFile(
  token,
  owner,
  repo,
  filePath,
  newContent,
  commitMessage,
  branch = "main"
) {
  const octokit = getClient(token);
  try {
    // 1. Get existing file SHA if it exists
    let existingSha;
    try {
      const { data } = await octokit.rest.repos.getContent({
        owner,
        repo,
        path: filePath,
        ref: branch,
      });
      existingSha = data.sha;
    } catch (e) {
      // File may be new
    }

    // 2. Create or update file
    const { data: commitResult } =
      await octokit.rest.repos.createOrUpdateFileContents({
        owner,
        repo,
        path: filePath,
        message: commitMessage || `fix: automated bug repair by Sweeyam AI`,
        content: Buffer.from(newContent).toString("base64"),
        branch,
        sha: existingSha,
      });

    return {
      success: true,
      commitSha: commitResult.commit.sha,
      commitUrl: commitResult.commit.html_url,
      branch,
    };
  } catch (err) {
    throw new Error(`Failed to commit file ${filePath}: ${err.message}`);
  }
}

// 6. Create a Pull Request with fixes
async function createRepairPullRequest(
  token,
  owner,
  repo,
  baseBranch = "main",
  filesToUpdate = [],
  title = "fix: autonomous anomaly repair by Sweeyam AI",
  description = "This PR was generated automatically by Sweeyam Multi-Modal Observability & Gemini AI code repair engine."
) {
  const octokit = getClient(token);
  try {
    // 1. Get base branch SHA
    const { data: refData } = await octokit.rest.repos.getBranch({
      owner,
      repo,
      branch: baseBranch,
    });
    const baseSha = refData.commit.sha;

    // 2. Create new branch
    const branchName = `sweeyam-fix-${Date.now()}`;
    await octokit.rest.git.createRef({
      owner,
      repo,
      ref: `refs/heads/${branchName}`,
      sha: baseSha,
    });

    // 3. Commit each file to new branch
    for (const file of filesToUpdate) {
      await commitFile(
        token,
        owner,
        repo,
        file.path,
        file.content,
        file.message || `fix(${file.path}): AI repair patch`,
        branchName
      );
    }

    // 4. Create Pull Request
    const { data: pr } = await octokit.rest.pulls.create({
      owner,
      repo,
      title,
      body: description,
      head: branchName,
      base: baseBranch,
    });

    return {
      success: true,
      prNumber: pr.number,
      prUrl: pr.html_url,
      branch: branchName,
    };
  } catch (err) {
    throw new Error(`Failed to create Pull Request: ${err.message}`);
  }
}

module.exports = {
  listRepositories,
  listBranches,
  getRepoTree,
  getFileContent,
  commitFile,
  createRepairPullRequest,
};
