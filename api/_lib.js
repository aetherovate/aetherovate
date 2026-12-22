const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const SALT = "aeth-vault-2047";
const OWNER_EMAIL_HASH = "e0afef14f456eb0bc5dc38b373f3d043318e5ea4fc57bd516d35c5a8aa58a487";
const OWNER_PASS_HASH = "a92b7b999a1a44b0309d4fb2c146330b2b34fb47fcd9a04aa2fadf4994ff3731";
const SECRET = process.env.ADMIN_SESSION_SECRET || process.env.OTP_SECRET || "aetherovate-hmac-key-rotate-in-vercel-env-2047";
const TMP_STORE_FILE = path.join("/tmp", "aetherovate_cloud_store_v2.json");

const COLLECTIONS = ["leads", "clients", "finance", "projects", "members", "admins", "audit", "settings"];

function sha256(str) {
  return crypto.createHash("sha256").update(String(str)).digest("hex");
}

function hmacSign(payloadStr) {
  return crypto.createHmac("sha256", SECRET).update(payloadStr).digest("base64url");
}

function createSignedToken(payloadObj) {
  const encoded = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  return `${encoded}.${hmacSign(encoded)}`;
}

function verifySignedToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = hmacSign(encoded);
  try {
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const data = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (data.exp && Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function safeEqualHex(hexA, hexB) {
  try {
    const a = Buffer.from(String(hexA), "hex");
    const b = Buffer.from(String(hexB), "hex");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function getKvConfig() {
  const url =
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    process.env.STORAGE_REST_API_URL ||
    "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    process.env.STORAGE_REST_API_TOKEN ||
    "";
  if (url && token) return { url: url.replace(/\/$/, ""), token };
  return null;
}

async function kvGet(key) {
  const kv = getKvConfig();
  if (!kv) return null;
  const res = await fetch(`${kv.url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${kv.token}` }
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data || data.result == null) return null;
  try {
    return JSON.parse(data.result);
  } catch {
    return null;
  }
}

async function kvSet(key, value) {
  const kv = getKvConfig();
  if (!kv) return false;
  const res = await fetch(`${kv.url}/set/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${kv.token}`,
      "Content-Type": "text/plain"
    },
    body: JSON.stringify(value)
  });
  return res.ok;
}

async function kvDel(key) {
  const kv = getKvConfig();
  if (!kv) return false;
  const res = await fetch(`${kv.url}/del/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${kv.token}` }
  });
  return res.ok;
}

function readTmpStore() {
  try {
    if (!fs.existsSync(TMP_STORE_FILE)) return {};
    return JSON.parse(fs.readFileSync(TMP_STORE_FILE, "utf8")) || {};
  } catch {
    return {};
  }
}

function writeTmpStore(store) {
  try {
    fs.writeFileSync(TMP_STORE_FILE, JSON.stringify(store), "utf8");
    return true;
  } catch {
    return false;
  }
}

async function getCollection(name, fallback) {
  const kv = getKvConfig();
  if (kv) {
    const val = await kvGet(`aetherovate:${name}`);
    return { data: val ?? fallback, storage: "cloud_kv" };
  }
  const tmp = readTmpStore();
  return { data: tmp[name] ?? fallback, storage: "ephemeral_tmp" };
}

async function setCollection(name, value) {
  const kv = getKvConfig();
  if (kv) {
    await kvSet(`aetherovate:${name}`, value);
    return "cloud_kv";
  }
  const tmp = readTmpStore();
  tmp[name] = value;
  writeTmpStore(tmp);
  return "ephemeral_tmp";
}

async function getStoredLeads() {
  const res = await getCollection("leads", []);
  return { leads: Array.isArray(res.data) ? res.data : [], storage: res.storage };
}

async function saveStoredLeads(leads) {
  return setCollection("leads", leads);
}

function getOwnerMeta() {
  return {
    id: "OWNER-LOCKED",
    name: "Primary Owner",
    emailHash: process.env.OWNER_EMAIL ? sha256(`${SALT}:${process.env.OWNER_EMAIL.trim().toLowerCase()}`) : OWNER_EMAIL_HASH,
    passwordHash: process.env.OWNER_PASSWORD ? sha256(`${SALT}:${process.env.OWNER_PASSWORD}`) : OWNER_PASS_HASH,
    role: "Super Admin (Owner)",
    permissions: ["dashboard", "leads", "clients", "finance", "projects", "members", "admins", "audit", "settings"],
    isOwner: true,
    locked: true,
    createdAt: "2026-01-01T00:00:00.000Z"
  };
}

function ensureLockedOwner(adminsList) {
  const list = Array.isArray(adminsList) ? adminsList : [];
  const owner = getOwnerMeta();
  const others = list.filter((a) => a && !a.isOwner && a.id !== "OWNER-LOCKED");
  return [owner, ...others];
}

function stripSensitiveAdmin(a) {
  const { passwordHash, ...safe } = a || {};
  return safe;
}

function getAuthSession(req) {
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Bearer ")) return null;
  const payload = verifySignedToken(auth.slice(7).trim());
  return payload && payload.authenticated ? payload : null;
}

function sendJson(res, status, obj) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.status(status).send(JSON.stringify(obj));
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === "object") return req.body;
  try {
    return JSON.parse(req.body);
  } catch {
    return {};
  }
}

module.exports = {
  SALT,
  COLLECTIONS,
  sha256,
  createSignedToken,
  verifySignedToken,
  safeEqualHex,
  getKvConfig,
  kvGet,
  kvSet,
  kvDel,
  getCollection,
  setCollection,
  getStoredLeads,
  saveStoredLeads,
  getOwnerMeta,
  ensureLockedOwner,
  stripSensitiveAdmin,
  getAuthSession,
  sendJson,
  parseBody
};
