const { getStoredLeads, upsertDoc, deleteDoc, getAuthSession, sendJson, parseBody } = require("./_lib");

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    return res.status(204).end();
  }

  try {
    // Public lead creation from ANY device on main website contact forms
    if (req.method === "POST") {
      const body = parseBody(req);
      const name = String(body.name || "").trim();
      const company = String(body.company || "").trim();
      const phone = String(body.phone || "").trim();
      if (!name || !phone) {
        return sendJson(res, 400, { ok: false, message: "Name and phone are required." });
      }

      const nowIso = new Date().toISOString();
      const newLead = {
        id: body.id || `LD-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name,
        company: company || "Not specified",
        phone,
        email: String(body.email || "").trim(),
        service: String(body.service || "Custom Software").trim(),
        message: String(body.message || "").trim(),
        source: String(body.source || "Website").trim(),
        status: "New",
        notes: "",
        createdAt: body.createdAt || nowIso,
        updatedAt: nowIso
      };

      const { doc, storage } = await upsertDoc("leads", newLead);
      return sendJson(res, 200, { ok: true, lead: doc, storage });
    }

    // Protected admin endpoints
    const session = getAuthSession(req);
    if (!session) {
      return sendJson(res, 401, { ok: false, message: "Unauthorized admin session." });
    }

    if (req.method === "GET") {
      const { leads, storage } = await getStoredLeads();
      return sendJson(res, 200, { ok: true, leads, storage });
    }

    if (req.method === "PATCH") {
      const body = parseBody(req);
      const id = String(body.id || "");
      if (!id) return sendJson(res, 400, { ok: false, message: "Lead id required." });
      const { leads } = await getStoredLeads();
      const existing = leads.find((l) => l.id === id);
      if (!existing) return sendJson(res, 404, { ok: false, message: "Lead not found." });
      const updated = { ...existing, ...body.updates, id: existing.id, updatedAt: new Date().toISOString() };
      const { storage } = await upsertDoc("leads", updated);
      return sendJson(res, 200, { ok: true, lead: updated, storage });
    }

    if (req.method === "DELETE") {
      if (!session.isOwner && !session.canDelete) {
        return sendJson(res, 403, { ok: false, message: "Delete permission is disabled for your admin role." });
      }
      const id = String((req.query && req.query.id) || parseBody(req).id || "");
      if (!id) return sendJson(res, 400, { ok: false, message: "Lead id required." });
      const storage = await deleteDoc("leads", id);
      return sendJson(res, 200, { ok: true, storage });
    }

    return sendJson(res, 405, { ok: false, message: "Method not allowed" });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      message: `Leads DB error: ${String(err && err.message ? err.message : "Database failed")}`
    });
  }
};
