
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const app = express();
const PORT = process.env.PORT || 3000;

const SESSION_SECRET = process.env.SESSION_SECRET;
const ADMIN_KEY = process.env.ADMIN_KEY;
const DATABASE_URL = process.env.DATABASE_URL;

if (!SESSION_SECRET || SESSION_SECRET.length < 32 ||
    !ADMIN_KEY || !DATABASE_URL) {
  throw new Error("Missing required environment variables");
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS access_keys (
      id SERIAL PRIMARY KEY,
      key_hash TEXT UNIQUE NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json());

app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: "auto",
    sameSite: "lax",
    maxAge: 24 * 60 * 60 * 1000
  }
}));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false
});

function hashKey(key) {
  return crypto.createHash("sha256").update(key).digest("hex");
}

function requireAdmin(req, res, next) {
  if (req.session.isAdmin) return next();
  return res.status(401).json({ success: false });
}

function requireUser(req, res, next) {
  if (req.session.keyAccess) return next();
  return res.status(401).json({ success: false });
}

// User login
app.post("/api/unlock", limiter, async (req, res) => {
  try {
    const key = typeof req.body?.key === "string" ? req.body.key : "";

    if (!key || key.length > 200) {
      return res.status(401).json({ success: false });
    }

    const result = await pool.query(
      "SELECT id FROM access_keys WHERE key_hash = $1",
      [hashKey(key)]
    );

    if (result.rowCount === 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid access key"
      });
    }

    req.session.keyAccess = true;
    req.session.isAdmin = false;

    res.json({ success: true });
  } catch (error) {
    console.error("Login error:", error.message);
    res.status(500).json({ success: false });
  }
});

// Admin login
app.post("/api/admin/login", limiter, (req, res) => {
  const submitted = Buffer.from(
    typeof req.body?.key === "string" ? req.body.key : ""
  );
  const expected = Buffer.from(ADMIN_KEY);

  const valid = submitted.length === expected.length &&
    crypto.timingSafeEqual(submitted, expected);

  if (!valid) {
    return res.status(401).json({ success: false });
  }

  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ success: false });

    req.session.isAdmin = true;
    res.json({ success: true });
  });
});

// Admin: list keys (only shows creation dates, never plaintext keys)
app.get("/api/admin/keys", requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, created_at FROM access_keys ORDER BY id DESC"
    );
    res.json({ keys: result.rows });
  } catch {
    res.status(500).json({ success: false });
  }
});

// Admin: create a key
app.post("/api/admin/keys", requireAdmin, async (req, res) => {
  try {
    const key = crypto.randomBytes(18).toString("hex");

    await pool.query(
      "INSERT INTO access_keys (key_hash) VALUES ($1)",
      [hashKey(key)]
    );

    res.json({ success: true, key });
  } catch {
    res.status(500).json({ success: false });
  }
});

// Admin: delete a key
app.delete("/api/admin/keys/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ success: false });
  }

  try {
    await pool.query("DELETE FROM access_keys WHERE id = $1", [id]);
    res.json({ success: true });
  } catch {
    res.status(500).json({ success: false });
  }
});

app.get("/api/access", (req, res) => {
  res.json({
    unlocked: req.session.keyAccess === true,
    admin: req.session.isAdmin === true
  });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) return res.status(500).json({ success: false });
    res.clearCookie("connect.sid");
    res.json({ success: true });
  });
});

app.get("/api/status", (req, res) => {
  res.json({ status: "ONLINE" });
});

app.use(express.static(path.join(__dirname, "public")));

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log("OUSSAID MODS running on port " + PORT);
    });
  })
  .catch((error) => {
    console.error("Database initialization failed:", error.message);
    process.exit(1);
  });
