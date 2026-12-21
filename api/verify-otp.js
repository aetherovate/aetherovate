const { sha256, verifySignedToken, createSignedToken, safeEqualHex, sendJson, parseBody } = require("./_lib");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { ok: false, message: "Method not allowed" });
  }

  const body = parseBody(req);
  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").replace(/\D/g, "");
  const token = String(body.token || "");

  if (!email || code.length !== 6 || !token) {
    return sendJson(res, 400, { ok: false, message: "Enter a valid 6-digit verification code." });
  }

  const payload = verifySignedToken(token);
  if (!payload) {
    return sendJson(res, 401, { ok: false, message: "Verification code expired or invalid. Request a new code." });
  }

  if (payload.email !== email) {
    return sendJson(res, 401, { ok: false, message: "Email mismatch. Request a new verification code." });
  }

  const candidateHash = sha256(`${email}:${code}:${payload.exp}`);
  if (!safeEqualHex(candidateHash, payload.otpHash)) {
    return sendJson(res, 401, { ok: false, message: "Incorrect verification code. Please check your email and try again." });
  }

  const sessionToken = createSignedToken({
    email,
    authenticated: true,
    iat: Date.now(),
    exp: Date.now() + 12 * 60 * 60 * 1000 // 12 hours
  });

  return sendJson(res, 200, { ok: true, sessionToken });
};
