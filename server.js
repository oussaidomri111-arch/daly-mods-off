
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

const ACCESS_KEY = process.env.ACCESS_KEY;
const SESSION_SECRET = process.env.SESSION_SECRET;

if (!ACCESS_KEY || !SESSION_SECRET || SESSION_SECRET.length < 32) {
  throw new Error("ACCESS_KEY and a 32-character SESSION_SECRET are required");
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

const unlockLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false
});

app.post("/api/unlock", unlockLimiter, (req, res) => {
  const key = typeof req.body?.key === "string" ? req.body.key : "";
  const submitted = Buffer.from(key);
  const expected = Buffer.from(ACCESS_KEY);

  const valid =
    submitted.length === expected.length &&
    crypto.timingSafeEqual(submitted, expected);

  if (!valid) {
    return res.status(401).json({
      success: false,
      message: "Invalid access key"
    });
  }

  req.session.keyAccess = true;

  res.json({
    success: true,
    message: "Access granted"
  });
});

app.get("/api/access", (req, res) => {
  res.json({ unlocked: req.session.keyAccess === true });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ success: false });
    }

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

app.listen(PORT, () => {
  console.log(`DALY MODS running on port ${PORT}`);
});
