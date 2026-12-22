const crypto = require("crypto");
const { sha256, createSignedToken, sendJson, parseBody } = require("./_lib");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { ok: false, message: "Method not allowed" });
  }

  const body = parseBody(req);
  const email = String(body.email || "").trim().toLowerCase();
  const name = String(body.name || "Admin").trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return sendJson(res, 400, { ok: false, message: "Valid email address is required." });
  }

  const otp = String(crypto.randomInt(100000, 999999));
  const exp = Date.now() + 10 * 60 * 1000; // 10 minutes
  const otpHash = sha256(`${email}:${otp}:${exp}`);
  const token = createSignedToken({ email, otpHash, exp });

  const subject = `Aetherovate Admin Verification Code: ${otp}`;
  const textBody = [
    `Hello ${name},`,
    "",
    `Your one-time verification code to access the Aetherovate Console is:`,
    "",
    `    ${otp}`,
    "",
    "This code expires in 10 minutes. Do not share it with anyone.",
    "If you did not request this login, please secure your account immediately.",
    "",
    "— Aetherovate Security Desk"
  ].join("\n");

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;background:#f8fafc;">
      <div style="background:#0b1224;color:#ffffff;padding:18px 20px;border-radius:12px;text-align:center;">
        <div style="font-size:18px;font-weight:800;letter-spacing:2px;color:#38bdf8;">AETHEROVATE</div>
        <div style="font-size:11px;color:#cbd5e1;margin-top:4px;letter-spacing:1px;">ADMIN SECURITY VERIFICATION</div>
      </div>
      <div style="padding:20px 8px;color:#0f172a;">
        <p style="font-size:14px;margin:0 0 12px;">Hello <strong>${name}</strong>,</p>
        <p style="font-size:13px;color:#475569;margin:0 0 18px;">Use the one-time verification code below to complete your sign-in:</p>
        <div style="background:#ffffff;border:2px solid #2563eb;border-radius:12px;padding:16px;text-align:center;font-size:32px;font-weight:800;letter-spacing:10px;color:#1e3a8a;margin-bottom:18px;">
          ${otp}
        </div>
        <p style="font-size:12px;color:#64748b;margin:0;">This code expires in <strong>10 minutes</strong>. Do not share this code with anyone.</p>
      </div>
    </div>
  `;

  // Provider 1: Resend API (recommended for instant guaranteed inbox delivery on Vercel)
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      const fromAddr = process.env.OTP_FROM_EMAIL || "Aetherovate Security <onboarding@resend.dev>";
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [email],
          subject,
          text: textBody,
          html: htmlBody
        })
      });
      if (r.ok) {
        return sendJson(res, 200, { ok: true, token, expiresAt: exp, provider: "resend" });
      }
      const errData = await r.json().catch(() => ({}));
      return sendJson(res, 502, {
        ok: false,
        reason: "resend_error",
        message: errData.message || "Email provider rejected the OTP delivery."
      });
    } catch (err) {
      return sendJson(res, 502, { ok: false, reason: "network_error", message: "Could not reach email service." });
    }
  }

  // Provider 2: Attempt FormSubmit from server first; if datacenter IP is blocked, signal browser FormSubmit delivery
  try {
    const origin = req.headers.origin || `https://${req.headers.host || "aetherovate.vercel.app"}`;
    const r = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(email)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Origin: origin,
        Referer: `${origin}/xd545398600c75f79fbc1`,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
      },
      body: JSON.stringify({
        name: "Aetherovate Security",
        verification_code: otp,
        expires_in: "10 minutes",
        message: textBody,
        _subject: subject,
        _template: "table",
        _captcha: "false"
      })
    });

    const data = await r.json().catch(() => ({}));
    const rawMsg = String(data.message || "");
    if (r.ok && (data.success === true || data.success === "true")) {
      return sendJson(res, 200, { ok: true, token, expiresAt: exp, provider: "formsubmit" });
    }
    if (rawMsg.toLowerCase().includes("activat") || rawMsg.toLowerCase().includes("confirm")) {
      return sendJson(res, 200, {
        ok: false,
        reason: "needs_activation",
        message: "A one-time activation email was sent to your email address. Check Inbox and Spam, click Activate Form once, then click Send Code again."
      });
    }
    // Server IP blocked / non-JSON response -> let real browser dispatch via FormSubmit AJAX directly
    return sendJson(res, 200, {
      ok: false,
      reason: "use_browser_formsubmit",
      message: "Switching to direct browser email delivery."
    });
  } catch (err) {
    return sendJson(res, 200, {
      ok: false,
      reason: "use_browser_formsubmit",
      message: "Switching to direct browser email delivery."
    });
  }
};
