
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
const KEY_ENCRYPTION_SECRET = process.env.KEY_ENCRYPTION_SECRET;

if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET must be at least 32 characters.");
}

if (!ADMIN_KEY || !DATABASE_URL) {
  throw new Error("ADMIN_KEY and DATABASE_URL are required.");
}

if (!KEY_ENCRYPTION_SECRET || KEY_ENCRYPTION_SECRET.length < 32) {
  throw new Error("KEY_ENCRYPTION_SECRET must be at least 32 characters.");
}

/* ENCRYPTION KEY */
const encryptionKey = crypto.scryptSync(
  KEY_ENCRYPTION_SECRET,
  "ISH-XIT-KEY-ENCRYPTION",
  32
);

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: process.env.NODE_ENV === "production"
    ? { rejectUnauthorized: false }
    : false
});

/* MIDDLEWARE */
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

app.use("/api", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false
}));

/* HASH */
function hashKey(key) {
  return crypto.createHash("sha256").update(key).digest("hex");
}

/* ENCRYPT KEY */
function encryptKey(key) {
  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    encryptionKey,
    iv
  );

  const encrypted = Buffer.concat([
    cipher.update(key, "utf8"),
    cipher.final()
  ]);

  const tag = cipher.getAuthTag();

  return [
    iv.toString("base64"),
    tag.toString("base64"),
    encrypted.toString("base64")
  ].join(":");
}

/* DECRYPT KEY */
function decryptKey(value) {
  if (!value) return null;

  try {
    const parts = value.split(":");

    if (parts.length !== 3) return null;

    const iv = Buffer.from(parts[0], "base64");
    const tag = Buffer.from(parts[1], "base64");
    const encrypted = Buffer.from(parts[2], "base64");

    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      encryptionKey,
      iv
    );

    decipher.setAuthTag(tag);

    return Buffer.concat([
      decipher.update(encrypted),
      decipher.final()
    ]).toString("utf8");

  } catch (error) {
    console.error("Key decryption failed.");
    return null;
  }
}

/* ADMIN CHECK */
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

  await pool.query(`
    ALTER TABLE access_keys
    ADD COLUMN IF NOT EXISTS key_type TEXT NOT NULL DEFAULT 'FREE'
  `);

  await pool.query(`
    ALTER TABLE access_keys
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ
  `);

  await pool.query(`
    ALTER TABLE access_keys
    ADD COLUMN IF NOT EXISTS key_encrypted TEXT
  `);

  console.log("ISH XIT database initialized.");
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

  delete req.session.accessKeyId;
  delete req.session.accessType;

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

    const result = await pool.query(`
      SELECT id, key_type, expires_at
      FROM access_keys
      WHERE key_hash = $1
        AND (expires_at IS NULL OR expires_at > NOW())
    `, [hashKey(key)]);

    if (result.rowCount === 0) {
      return res.status(401).json({
        message: "Invalid or expired access key."
      });
    }

    const accessKey = result.rows[0];

    req.session.admin = false;
    req.session.access = true;
    req.session.accessKeyId = accessKey.id;
    req.session.accessType = accessKey.key_type;

    res.json({
      success: true,
      access: true,
      type: accessKey.key_type,
      key_type: accessKey.key_type
    });

  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Server error."
    });
  }
});

/* CREATE KEY */
app.post("/api/admin/keys", requireAdmin, async (req, res) => {
  try {
    const key = String(req.body.key || "").trim();

    const type = String(
      req.body.type ||
      req.body.keyType ||
      req.body.key_type ||
      ""
    ).trim().toUpperCase();

    const durationDays = Number(req.body.durationDays);

    if (!key || key.length < 4 || key.length > 200) {
      return res.status(400).json({
        message: "Key must contain between 4 and 200 characters."
      });
    }

    if (!["FREE", "PREMIUM"].includes(type)) {
      return res.status(400).json({
        message: "Key type must be FREE or PREMIUM."
      });
    }

    if (
      !Number.isInteger(durationDays) ||
      durationDays < 1 ||
      durationDays > 3650
    ) {
      return res.status(400).json({
        message: "Duration must be between 1 and 3650 days."
      });
    }

    const result = await pool.query(`
      INSERT INTO access_keys
        (key_hash, key_type, expires_at, key_encrypted)
      VALUES
        ($1, $2, NOW() + ($3 * INTERVAL '1 day'), $4)
      RETURNING id, key_type, created_at, expires_at
    `, [
      hashKey(key),
      type,
      durationDays,
      encryptKey(key)
    ]);

    const created = result.rows[0];

    res.status(201).json({
      success: true,
      key,
      id: created.id,
      type: created.key_type,
      key_type: created.key_type,
      created_at: created.created_at,
      expires_at: created.expires_at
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
    const result = await pool.query(`
      SELECT
        id,
        key_type,
        key_encrypted,
        created_at,
        expires_at,
        CASE
          WHEN expires_at IS NULL THEN 'PERMANENT'
          WHEN expires_at <= NOW() THEN 'EXPIRED'
          ELSE 'ACTIVE'
        END AS status
      FROM access_keys
      ORDER BY id DESC
    `);

    const keys = result.rows.map(item => ({
      id: item.id,
      key: decryptKey(item.key_encrypted),
      key_type: item.key_type,
      created_at: item.created_at,
      expires_at: item.expires_at,
      status: item.status
    }));

    res.json({ keys });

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

    res.json({ success: true });

  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Could not delete key."
    });
  }
});

/* CHECK SESSION */
app.get("/api/access", async (req, res) => {
  try {
    if (req.session.admin) {
      return res.json({
        admin: true,
        access: false
      });
    }

    if (req.session.access && req.session.accessKeyId) {
      const result = await pool.query(`
        SELECT id, key_type
        FROM access_keys
        WHERE id = $1
          AND (expires_at IS NULL OR expires_at > NOW())
      `, [req.session.accessKeyId]);

      if (result.rowCount > 0) {
        const accessKey = result.rows[0];

        req.session.accessType = accessKey.key_type;

        return res.json({
          admin: false,
          access: true,
          type: accessKey.key_type,
          key_type: accessKey.key_type
        });
      }

      req.session.access = false;

      delete req.session.accessKeyId;
      delete req.session.accessType;
    }

    res.json({
      admin: false,
      access: false
    });

  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Session check failed."
    });
  }
});

/* LOGOUT */
app.post("/api/logout", (req, res) => {
  req.session.destroy(error => {
    if (error) {
      return res.status(500).json({
        message: "Logout failed."
      });
    }

    res.clearCookie("connect.sid");

    res.json({ success: true });
  });
});

/* START */
initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`ISH XIT running on port ${PORT}`);
    });
  })
  .catch(error => {
    console.error("Database startup failed:", error);
    process.exit(1);
  });
