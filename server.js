const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');
const crypto = require('crypto');

const app = express();
const db = new Database(path.join(__dirname, 'data', 'daly-mods.sqlite'));
const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || 'development-only-change-me';

// Database schema
 db.pragma('journal_mode = WAL');
 db.exec(`
 CREATE TABLE IF NOT EXISTS users (
   id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE,
   password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user',
   created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, disabled INTEGER NOT NULL DEFAULT 0
 );
 CREATE TABLE IF NOT EXISTS access_keys (
   id INTEGER PRIMARY KEY AUTOINCREMENT, key_value TEXT NOT NULL UNIQUE,
   label TEXT DEFAULT '', user_id INTEGER, expires_at TEXT, max_uses INTEGER DEFAULT 1,
   uses INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
   created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
   FOREIGN KEY(user_id) REFERENCES users(id)
 );
 CREATE TABLE IF NOT EXISTS products (
   id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT DEFAULT '',
   category TEXT DEFAULT 'Digital', price TEXT DEFAULT 'Contact us', download_url TEXT DEFAULT '',
   active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
 );
 CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, user_id INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 `);
 db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES ('service_status','ONLINE')").run();

// Bootstrap an administrator from environment variables on first launch.
const adminEmail = process.env.ADMIN_EMAIL;
const adminPassword = process.env.ADMIN_PASSWORD;
if (adminEmail && adminPassword && !db.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").get()) {
  const hash = bcrypt.hashSync(adminPassword, 12);
  db.prepare("INSERT OR IGNORE INTO users(email,password_hash,role) VALUES (?,?, 'admin')").run(adminEmail.toLowerCase(), hash);
  console.log(`Admin account initialized for ${adminEmail}`);
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '30kb' }));
app.use(express.urlencoded({ extended: false }));
app.use(session({
  name: 'daly.sid', secret: SESSION_SECRET, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 1000 * 60 * 60 * 8 }
}));
app.use(express.static(path.join(__dirname, 'public')));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false });
const keyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });

function requireUser(req,res,next) {
  if (!req.session.user) return res.status(401).json({ error: 'Please sign in first.' });
  const user = db.prepare('SELECT id,email,role,disabled FROM users WHERE id=?').get(req.session.user.id);
  if (!user || user.disabled) { req.session.destroy(()=>{}); return res.status(401).json({error:'Account unavailable.'}); }
  req.user = user; next();
}
function requireAdmin(req,res,next) {
  if (!req.user || req.user.role !== 'admin') return res.status(403).json({error:'Admin access required.'});
  next();
}
function logEvent(type,userId=null) { db.prepare('INSERT INTO events(type,user_id) VALUES (?,?)').run(type,userId); }
function safeUser(u) { return {id:u.id,email:u.email,role:u.role,created_at:u.created_at,disabled:!!u.disabled}; }

app.get('/api/status', (req,res) => res.json({status: db.prepare("SELECT value FROM settings WHERE key='service_status'").get().value}));

// Single shared access key: configure ACCESS_KEY in the hosting environment.
app.post('/api/unlock', keyLimiter, (req, res) => {
  const supplied = String(req.body.key || '');
  const expected = String(process.env.ACCESS_KEY || '');
  if (!expected) return res.status(503).json({ error: 'Access key is not configured yet. Please contact the site owner.' });
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!valid) return res.status(401).json({ error: 'Invalid access key.' });
  req.session.keyAccess = true;
  res.json({ ok: true, message: 'Access granted! Welcome to DALY MODS.' });
});
app.get('/api/me', (req,res) => {
  if (!req.session.user) return res.json({user:null});
  const u = db.prepare('SELECT id,email,role,created_at,disabled FROM users WHERE id=?').get(req.session.user.id);
  if (!u || u.disabled) return res.json({user:null});
  res.json({user:safeUser(u)});
});
app.post('/api/register', authLimiter, async (req,res) => {
  const email = String(req.body.email||'').trim().toLowerCase();
  const password = String(req.body.password||'');
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 10) return res.status(400).json({error:'Enter a valid email and a password of at least 10 characters.'});
  try {
    const hash = await bcrypt.hash(password,12);
    const result = db.prepare('INSERT INTO users(email,password_hash) VALUES (?,?)').run(email,hash);
    req.session.user = {id:Number(result.lastInsertRowid)}; logEvent('register',Number(result.lastInsertRowid));
    res.json({ok:true});
  } catch(e) { res.status(409).json({error:'This email may already be registered.'}); }
});
app.post('/api/login', authLimiter, async (req,res) => {
  const email = String(req.body.email||'').trim().toLowerCase();
  const password = String(req.body.password||'');
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!u || u.disabled || !(await bcrypt.compare(password,u.password_hash))) return res.status(401).json({error:'Incorrect email or password.'});
  req.session.user = {id:u.id}; logEvent('login',u.id); res.json({ok:true});
});
app.post('/api/logout', (req,res) => req.session.destroy(()=>res.json({ok:true})));
app.post('/api/keys/redeem', requireUser, keyLimiter, (req,res) => {
  const value = String(req.body.key||'').trim();
  if (!value || value.length > 100) return res.status(400).json({error:'Enter a valid access key.'});
  const key = db.prepare('SELECT * FROM access_keys WHERE key_value=?').get(value);
  if (!key || !key.active) return res.status(404).json({error:'Key not found or disabled.'});
  if (key.expires_at && new Date(key.expires_at).getTime() < Date.now()) return res.status(410).json({error:'This key has expired.'});
  if (key.uses >= key.max_uses) return res.status(409).json({error:'This key has reached its usage limit.'});
  if (key.user_id && key.user_id !== req.user.id) return res.status(403).json({error:'This key belongs to another account.'});
  db.prepare('UPDATE access_keys SET uses=uses+1,user_id=COALESCE(user_id,?) WHERE id=?').run(req.user.id,key.id);
  logEvent('key_redeemed',req.user.id); res.json({ok:true,label:key.label||'Access granted',expires_at:key.expires_at});
});
app.get('/api/products', (req,res) => res.json({products:db.prepare('SELECT id,title,description,category,price,download_url FROM products WHERE active=1 ORDER BY id DESC').all()}));

