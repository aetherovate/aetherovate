const {
  SALT,
  sha256,
  safeEqualHex,
  createSignedToken,
  getCollection,
  getOwnerMeta,
  sendJson,
  parseBody
} = require("./_lib");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { ok: false, message: "Method not allowed" });
  }

  const body = parseBody(req);
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");

  if (!email || !password) {
    return sendJson(res, 400, { ok: false, message: "Email and password are required." });
  }

  const emailHash = sha256(`${SALT}:${email}`);
  const passHash = sha256(`${SALT}:${password}`);

  // 1. Permanent Locked Owner verification
  const owner = getOwnerMeta();
  if (safeEqualHex(emailHash, owner.emailHash) && safeEqualHex(passHash, owner.passwordHash)) {
    const admin = {
      id: owner.id,
      name: owner.name,
      email,
      role: owner.role,
      permissions: owner.permissions,
      canDelete: true,
      isOwner: true,
      locked: true
    };
    const sessionToken = createSignedToken({
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: admin.role,
      isOwner: true,
      canDelete: true,
      permissions: admin.permissions,
      authenticated: true,
      iat: Date.now(),
      exp: Date.now() + 24 * 60 * 60 * 1000 // 24 hours
    });
    return sendJson(res, 200, { ok: true, admin, sessionToken });
  }

  // 2. Sub-admins synced in Cloud Store (works across ANY mobile/laptop device!)
  let admins = [];
  let storage = "ephemeral_tmp";
  try {
    const resCol = await getCollection("admins", []);
    admins = resCol.data;
    storage = resCol.storage;
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      message: `Database connection error: ${String(err && err.message ? err.message : "Could not reach MongoDB Atlas")}`
    });
  }
  const list = Array.isArray(admins) ? admins : [];
  const found = list.find(
    (a) => a && !a.isOwner && a.emailHash && a.passwordHash &&
      safeEqualHex(emailHash, a.emailHash) &&
      safeEqualHex(passHash, a.passwordHash)
  );

  if (!found) {
    return sendJson(res, 401, { ok: false, message: "Invalid email address or password." });
  }

  const admin = {
    id: found.id,
    name: found.name,
    email,
    role: found.role || "Admin",
    permissions: Array.isArray(found.permissions) ? found.permissions : ["dashboard", "leads"],
    canDelete: Boolean(found.canDelete),
    isOwner: false,
    locked: false
  };

  const sessionToken = createSignedToken({
    id: admin.id,
    name: admin.name,
    email: admin.email,
    role: admin.role,
    isOwner: false,
    canDelete: Boolean(found.canDelete),
    permissions: admin.permissions,
    authenticated: true,
    iat: Date.now(),
    exp: Date.now() + 24 * 60 * 60 * 1000
  });

  return sendJson(res, 200, { ok: true, admin, sessionToken, storage });
};
