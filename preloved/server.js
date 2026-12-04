// Server preloved: file statis + API login/daftar.
// Hanya memakai modul bawaan Node.js, jadi tidak perlu "npm install".
const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");
const productRoutes = require("./products");
const orderRoutes = require("./orders");

const scrypt = promisify(crypto.scrypt);

const PORT = Number(process.env.PORT) || 3000;
// Default hanya bisa diakses dari komputer sendiri.
const HOST = process.env.HOST || "127.0.0.1";
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

const SESSION_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari
const MAX_BODY_BYTES = 10 * 1024;

/* ---------- penyimpanan (file JSON) ---------- */

function loadDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return { users: [], sessions: {} };
    throw err; // file rusak: berhenti, jangan sampai data tertimpa
  }
}

const db = loadDb();

function saveDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, DB_FILE);
}

/* ---------- password ---------- */

async function hashPassword(password, salt = crypto.randomBytes(16)) {
  const key = await scrypt(password, salt, 64);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const [saltHex, keyHex] = stored.split(":");
  const key = await scrypt(password, Buffer.from(saltHex, "hex"), 64);
  return crypto.timingSafeEqual(key, Buffer.from(keyHex, "hex"));
}

// Dipakai saat akun tidak ditemukan, supaya waktu respons tetap mirip
// dan orang tidak bisa menebak email mana yang terdaftar.
const dummyHash = hashPassword(crypto.randomBytes(16).toString("hex"));

/* ---------- sesi ---------- */

const sha256 = (value) =>
  crypto.createHash("sha256").update(value).digest("hex");

function getCookie(req, name) {
  for (const part of (req.headers.cookie || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

function sessionCookie(value, maxAgeSeconds) {
  return [
    `sid=${value}`,
    "Path=/",
    "HttpOnly", // tidak bisa dibaca JavaScript di browser
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
    IS_PRODUCTION ? "Secure" : "", // wajib HTTPS saat online
  ]
    .filter(Boolean)
    .join("; ");
}

function destroySession(req) {
  const token = getCookie(req, "sid");
  if (token) delete db.sessions[sha256(token)];
}

function createSession(req, res, userId) {
  destroySession(req);
  const now = Date.now();
  for (const [key, s] of Object.entries(db.sessions)) {
    if (s.expiresAt <= now) delete db.sessions[key];
  }
  const token = crypto.randomBytes(32).toString("hex");
  // Yang disimpan hanya hash token, bukan token aslinya.
  db.sessions[sha256(token)] = { userId, expiresAt: now + SESSION_AGE_MS };
  saveDb();
  res.setHeader("Set-Cookie", sessionCookie(token, SESSION_AGE_MS / 1000));
}

function currentUser(req) {
  const token = getCookie(req, "sid");
  if (!token) return null;
  const session = db.sessions[sha256(token)];
  if (!session || session.expiresAt <= Date.now()) return null;
  return db.users.find((u) => u.id === session.userId) || null;
}

// Jangan pernah mengirim passwordHash ke browser.
const publicUser = (u) => ({ id: u.id, username: u.username, email: u.email });

/* ---------- pembatasan percobaan ---------- */

const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;

function allow(key, max) {
  const now = Date.now();
  let entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + WINDOW_MS };
    attempts.set(key, entry);
  }
  entry.count += 1;
  return entry.count <= max;
}

setInterval(() => {
  for (const [key, entry] of attempts) {
    if (entry.resetAt <= Date.now()) attempts.delete(key);
  }
}, WINDOW_MS).unref();

/* ---------- bantuan HTTP ---------- */

class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

async function readJson(req, maxBytes = MAX_BODY_BYTES) {
  if (!(req.headers["content-type"] || "").startsWith("application/json")) {
    throw new HttpError(415, "Format permintaan harus JSON.");
  }
  const tooLarge = new HttpError(413, "Data terlalu besar.");
  if (Number(req.headers["content-length"]) > maxBytes) throw tooLarge;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    // Sisa data tetap dibaca (tanpa disimpan) agar respons error terkirim.
    if (size <= maxBytes) chunks.push(chunk);
  }
  if (size > maxBytes) throw tooLarge;
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    // ditangani di bawah
  }
  throw new HttpError(400, "Data tidak valid.");
}

// Menolak permintaan yang datang dari situs lain (perlindungan CSRF).
function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  let host = null;
  try {
    host = new URL(origin).host;
  } catch {
    // origin tidak valid
  }
  if (host !== req.headers.host) throw new HttpError(403, "Origin ditolak.");
}

const text = (value) => (typeof value === "string" ? value : "");

/* ---------- API ---------- */

