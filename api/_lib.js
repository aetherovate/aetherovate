const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const SALT = "aeth-vault-2047";
const OWNER_EMAIL_HASH = "e0afef14f456eb0bc5dc38b373f3d043318e5ea4fc57bd516d35c5a8aa58a487";
const OWNER_PASS_HASH = "a92b7b999a1a44b0309d4fb2c146330b2b34fb47fcd9a04aa2fadf4994ff3731";
const SECRET = process.env.ADMIN_SESSION_SECRET || process.env.OTP_SECRET || "aetherovate-hmac-key-rotate-in-vercel-env-2047";
const DB_NAME = process.env.MONGODB_DB || "aetherovate";
const TMP_STORE_FILE = path.join("/tmp", "aetherovate_cloud_store_v2.json");

const COLLECTIONS = ["leads", "clients", "finance", "projects", "planning", "members", "careers", "admins", "audit", "settings"];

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

// =========================================================
// MONGODB ATLAS CONNECTION (Serverless Cached Client)
// Auto-detects MONGODB_URI, MONGODB_URL, MONGO_URI, or ANY Vercel integration prefix
// =========================================================
function findMongoEnv() {
  const priority = ["MONGODB_URI", "MONGODB_URL", "MONGO_URI", "MONGO_URL", "DATABASE_URL"];
  for (const key of priority) {
    const val = String(process.env[key] || "").trim();
    if (val.startsWith("mongodb+srv://") || val.startsWith("mongodb://")) {
      return { key, uri: val };
    }
  }
  for (const key of Object.keys(process.env)) {
    const val = String(process.env[key] || "").trim();
    if (val.startsWith("mongodb+srv://") || val.startsWith("mongodb://")) {
      return { key, uri: val };
    }
  }
  return { key: null, uri: "" };
}

function getMongoUri() {
  return findMongoEnv().uri;
}

async function getMongoDb() {
  const { uri } = findMongoEnv();
  if (!uri) return null;
  if (!global._aethMongoPromise || global._aethMongoUri !== uri) {
    const { MongoClient } = require("mongodb");
    const client = new MongoClient(uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000
    });
    global._aethMongoUri = uri;
    global._aethMongoPromise = client.connect().catch((err) => {
      global._aethMongoPromise = null;
      global._aethMongoUri = null;
      throw err;
    });
  }
  const client = await global._aethMongoPromise;
  return client.db(DB_NAME);
}

// =========================================================
// OPTIONAL UPSTASH REDIS / VERCEL KV FALLBACK
// =========================================================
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
  try { return JSON.parse(data.result); } catch { return null; }
}

