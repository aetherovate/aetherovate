const {
  SALT,
  COLLECTIONS,
  sha256,
  getStorageMode,
  getCollection,
  setCollection,
  upsertDoc,
  deleteDoc,
  appendAuditDoc,
  saveResumeDoc,
  getResumeDoc,
  deleteResumeDoc,
  ensureLockedOwner,
  stripSensitiveAdmin,
  getAuthSession,
  sendJson,
  parseBody
} = require("./_lib");

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,PUT,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    return res.status(204).end();
  }

  const session = getAuthSession(req);
  if (!session) {
    return sendJson(res, 401, { ok: false, message: "Unauthorized admin session." });
  }

  try {
  // GET: Fetch full synchronized workspace state across all devices
  if (req.method === "GET") {
    const storage = getStorageMode();

    const [leads, clients, finance, projects, planning, members, careers, admins, audit, settings] = await Promise.all([
      getCollection("leads", []),
      getCollection("clients", []),
      getCollection("finance", []),
      getCollection("projects", []),
      getCollection("planning", []),
      getCollection("members", []),
      getCollection("careers", []),
      getCollection("admins", []),
      getCollection("audit", []),
      getCollection("settings", {})
    ]);

    const safeAdmins = ensureLockedOwner(admins.data).map(stripSensitiveAdmin);

    return sendJson(res, 200, {
      ok: true,
      storage,
      syncedAt: new Date().toISOString(),
      data: {
        leads: Array.isArray(leads.data) ? leads.data : [],
        clients: Array.isArray(clients.data) ? clients.data : [],
        finance: Array.isArray(finance.data) ? finance.data : [],
        projects: Array.isArray(projects.data) ? projects.data : [],
        planning: Array.isArray(planning.data) ? planning.data : [],
        members: Array.isArray(members.data) ? members.data : [],
        careers: Array.isArray(careers.data) ? careers.data : [],
        admins: safeAdmins,
        audit: Array.isArray(audit.data) ? audit.data : [],
        settings: settings.data && typeof settings.data === "object" ? settings.data : {}
      }
    });
  }

  // PUT: Save a single collection atomically (prevents multi-admin overwrite conflicts)
  if (req.method === "PUT") {
    const body = parseBody(req);
    const collection = String(body.collection || "");
    if (!COLLECTIONS.includes(collection)) {
      return sendJson(res, 400, { ok: false, message: "Invalid collection." });
    }

    if (collection === "admins") {
      if (!session.isOwner) {
        return sendJson(res, 403, { ok: false, message: "Only the Primary Owner can modify admin accounts." });
      }
      const existing = await getCollection("admins", []);
      const existingMap = new Map(
        (Array.isArray(existing.data) ? existing.data : []).map((a) => [a.id, a])
      );

      const incoming = Array.isArray(body.data) ? body.data : [];
      const sanitized = incoming
        .filter((a) => a && !a.isOwner && a.id !== "OWNER-LOCKED")
        .map((a) => {
          const prev = existingMap.get(a.id) || {};
          return {
            ...a,
            isOwner: false,
            locked: false,
            passwordHash: a.newPassword
              ? sha256(`${SALT}:${a.newPassword}`)
              : (a.passwordHash || prev.passwordHash)
          };
        })
        .map(({ newPassword, ...rest }) => rest)
        .filter((a) => a.emailHash && a.passwordHash);

      const finalAdmins = ensureLockedOwner(sanitized);
      const storage = await setCollection("admins", finalAdmins);
      return sendJson(res, 200, {
        ok: true,
        storage,
        syncedAt: new Date().toISOString(),
        admins: finalAdmins.map(stripSensitiveAdmin)
      });
    }

    const storage = await setCollection(collection, body.data);
    return sendJson(res, 200, { ok: true, storage, syncedAt: new Date().toISOString() });
  }

  // POST: Atomic actions (audit append, create/delete admin, cloud resume vault)
  if (req.method === "POST") {
    const body = parseBody(req);
    const action = String(body.action || "");

    if (action === "append_audit") {
      const entry = body.entry;
      if (!entry || !entry.details) return sendJson(res, 400, { ok: false, message: "Audit entry required." });
      const storage = await appendAuditDoc(entry);
      return sendJson(res, 200, { ok: true, storage });
    }

    if (action === "upsert_item") {
      const col = String(body.collection || "");
      if (!["leads", "clients", "finance", "projects", "planning", "members", "careers"].includes(col)) {
        return sendJson(res, 400, { ok: false, message: "Invalid collection." });
      }
      if (!body.item || !body.item.id) {
        return sendJson(res, 400, { ok: false, message: "Item with id required." });
      }
      const { doc, storage } = await upsertDoc(col, body.item);
      return sendJson(res, 200, { ok: true, item: doc, storage, syncedAt: new Date().toISOString() });
    }

    if (action === "delete_item") {
      const col = String(body.collection || "");
      const id = String(body.id || "");
      if (!["leads", "clients", "finance", "projects", "planning", "members", "careers"].includes(col) || !id) {
        return sendJson(res, 400, { ok: false, message: "Valid collection and id required." });
      }
      if (!session.isOwner && !session.canDelete) {
        return sendJson(res, 403, { ok: false, message: "Delete permission is disabled for your admin account." });
      }
      const storage = await deleteDoc(col, id);
      return sendJson(res, 200, { ok: true, storage, syncedAt: new Date().toISOString() });
    }

    if (action === "create_admin") {
      if (!session.isOwner && !(session.permissions || []).includes("admins")) {
        return sendJson(res, 403, { ok: false, message: "Permission denied." });
      }
      const { id, name, email, password, role, permissions, canDelete, createdAt } = body.admin || {};
      const cleanEmail = String(email || "").trim().toLowerCase();
      if (!name || !cleanEmail || !password || String(password).length < 6) {
        return sendJson(res, 400, { ok: false, message: "Valid name, email, and password (6+ chars) required." });
      }
      const emailHash = sha256(`${SALT}:${cleanEmail}`);
      const passwordHash = sha256(`${SALT}:${password}`);
      const { data: list } = await getCollection("admins", []);
      const current = ensureLockedOwner(list);
      if (current.some((a) => a.emailHash === emailHash)) {
        return sendJson(res, 409, { ok: false, message: "An admin with this email already exists." });
      }
      const newAdmin = {
        id: id || `ADM-${Date.now()}`,
        name: String(name).trim(),
        emailHash,
        emailLabel: cleanEmail.replace(/(^..).*(@.*)/, "$1***$2"),
        passwordHash,
        role: String(role || "Admin").trim(),
        permissions: Array.isArray(permissions) && permissions.length ? permissions : ["dashboard"],
        canDelete: Boolean(canDelete),
        isOwner: false,
        locked: false,
        createdAt: createdAt || new Date().toISOString()
      };
      const finalAdmins = [...current, newAdmin];
      const storage = await setCollection("admins", finalAdmins);
      return sendJson(res, 200, { ok: true, storage, admins: finalAdmins.map(stripSensitiveAdmin) });
    }

    if (action === "update_admin") {
      if (!session.isOwner && !(session.permissions || []).includes("admins")) {
        return sendJson(res, 403, { ok: false, message: "Permission denied." });
      }
      const { id, name, email, password, role, permissions, canDelete } = body.admin || {};
      if (!id || id === "OWNER-LOCKED") {
        return sendJson(res, 403, { ok: false, message: "Primary Owner account is permanently locked." });
      }
      const { data: list } = await getCollection("admins", []);
      const current = ensureLockedOwner(list);
      const idx = current.findIndex((a) => a.id === id);
      if (idx === -1) return sendJson(res, 404, { ok: false, message: "Admin account not found." });

      const existing = current[idx];
      let nextEmailHash = existing.emailHash;
      let nextEmailLabel = existing.emailLabel;
      if (email && String(email).trim()) {
        const cleanEmail = String(email).trim().toLowerCase();
        nextEmailHash = sha256(`${SALT}:${cleanEmail}`);
        if (current.some((a) => a.id !== id && a.emailHash === nextEmailHash)) {
          return sendJson(res, 409, { ok: false, message: "Another admin already uses this email." });
        }
        nextEmailLabel = cleanEmail.replace(/(^..).*(@.*)/, "$1***$2");
      }

      const nextPasswordHash = (password && String(password).length >= 6)
        ? sha256(`${SALT}:${password}`)
        : existing.passwordHash;

      const updated = {
        ...existing,
        name: name ? String(name).trim() : existing.name,
        emailHash: nextEmailHash,
        emailLabel: nextEmailLabel,
        passwordHash: nextPasswordHash,
        role: role ? String(role).trim() : existing.role,
        permissions: Array.isArray(permissions) && permissions.length ? permissions : existing.permissions,
        canDelete: typeof canDelete === "boolean" ? canDelete : Boolean(existing.canDelete),
        isOwner: false,
        locked: false,
        updatedAt: new Date().toISOString()
      };
      current[idx] = updated;
      const finalAdmins = ensureLockedOwner(current);
      const storage = await setCollection("admins", finalAdmins);
      return sendJson(res, 200, { ok: true, storage, admins: finalAdmins.map(stripSensitiveAdmin) });
    }

    if (action === "delete_admin") {
      if (!session.isOwner && !session.canDelete) {
        return sendJson(res, 403, { ok: false, message: "Delete permission is disabled for your admin account." });
      }
      if (!session.isOwner && !(session.permissions || []).includes("admins")) {
        return sendJson(res, 403, { ok: false, message: "Permission denied." });
      }
      const id = String(body.id || "");
      if (!id || id === "OWNER-LOCKED") {
        return sendJson(res, 403, { ok: false, message: "Primary Owner account is permanently locked." });
      }
      const storage = await deleteDoc("admins", id);
      const { data: remaining } = await getCollection("admins", []);
      const finalAdmins = ensureLockedOwner(remaining);
      return sendJson(res, 200, { ok: true, storage, admins: finalAdmins.map(stripSensitiveAdmin) });
    }

    if (action === "upload_resume") {
      const { memberId, record } = body;
      if (!memberId || !record || !record.dataUrl) {
        return sendJson(res, 400, { ok: false, message: "Resume data missing." });
      }
      const storage = await saveResumeDoc(memberId, record);
      return sendJson(res, 200, { ok: true, storage });
    }

    if (action === "get_resume") {
      const memberId = String(body.memberId || "");
      if (!memberId) return sendJson(res, 400, { ok: false, message: "memberId required." });
      const record = await getResumeDoc(memberId);
      return sendJson(res, 200, { ok: Boolean(record), record: record || null });
    }

    if (action === "delete_resume") {
      const memberId = String(body.memberId || "");
      if (memberId) await deleteResumeDoc(memberId);
      return sendJson(res, 200, { ok: true });
    }

    if (action === "bulk_migrate") {
      const payload = body.data || {};
      const results = [];
      for (const col of ["leads", "clients", "finance", "projects", "planning", "members", "careers", "audit", "settings"]) {
        if (payload[col] != null) {
          results.push(setCollection(col, payload[col]));
        }
      }
      await Promise.all(results);
      const storage = getStorageMode();
      return sendJson(res, 200, { ok: true, storage, syncedAt: new Date().toISOString() });
    }

    return sendJson(res, 400, { ok: false, message: "Unknown action." });
  }

  return sendJson(res, 405, { ok: false, message: "Method not allowed" });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      message: `Database error: ${String(err && err.message ? err.message : "Connection failed")}`
    });
  }
};