async function register(req, res) {
  const body = await readJson(req);
  const username = text(body.username).trim().toLowerCase();
  const email = text(body.email).trim().toLowerCase();
  const password = text(body.password);
  const confirm = text(body.confirm);

  const fields = {};
  if (!/^[a-z0-9_.]{3,20}$/.test(username)) {
    fields.username = "3–20 karakter: huruf, angka, titik, atau garis bawah.";
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fields.email = "Masukkan alamat email yang valid.";
  }
  if (password.length < 8 || password.length > 128) {
    fields.password = "Kata sandi harus 8–128 karakter.";
  }
  if (confirm !== password) fields.confirm = "Konfirmasi kata sandi tidak sama.";
  if (Object.keys(fields).length) {
    throw new HttpError(400, "Periksa kembali isian Anda.", fields);
  }

  if (!allow(`register:${req.socket.remoteAddress}`, 20)) {
    throw new HttpError(429, "Terlalu banyak percobaan. Coba lagi nanti.");
  }

  const passwordHash = await hashPassword(password);

  // Dicek setelah hashing supaya dua pendaftaran bersamaan tidak lolos.
  if (db.users.some((u) => u.username === username)) {
    fields.username = "Username sudah dipakai.";
  }
  if (db.users.some((u) => u.email === email)) {
    fields.email = "Email sudah terdaftar.";
  }
  if (Object.keys(fields).length) {
    throw new HttpError(409, "Akun sudah ada.", fields);
  }

  const user = {
    id: crypto.randomUUID(),
    username,
    email,
    passwordHash,
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);
  createSession(req, res, user.id); // sekaligus menyimpan db
  sendJson(res, 201, { user: publicUser(user) });
}

async function login(req, res) {
  const body = await readJson(req);
  const identifier = text(body.identifier).trim().toLowerCase();
  const password = text(body.password);

  const fields = {};
  if (!identifier) fields.identifier = "Isi email atau username.";
  if (!password) fields.password = "Isi kata sandi.";
  if (Object.keys(fields).length) {
    throw new HttpError(400, "Periksa kembali isian Anda.", fields);
  }

  const user = db.users.find(
    (u) => u.email === identifier || u.username === identifier,
  );
  const ip = req.socket.remoteAddress;
  const accountKey = `login:${ip}:${user ? user.id : identifier}`;
  // Maks. 30 percobaan per IP dan 5 per akun dalam 15 menit.
  if (!allow(`login:${ip}`, 30) || !allow(accountKey, 5)) {
    throw new HttpError(
      429,
      "Terlalu banyak percobaan. Coba lagi dalam 15 menit.",
    );
  }

  const valid =
    password.length <= 128 &&
    (await verifyPassword(
      password,
      user ? user.passwordHash : await dummyHash,
    ));
  if (!user || !valid) {
    throw new HttpError(401, "Email/username atau kata sandi salah.");
  }

  attempts.delete(accountKey);
  createSession(req, res, user.id);
  sendJson(res, 200, { user: publicUser(user) });
}

function logout(req, res) {
  destroySession(req);
  saveDb();
  res.setHeader("Set-Cookie", sessionCookie("", 0));
  sendJson(res, 200, { ok: true });
}

function me(req, res) {
  const user = currentUser(req);
  sendJson(res, 200, { user: user ? publicUser(user) : null });
}

const routes = [
  ["POST", /^\/api\/register$/, register],
  ["POST", /^\/api\/login$/, login],
  ["POST", /^\/api\/logout$/, logout],
  ["GET", /^\/api\/me$/, me],
  ...productRoutes({
    db,
    saveDb,
    uploadDir: UPLOAD_DIR,
    currentUser,
    readJson,
    sendJson,
    allow,
    HttpError,
  }),
  ...orderRoutes({
    db,
    saveDb,
    currentUser,
    readJson,
    sendJson,
    allow,
    HttpError,
  }),
];

async function handleApi(req, res, pathname) {
  for (const [method, pattern, handler] of routes) {
    const match = req.method === method && pathname.match(pattern);
    if (!match) continue;
    if (method !== "GET") checkOrigin(req);
    return handler(req, res, ...match.slice(1));
  }
  throw new HttpError(404, "API tidak ditemukan.");
}

/* ---------- file statis (hanya folder public/) ---------- */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function serveStatic(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    throw new HttpError(405, "Metode tidak diizinkan.");
  }
  // Foto barang: hanya nama acak buatan server yang boleh diakses.
  const photo = pathname.match(/^\/uploads\/([a-f0-9]{32}\.jpg)$/);
  if (photo) return sendFile(req, res, path.join(UPLOAD_DIR, photo[1]));

  let relative;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, "Alamat tidak valid.");
  }
  if (relative === "/") relative = "/index.html";
  const file = path.join(PUBLIC_DIR, relative);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    throw new HttpError(404, "Halaman tidak ditemukan.");
  }
  sendFile(req, res, file);
}

function sendFile(req, res, file) {
  const type = MIME[path.extname(file)];
  if (!type) throw new HttpError(404, "Halaman tidak ditemukan.");
  let content;
  try {
    content = fs.readFileSync(file);
  } catch {
    throw new HttpError(404, "Halaman tidak ditemukan.");
  }
  res.writeHead(200, { "Content-Type": type });
  res.end(req.method === "HEAD" ? undefined : content);
}

const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  try {
    const pathname = req.url.split("?")[0];
    if (pathname.startsWith("/api/")) {
      await handleApi(req, res, pathname);
    } else {
      serveStatic(req, res, pathname);
    }
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(err);
    if (res.headersSent) return res.end();
    sendJson(res, err.status || 500, {
      error: err.status ? err.message : "Terjadi kesalahan pada server.",
      fields: err.fields,
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`preloved berjalan di http://localhost:${PORT}`);
});
