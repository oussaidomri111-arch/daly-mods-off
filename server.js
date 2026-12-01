
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const app = express();
app.set("trust proxy", 1);

const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET;
const ADMIN_KEY = process.env.ADMIN_KEY;
const DATABASE_URL = process.env.DATABASE_URL;

if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET must be at least 32 characters.");
}

if (!ADMIN_KEY || !DATABASE_URL) {
  throw new Error("ADMIN_KEY and DATABASE_URL are required.");
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: process.env.NODE_ENV === "production"
    ? { rejectUnauthorized: false }
    : false
});

app.use(helmet());
app.use(express.json());

app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 24 * 60 * 60 * 1000
  }
}));

app.use(express.static(path.join(__dirname, "public")));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false
});

app.use("/api", limiter);

function hashKey(key) {
  return crypto
    .createHash("sha256")
    .update(key)
    .digest("hex");
}

function requireAdmin(req, res, next) {
  if (!req.session.admin) {
    return res.status(401).json({
      message: "Admin login required."
    });
  }

  next();
}

/* DATABASE */
async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS access_keys (
      id SERIAL PRIMARY KEY,
      key_hash TEXT UNIQUE NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  console.log("Database initialized.");
}

/* ADMIN LOGIN */
app.post("/api/admin/login", (req, res) => {
  const key = String(req.body.key || "");

  const valid =
    key.length === ADMIN_KEY.length &&
    crypto.timingSafeEqual(
      Buffer.from(key),
      Buffer.from(ADMIN_KEY)
    );

  if (!valid) {
    return res.status(401).json({
      message: "Invalid admin key."
    });
  }

  req.session.admin = true;
  req.session.access = false;

  res.json({
    success: true,
    admin: true
  });
});

/* USER LOGIN */
app.post("/api/unlock", async (req, res) => {
  try {
    const key = String(req.body.key || "").trim();

    if (!key || key.length > 200) {
      return res.status(400).json({
        message: "Invalid key."
      });
    }

    const result = await pool.query(
      "SELECT id FROM access_keys WHERE key_hash = $1",
      [hashKey(key)]
    );

    if (result.rowCount === 0) {
      return res.status(401).json({
        message: "Invalid access key."
      });
    }

    req.session.admin = false;
    req.session.access = true;

    res.json({
      success: true,
      access: true
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Server error."
    });
  }
});

/* CREATE CUSTOM KEY */
app.post("/api/admin/keys", requireAdmin, async (req, res) => {
  try {
    const key = String(req.body.key || "").trim();

    if (!key || key.length < 4 || key.length > 200) {
      return res.status(400).json({
        message: "Key must contain between 4 and 200 characters."
      });
    }

    const result = await pool.query(
      `INSERT INTO access_keys (key_hash)
       VALUES ($1)
       RETURNING id, created_at`,
      [hashKey(key)]
    );

    res.status(201).json({
      success: true,
      key,
      id: result.rows[0].id,
      created_at: result.rows[0].created_at
    });

  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        message: "This key already exists."
      });
    }

    console.error(error);
    res.status(500).json({
      message: "Could not create key."
    });
  }
});

/* LIST KEYS */
app.get("/api/admin/keys", requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, created_at
       FROM access_keys
       ORDER BY id DESC`
    );

    res.json({
      keys: result.rows
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Could not load keys."
    });
  }
});

/* DELETE KEY */
app.delete("/api/admin/keys/:id", requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({
        message: "Invalid key ID."
      });
    }

    const result = await pool.query(
      "DELETE FROM access_keys WHERE id = $1",
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        message: "Key not found."
      });
    }

    res.json({
      success: true
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Could not delete key."
    });
  }
});

/* CHECK SESSION */
app.get("/api/access", (req, res) => {
  res.json({
    admin: Boolean(req.session.admin),
    access: Boolean(req.session.access)
  });
});

/* LOGOUT */
app.post("/api/logout", (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      return res.status(500).json({
        message: "Logout failed."
      });
    }

    res.clearCookie("connect.sid");
    res.json({
      success: true
    });
  });
});

/* START SERVER */
initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`OUSSAID MODS running on port ${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Database startup failed:", error);
    process.exit(1);
  });
