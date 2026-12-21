const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const SECRET = process.env.OTP_SECRET || process.env.ADMIN_SESSION_SECRET || "aetherovate-hmac-key-rotate-in-vercel-env-2047";
const TMP_LEADS_FILE = path.join("/tmp", "aetherovate_leads_store.json");

function sha256(str) {
  return crypto.createHash("sha256").update(String(str)).digest("hex");
}

function hmacSign(payloadStr) {
  return crypto.createHmac("sha256", SECRET).update(payloadStr).digest("base64url");
}

function createSignedToken(payloadObj) {
  const encoded = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = hmacSign(encoded);
  return `${encoded}.${sig}`;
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
  } catch (err) {
    return null;
  }
}

function safeEqualHex(hexA, hexB) {
  try {
    const a = Buffer.from(String(hexA), "hex");
    const b = Buffer.from(String(hexB), "hex");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch (err) {
    return false;
  }
}

function getKvConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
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
  } catch (err) {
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

function readTmpLeads() {
  try {
    if (!fs.existsSync(TMP_LEADS_FILE)) return [];
    const raw = fs.readFileSync(TMP_LEADS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function writeTmpLeads(leads) {
  try {
    fs.writeFileSync(TMP_LEADS_FILE, JSON.stringify(leads), "utf8");
    return true;
  } catch (err) {
    return false;
  }
}

async function getStoredLeads() {
  const kv = getKvConfig();
  if (kv) {
    const leads = await kvGet("aetherovate:leads");
    return { leads: Array.isArray(leads) ? leads : [], storage: "cloud_kv" };
  }
  return { leads: readTmpLeads(), storage: "ephemeral_tmp" };
}

async function saveStoredLeads(leads) {
  const kv = getKvConfig();
  if (kv) {
    await kvSet("aetherovate:leads", leads);
    return "cloud_kv";
  }
  writeTmpLeads(leads);
  return "ephemeral_tmp";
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
  } catch (err) {
    return {};
  }
}

module.exports = {
  sha256,
  createSignedToken,
  verifySignedToken,
  safeEqualHex,
  getKvConfig,
  getStoredLeads,
  saveStoredLeads,
  sendJson,
  parseBody
};
