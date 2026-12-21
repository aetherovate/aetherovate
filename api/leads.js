const { getStoredLeads, saveStoredLeads, verifySignedToken, sendJson, parseBody } = require("./_lib");

function isAuthorized(req) {
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Bearer ")) return false;
  const token = auth.slice(7).trim();
  const payload = verifySignedToken(token);
  return Boolean(payload && payload.authenticated);
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    return res.status(204).end();
  }

  // Public lead creation from main website contact forms
  if (req.method === "POST") {
    const body = parseBody(req);
    const name = String(body.name || "").trim();
    const company = String(body.company || "").trim();
    const phone = String(body.phone || "").trim();
    if (!name || !phone) {
      return sendJson(res, 400, { ok: false, message: "Name and phone are required." });
    }

    const { leads } = await getStoredLeads();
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

    const next = [newLead, ...leads.filter((l) => l.id !== newLead.id)].slice(0, 500);
    const storage = await saveStoredLeads(next);
    return sendJson(res, 200, { ok: true, lead: newLead, storage });
  }

  // Protected admin reads/updates/deletes
  if (!isAuthorized(req)) {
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
    const next = leads.map((l) =>
      l.id === id ? { ...l, ...body.updates, id: l.id, updatedAt: new Date().toISOString() } : l
    );
    const storage = await saveStoredLeads(next);
    return sendJson(res, 200, { ok: true, storage });
  }

  if (req.method === "DELETE") {
    const id = String((req.query && req.query.id) || parseBody(req).id || "");
    if (!id) return sendJson(res, 400, { ok: false, message: "Lead id required." });
    const { leads } = await getStoredLeads();
    const next = leads.filter((l) => l.id !== id);
    const storage = await saveStoredLeads(next);
    return sendJson(res, 200, { ok: true, storage });
  }

  return sendJson(res, 405, { ok: false, message: "Method not allowed" });
};