async function kvSet(key, value) {
  const kv = getKvConfig();
  if (!kv) return false;
  const res = await fetch(`${kv.url}/set/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${kv.token}`, "Content-Type": "text/plain" },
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

// =========================================================
// EPHEMERAL /tmp FALLBACK (Only when no Cloud DB env var set)
// =========================================================
function readTmpStore() {
  try {
    if (!fs.existsSync(TMP_STORE_FILE)) return {};
    return JSON.parse(fs.readFileSync(TMP_STORE_FILE, "utf8")) || {};
  } catch { return {}; }
}

function writeTmpStore(store) {
  try {
    fs.writeFileSync(TMP_STORE_FILE, JSON.stringify(store), "utf8");
    return true;
  } catch { return false; }
}

function getStorageMode() {
  if (getMongoUri()) return "mongodb";
  if (getKvConfig()) return "cloud_kv";
  return "ephemeral_tmp";
}

function stripMongoId(doc) {
  if (!doc) return doc;
  const { _id, ...rest } = doc;
  return rest;
}

// =========================================================
// UNIFIED COLLECTION CRUD (MongoDB Atlas > Redis KV > /tmp)
// =========================================================
async function getCollection(name, fallback) {
  if (getMongoUri()) {
    const db = await getMongoDb();
    if (name === "settings") {
      const doc = await db.collection("settings").findOne({ _id: "company" });
      return { data: doc ? stripMongoId(doc) : (fallback || {}), storage: "mongodb" };
    }
    const sortField = name === "audit" ? "timestamp" : "createdAt";
    const docs = await db.collection(name).find({}).sort({ [sortField]: -1 }).limit(1000).toArray();
    return { data: docs.map(stripMongoId), storage: "mongodb" };
  }

  if (getKvConfig()) {
    const val = await kvGet(`aetherovate:${name}`);
    return { data: val ?? fallback, storage: "cloud_kv" };
  }

  const tmp = readTmpStore();
  return { data: tmp[name] ?? fallback, storage: "ephemeral_tmp" };
}

async function setCollection(name, value) {
  if (getMongoUri()) {
    const db = await getMongoDb();
    const col = db.collection(name);
    if (name === "settings") {
      const obj = value && typeof value === "object" ? value : {};
      await col.replaceOne({ _id: "company" }, { _id: "company", ...obj, updatedAt: new Date().toISOString() }, { upsert: true });
      return "mongodb";
    }
    const arr = Array.isArray(value) ? value : [];
    const ids = [];
    const ops = arr.map((item) => {
      const id = String(item.id || `${name}-${Date.now()}-${Math.floor(Math.random() * 10000)}`);
      ids.push(id);
      const doc = { ...item, id, _id: id };
      return { replaceOne: { filter: { _id: id }, replacement: doc, upsert: true } };
    });
    if (ops.length) {
      await col.bulkWrite(ops, { ordered: false });
    }
    await col.deleteMany(ids.length ? { _id: { $nin: ids } } : {});
    return "mongodb";
  }

  if (getKvConfig()) {
    await kvSet(`aetherovate:${name}`, value);
    return "cloud_kv";
  }

  const tmp = readTmpStore();
  tmp[name] = value;
  writeTmpStore(tmp);
  return "ephemeral_tmp";
}

async function appendAuditDoc(entry) {
  if (getMongoUri()) {
    const db = await getMongoDb();
    const id = String(entry.id || `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`);
    await db.collection("audit").replaceOne({ _id: id }, { ...entry, id, _id: id }, { upsert: true });
    return "mongodb";
  }
  const { data: list } = await getCollection("audit", []);
  const next = [entry, ...(Array.isArray(list) ? list : [])].slice(0, 1000);
  return setCollection("audit", next);
}

async function saveResumeDoc(memberId, record) {
  if (getMongoUri()) {
    const db = await getMongoDb();
    await db.collection("resumes").replaceOne(
      { _id: String(memberId) },
      { ...record, _id: String(memberId), memberId: String(memberId) },
      { upsert: true }
    );
    return "mongodb";
  }
  if (getKvConfig()) {
    await kvSet(`aetherovate:resume:${memberId}`, record);
    return "cloud_kv";
  }
  const tmpRes = await getCollection("resumes_map", {});
  const map = tmpRes.data && typeof tmpRes.data === "object" ? tmpRes.data : {};
  map[memberId] = record;
  return setCollection("resumes_map", map);
}

async function getResumeDoc(memberId) {
  if (getMongoUri()) {
    const db = await getMongoDb();
    const doc = await db.collection("resumes").findOne({ _id: String(memberId) });
    return doc ? stripMongoId(doc) : null;
  }
  if (getKvConfig()) {
    return kvGet(`aetherovate:resume:${memberId}`);
  }
  const tmpRes = await getCollection("resumes_map", {});
  const map = tmpRes.data && typeof tmpRes.data === "object" ? tmpRes.data : {};
  return map[memberId] || null;
}

async function deleteResumeDoc(memberId) {
  if (getMongoUri()) {
    const db = await getMongoDb();
    await db.collection("resumes").deleteOne({ _id: String(memberId) });
    return "mongodb";
  }
  if (getKvConfig()) {
    await kvDel(`aetherovate:resume:${memberId}`);
    return "cloud_kv";
  }
  return "ephemeral_tmp";
}

async function upsertDoc(name, item) {
  const id = String(item.id || `${name}-${Date.now()}-${Math.floor(Math.random() * 10000)}`);
  const doc = { ...item, id };
  if (getMongoUri()) {
    const db = await getMongoDb();
    await db.collection(name).replaceOne({ _id: id }, { ...doc, _id: id }, { upsert: true });
    return { doc, storage: "mongodb" };
  }
  const { data: list } = await getCollection(name, []);
  const next = [doc, ...(Array.isArray(list) ? list.filter((x) => x.id !== id) : [])].slice(0, 1000);
  const storage = await setCollection(name, next);
  return { doc, storage };
}

async function deleteDoc(name, id) {
  const cleanId = String(id || "");
  if (!cleanId) return getStorageMode();
  if (getMongoUri()) {
    const db = await getMongoDb();
    await db.collection(name).deleteOne({ _id: cleanId });
    return "mongodb";
  }
  const { data: list } = await getCollection(name, []);
  const next = (Array.isArray(list) ? list : []).filter((x) => x.id !== cleanId);
  return setCollection(name, next);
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
    permissions: ["dashboard", "leads", "clients", "finance", "projects", "planning", "members", "careers", "admins", "audit", "settings"],
    canDelete: true,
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
  try { return JSON.parse(req.body); } catch { return {}; }
}

module.exports = {
  SALT,
  COLLECTIONS,
  sha256,
  createSignedToken,
  verifySignedToken,
  safeEqualHex,
  getMongoUri,
  findMongoEnv,
  getMongoDb,
  getKvConfig,
  getStorageMode,
  getCollection,
  setCollection,
  upsertDoc,
  deleteDoc,
  appendAuditDoc,
  saveResumeDoc,
  getResumeDoc,
  deleteResumeDoc,
  getStoredLeads,
  saveStoredLeads,
  getOwnerMeta,
  ensureLockedOwner,
  stripSensitiveAdmin,
  getAuthSession,
  sendJson,
  parseBody
};