app.get('/api/admin/overview', requireUser, requireAdmin, (req,res) => {
  res.json({users:db.prepare('SELECT COUNT(*) n FROM users WHERE role="user"').get().n,
    activeKeys:db.prepare('SELECT COUNT(*) n FROM access_keys WHERE active=1').get().n,
    products:db.prepare('SELECT COUNT(*) n FROM products WHERE active=1').get().n,
    events:db.prepare('SELECT COUNT(*) n FROM events').get().n,
    status:db.prepare("SELECT value FROM settings WHERE key='service_status'").get().value});
});
app.get('/api/admin/users', requireUser, requireAdmin, (req,res) => res.json({users:db.prepare('SELECT id,email,role,created_at,disabled FROM users ORDER BY id DESC').all().map(safeUser)}));
app.patch('/api/admin/users/:id', requireUser, requireAdmin, (req,res) => {
  const id=Number(req.params.id); if (id===req.user.id) return res.status(400).json({error:'You cannot disable your own admin account.'});
  db.prepare('UPDATE users SET disabled=? WHERE id=? AND role="user"').run(req.body.disabled?1:0,id); res.json({ok:true});
});
app.get('/api/admin/keys', requireUser, requireAdmin, (req,res) => res.json({keys:db.prepare('SELECT k.*,u.email FROM access_keys k LEFT JOIN users u ON u.id=k.user_id ORDER BY k.id DESC').all()}));
app.post('/api/admin/keys', requireUser, requireAdmin, (req,res) => {
  const label=String(req.body.label||'').slice(0,80); const days=Math.max(0,Math.min(3650,Number(req.body.days)||0));
  const maxUses=Math.max(1,Math.min(10000,Number(req.body.max_uses)||1));
  const key='DALY-'+crypto.randomBytes(12).toString('hex').toUpperCase();
  const expires=days?new Date(Date.now()+days*86400000).toISOString():null;
  db.prepare('INSERT INTO access_keys(key_value,label,expires_at,max_uses) VALUES (?,?,?,?)').run(key,label,expires,maxUses);
  res.json({ok:true,key,expires_at:expires});
});
app.patch('/api/admin/keys/:id', requireUser, requireAdmin, (req,res) => {db.prepare('UPDATE access_keys SET active=? WHERE id=?').run(req.body.active?1:0,Number(req.params.id));res.json({ok:true});});
app.delete('/api/admin/keys/:id', requireUser, requireAdmin, (req,res) => {db.prepare('DELETE FROM access_keys WHERE id=?').run(Number(req.params.id));res.json({ok:true});});
app.get('/api/admin/products', requireUser, requireAdmin, (req,res) => res.json({products:db.prepare('SELECT * FROM products ORDER BY id DESC').all()}));
app.post('/api/admin/products', requireUser, requireAdmin, (req,res) => {
  const title=String(req.body.title||'').trim().slice(0,100); if(!title) return res.status(400).json({error:'Product title is required.'});
  db.prepare('INSERT INTO products(title,description,category,price,download_url) VALUES (?,?,?,?,?)').run(title,String(req.body.description||'').slice(0,1000),String(req.body.category||'Digital').slice(0,50),String(req.body.price||'Contact us').slice(0,40),String(req.body.download_url||'').slice(0,500));res.json({ok:true});
});
app.patch('/api/admin/products/:id', requireUser, requireAdmin, (req,res) => {db.prepare('UPDATE products SET active=? WHERE id=?').run(req.body.active?1:0,Number(req.params.id));res.json({ok:true});});
app.delete('/api/admin/products/:id', requireUser, requireAdmin, (req,res) => {db.prepare('DELETE FROM products WHERE id=?').run(Number(req.params.id));res.json({ok:true});});
app.post('/api/admin/status', requireUser, requireAdmin, (req,res) => {const s=req.body.status==='MAINTENANCE'?'MAINTENANCE':'ONLINE';db.prepare("UPDATE settings SET value=? WHERE key='service_status'").run(s);res.json({ok:true,status:s});});

app.get('*', (req,res) => res.sendFile(path.join(__dirname,'public','index.html')));
app.listen(PORT,()=>console.log(`DALY MODS running at http://localhost:${PORT}`));
