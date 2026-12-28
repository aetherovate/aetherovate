const {
  getCollection,
  upsertDoc,
  deleteDoc,
  saveResumeDoc,
  deleteResumeDoc,
  appendAuditDoc,
  getAuthSession,
  sendJson,
  parseBody
} = require("./_lib");

const ALLOWED_EXT = [".pdf", ".doc", ".docx"];
const MAX_RESUME_BYTES = 1.6 * 1024 * 1024; // ~1.6 MB raw file limit (safe for serverless JSON + MongoDB doc)

function isValidResumeName(name) {
  const lower = String(name || "").toLowerCase().trim();
  return ALLOWED_EXT.some((ext) => lower.endsWith(ext));
}

function estimateBase64Bytes(dataUrl) {
  const str = String(dataUrl || "");
  const commaIdx = str.indexOf(",");
  const b64 = commaIdx >= 0 ? str.slice(commaIdx + 1) : str;
  return Math.ceil((b64.length * 3) / 4);
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    return res.status(204).end();
  }

  try {
    // Public job application submission from /careers
    if (req.method === "POST") {
      const body = parseBody(req);
      const name = String(body.name || "").trim();
      const email = String(body.email || "").trim().toLowerCase();
      const phone = String(body.phone || "").trim();
      const role = String(body.role || "").trim();
      const experience = String(body.experience || "Fresher / Student").trim();
      const city = String(body.city || "").trim();
      const portfolio = String(body.portfolio || "").trim();
      const expectedComp = String(body.expectedComp || "").trim();
      const skills = String(body.skills || "").trim();
      const message = String(body.message || "").trim();

      if (!name || !email || !phone || !role) {
        return sendJson(res, 400, { ok: false, message: "Name, email, phone, and role are required." });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 400, { ok: false, message: "Please provide a valid email address." });
      }

      const id = `CR-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const nowIso = new Date().toISOString();
      let resumeMeta = null;

      if (body.resume && body.resume.dataUrl) {
        const fileName = String(body.resume.name || "resume.pdf").trim().slice(0, 140);
        const dataUrl = String(body.resume.dataUrl || "");
        if (!isValidResumeName(fileName)) {
          return sendJson(res, 400, { ok: false, message: "Resume must be a PDF, DOC, or DOCX file." });
        }
        const approxBytes = Number(body.resume.size) || estimateBase64Bytes(dataUrl);
        if (approxBytes > MAX_RESUME_BYTES || estimateBase64Bytes(dataUrl) > MAX_RESUME_BYTES + 80000) {
          return sendJson(res, 413, { ok: false, message: "Resume file is too large. Please upload a file under 1.5 MB." });
        }

        const resumeKey = `career:${id}`;
        await saveResumeDoc(resumeKey, {
          memberId: resumeKey,
          name: fileName,
          type: String(body.resume.type || "application/pdf"),
          size: approxBytes,
          uploadedAt: nowIso,
          dataUrl
        });

        resumeMeta = {
          name: fileName,
          size: approxBytes,
          type: String(body.resume.type || "application/pdf"),
          uploadedAt: nowIso,
          resumeKey
        };
      }

      const application = {
        id,
        name,
        email,
        phone,
        role,
        experience,
        city: city || "Not specified",
        portfolio,
        expectedComp,
        skills,
        message,
        status: "New",
        notes: "",
        source: "Website - Careers Page",
        resumeMeta,
        createdAt: nowIso,
        updatedAt: nowIso
      };

      const { doc, storage } = await upsertDoc("careers", application);

      // Log into audit trail so admins see new applications with timestamp
      try {
        await appendAuditDoc({
          id: `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          timestamp: nowIso,
          adminName: "Careers Portal",
          adminEmail: email,
          adminRole: "Public Form",
          module: "CAREERS",
          action: "APPLY",
          details: `New application: "${name}" for ${role}${resumeMeta ? ` (Resume: ${resumeMeta.name})` : ""}`
        });
      } catch {}

      return sendJson(res, 200, { ok: true, id: doc.id, storage });
    }

    // Protected admin endpoints
    const session = getAuthSession(req);
    if (!session) {
      return sendJson(res, 401, { ok: false, message: "Unauthorized admin session." });
    }

    if (req.method === "GET") {
      const { data, storage } = await getCollection("careers", []);
      return sendJson(res, 200, { ok: true, careers: Array.isArray(data) ? data : [], storage });
    }

    if (req.method === "PATCH") {
      const body = parseBody(req);
      const id = String(body.id || "");
      if (!id) return sendJson(res, 400, { ok: false, message: "Application id required." });
      const { data } = await getCollection("careers", []);
      const list = Array.isArray(data) ? data : [];
      const existing = list.find((c) => c.id === id);
      if (!existing) return sendJson(res, 404, { ok: false, message: "Application not found." });
      const updated = { ...existing, ...(body.updates || {}), id: existing.id, updatedAt: new Date().toISOString() };
      const { storage } = await upsertDoc("careers", updated);
      return sendJson(res, 200, { ok: true, application: updated, storage });
    }

    if (req.method === "DELETE") {
      if (!session.isOwner && !session.canDelete) {
        return sendJson(res, 403, { ok: false, message: "Delete permission is disabled for your admin role." });
      }
      const id = String((req.query && req.query.id) || parseBody(req).id || "");
      if (!id) return sendJson(res, 400, { ok: false, message: "Application id required." });
      const storage = await deleteDoc("careers", id);
      await deleteResumeDoc(`career:${id}`).catch(() => {});
      return sendJson(res, 200, { ok: true, storage });
    }

    return sendJson(res, 405, { ok: false, message: "Method not allowed" });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      message: `Careers DB error: ${String(err && err.message ? err.message : "Database failed")}`
    });
  }
};
