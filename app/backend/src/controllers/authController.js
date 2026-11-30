const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { query, isDbConnected, inMemoryStore } = require("../config/db");
const { JWT_SECRET } = require("../middleware/auth");

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 1. User Registration
async function register(req, res) {
  try {
    const { email, password, githubToken } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        error: "Missing credentials",
        message: "Email and password are required fields",
      });
    }

    if (!emailRegex.test(email.trim())) {
      return res.status(400).json({
        error: "Invalid email",
        message: "Please provide a valid email address (e.g. user@domain.com)",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        error: "Weak password",
        message: "Password must be at least 6 characters long",
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    // Check if user already exists
    if (isDbConnected()) {
      const existing = await query("SELECT id FROM users WHERE email = $1", [
        cleanEmail,
      ]);
      if (existing && existing.rows.length > 0) {
        return res.status(409).json({
          error: "User already exists",
          message: "An account with this email address already exists. Please log in instead.",
        });
      }

      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(password, salt);

      const effectiveGithubToken = githubToken || process.env.GITHUB_DEFAULT_TOKEN || null;

      const result = await query(
        "INSERT INTO users (email, password_hash, github_token) VALUES ($1, $2, $3) RETURNING id, email, github_token, created_at",
        [cleanEmail, passwordHash, effectiveGithubToken]
      );

      const user = result.rows[0];
      const token = jwt.sign(
        { id: user.id, email: user.email },
        JWT_SECRET,
        { expiresIn: "7d" }
      );

      return res.status(201).json({
        success: true,
        message: "Account created successfully",
        token,
        user: {
          id: user.id,
          email: user.email,
          hasGithubToken: !!user.github_token || !!process.env.GITHUB_DEFAULT_TOKEN,
        },
      });
    } else {
      // In-Memory Mode
      const existing = inMemoryStore.users.find(
        (u) => u.email === cleanEmail
      );
      if (existing) {
        return res.status(409).json({
          error: "User already exists",
          message: "An account with this email address already exists. Please log in instead.",
        });
      }

      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(password, salt);
      const effectiveGithubToken = githubToken || process.env.GITHUB_DEFAULT_TOKEN || null;
      const newUser = {
        id: inMemoryStore.users.length + 1,
        email: cleanEmail,
        password_hash: passwordHash,
        github_token: effectiveGithubToken,
        created_at: new Date(),
      };
      inMemoryStore.users.push(newUser);

      const token = jwt.sign(
        { id: newUser.id, email: newUser.email },
        JWT_SECRET,
        { expiresIn: "7d" }
      );

      return res.status(201).json({
        success: true,
        message: "Account created successfully",
        token,
        user: {
          id: newUser.id,
          email: newUser.email,
          hasGithubToken: !!newUser.github_token || !!process.env.GITHUB_DEFAULT_TOKEN,
        },
      });
    }
  } catch (err) {
    console.error("[Register Error]", err);
    return res.status(500).json({
      error: "Registration failed",
      message: "An internal error occurred during registration. Please try again.",
    });
  }
}

// 2. User Login
async function login(req, res) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        error: "Missing fields",
        message: "Please enter both email and password",
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    let user = null;

    if (isDbConnected()) {
      const result = await query(
        "SELECT id, email, password_hash, github_token FROM users WHERE email = $1",
        [cleanEmail]
      );
      if (!result || result.rows.length === 0) {
        return res.status(404).json({
          error: "No user found",
          message: `No account exists with email "${cleanEmail}". Please check your email or register.`,
        });
      }
      user = result.rows[0];
    } else {
      user = inMemoryStore.users.find((u) => u.email === cleanEmail);
      if (!user) {
        return res.status(404).json({
          error: "No user found",
          message: `No account exists with email "${cleanEmail}". Please check your email or register.`,
        });
      }
    }

    // Verify Password
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        error: "Incorrect password",
        message: "The password you entered is incorrect. Please try again.",
      });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email },
      JWT_SECRET,
      { expiresIn: "7d" }
    );

    return res.json({
      success: true,
      message: "Login successful",
      token,
      user: {
        id: user.id,
        email: user.email,
        hasGithubToken: !!user.github_token || !!process.env.GITHUB_DEFAULT_TOKEN,
      },
    });
  } catch (err) {
    console.error("[Login Error]", err);
    return res.status(500).json({
      error: "Login failed",
      message: "An error occurred while attempting to log in. Please try again.",
    });
  }
}

// 3. Update GitHub Personal Access Token
async function updateGithubToken(req, res) {
  try {
    const { githubToken } = req.body;
    const userId = req.user.id;

    if (!githubToken || !githubToken.trim()) {
      return res.status(400).json({
        error: "Invalid token",
        message: "GitHub Personal Access Token cannot be empty",
      });
    }

    const cleanToken = githubToken.trim();

    if (isDbConnected()) {
      await query("UPDATE users SET github_token = $1 WHERE id = $2", [
        cleanToken,
        userId,
      ]);
    } else {
      const user = inMemoryStore.users.find((u) => u.id === userId);
      if (user) user.github_token = cleanToken;
    }

    return res.json({
      success: true,
      message: "GitHub token saved successfully",
      hasGithubToken: true,
    });
  } catch (err) {
    console.error("[Update GitHub Token Error]", err);
    return res.status(500).json({
      error: "Failed to update token",
      message: err.message,
    });
  }
}

// 4. Get Current User Profile
async function getProfile(req, res) {
  try {
    const userId = req.user.id;
    let user = null;

    if (isDbConnected()) {
      const result = await query(
        "SELECT id, email, github_token, created_at FROM users WHERE id = $1",
        [userId]
      );
      if (result && result.rows.length > 0) user = result.rows[0];
    } else {
      user = inMemoryStore.users.find((u) => u.id === userId);
    }

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    return res.json({
      id: user.id,
      email: user.email,
      hasGithubToken: !!user.github_token || !!process.env.GITHUB_DEFAULT_TOKEN,
      createdAt: user.created_at,
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch profile" });
  }
}

module.exports = {
  register,
  login,
  updateGithubToken,
  getProfile,
};
