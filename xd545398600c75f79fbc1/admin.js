// Aetherovate Executive Admin Console
// Instant Auth + Live Multi-Device Cloud Sync + PDF Exports

(() => {
  "use strict";

  const SALT = "aeth-vault-2047";
  const OWNER_EMAIL_HASH = "e0afef14f456eb0bc5dc38b373f3d043318e5ea4fc57bd516d35c5a8aa58a487";
  const OWNER_PASS_HASH = "a92b7b999a1a44b0309d4fb2c146330b2b34fb47fcd9a04aa2fadf4994ff3731";

  const KEYS = {
    leads: "aetherovate_leads_v1",
    clients: "aetherovate_clients_v1",
    finance: "aetherovate_finance_v1",
    projects: "aetherovate_projects_v1",
    planning: "aetherovate_planning_v1",
    members: "aetherovate_members_v1",
    careers: "aetherovate_careers_v1",
    admins: "aetherovate_admins_v1",
    audit: "aetherovate_audit_v1",
    settings: "aetherovate_settings_v1",
    session: "aetherovate_admin_session_v1"
  };

  const PERMISSION_LIST = [
    { id: "dashboard", label: "Dashboard" },
    { id: "leads", label: "Leads" },
    { id: "clients", label: "Clients" },
    { id: "finance", label: "Finance" },
    { id: "projects", label: "Projects" },
    { id: "planning", label: "Planning" },
    { id: "members", label: "Members" },
    { id: "careers", label: "Careers" },
    { id: "admins", label: "Admins" },
    { id: "audit", label: "Audit Log" },
    { id: "settings", label: "Settings" }
  ];

  const DEFAULT_SETTINGS = {
    company: "Aetherovate Software Solutions",
    email: "contact@aetherovate.in",
    phone: "+91 76079 19233 / +91 78190 09189",
    address: "Lucknow, Uttar Pradesh, India",
    website: "https://aetherovate.in"
  };

  const state = {
    activeSection: "dashboard",
    session: null,
    pendingAuth: null,
    leads: [],
    clients: [],
    finance: [],
    projects: [],
    planning: [],
    members: [],
    careers: [],
    admins: [],
    audit: [],
    settings: { ...DEFAULT_SETTINGS },
    leadsStorage: "local",
    syncVersion: 0,
    inFlightWrites: 0,
    lastWriteAt: 0,
    charts: { revenue: null, projects: null },
    logoDataUrl: null
  };

  // =========================================================
  // UTILITIES
  // =========================================================
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = (prefix) => `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const money = (n) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;
  const nowIso = () => new Date().toISOString();

  function formatIST(iso) {
    if (!iso) return "--";
    try {
      return new Intl.DateTimeFormat("en-IN", {
        day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", hour12: true,
        timeZone: "Asia/Kolkata"
      }).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleString("en-IN");
    }
  }

  const PLAN_COLORS = [
    { name: "Royal Blue", hex: "#2563eb" },
    { name: "Emerald", hex: "#059669" },
    { name: "Violet", hex: "#7c3aed" },
    { name: "Amber", hex: "#d97706" },
    { name: "Rose", hex: "#e11d48" },
    { name: "Cyan", hex: "#0891b2" },
    { name: "Indigo", hex: "#4f46e5" },
    { name: "Teal", hex: "#0d9488" }
  ];

  function nextPlanColor() {
    const used = new Set(state.planning.map((p) => String(p.color || "").toLowerCase()));
    const unused = PLAN_COLORS.find((c) => !used.has(c.hex.toLowerCase()));
    return unused ? unused.hex : PLAN_COLORS[state.planning.length % PLAN_COLORS.length].hex;
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || "#2563eb").replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
    const n = parseInt(full, 16);
    if (!Number.isFinite(n)) return `rgba(37,99,235,${alpha})`;
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }

  function formatISTDay(iso) {
    if (!iso) return "--";
    try {
      return new Intl.DateTimeFormat("en-IN", {
        weekday: "short", day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", hour12: true,
        timeZone: "Asia/Kolkata"
      }).format(new Date(iso)) + " IST";
    } catch {
      return formatIST(iso);
    }
  }

  function toLocalDateTimeInput(iso) {
    if (!iso) return "";
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return "";
      const pad = (x) => String(x).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch {
      return "";
    }
  }

  function dateOnly(iso) {
    if (!iso) return new Date().toISOString().slice(0, 10);
    return String(iso).slice(0, 10);
  }

  async function sha256(str) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }

  const KEY_TO_COLLECTION = {
    [KEYS.leads]: "leads",
    [KEYS.clients]: "clients",
    [KEYS.finance]: "finance",
    [KEYS.projects]: "projects",
    [KEYS.planning]: "planning",
    [KEYS.members]: "members",
    [KEYS.careers]: "careers",
    [KEYS.settings]: "settings"
  };

  function writeJson(key, value, skipCloud = false) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      toast("Storage limit reached. Consider exporting a JSON backup.", "warn");
    }
    const collection = KEY_TO_COLLECTION[key];
    if (!skipCloud && collection && state.session && state.session.sessionToken && window.location.protocol !== "file:") {
      pushCollectionToCloud(collection, value);
    }
  }

  async function pushCollectionToCloud(collection, data) {
    state.syncVersion += 1;
    state.inFlightWrites += 1;
    state.lastWriteAt = Date.now();
    try {
      const res = await fetch("/api/store", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${state.session.sessionToken}`
        },
        body: JSON.stringify({ collection, data })
      });
      const json = await res.json().catch(() => ({}));
      if (json && json.ok) {
        state.leadsStorage = json.storage || state.leadsStorage;
        updateCloudSyncPill();
        return true;
      }
      if (json && json.message) toast(json.message, "err");
      return false;
    } catch {
      return false;
    } finally {
      state.inFlightWrites = Math.max(0, state.inFlightWrites - 1);
      state.lastWriteAt = Date.now();
    }
  }

  async function upsertCloudItem(collection, item) {
    state.syncVersion += 1;
    state.inFlightWrites += 1;
    state.lastWriteAt = Date.now();
    try {
      if (!state.session || window.location.protocol === "file:" || String(state.session.sessionToken || "").startsWith("LOCAL-")) {
        return { ok: true, local: true };
      }
      const res = await fetch("/api/store", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${state.session.sessionToken}`
        },
        body: JSON.stringify({ action: "upsert_item", collection, item })
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        state.leadsStorage = json.storage || state.leadsStorage;
        updateCloudSyncPill();
        return { ok: true };
      }
      return { ok: false, message: json.message || "Failed to save to database." };
    } catch {
      return { ok: false, message: "Network error saving to database." };
    } finally {
      state.inFlightWrites = Math.max(0, state.inFlightWrites - 1);
      state.lastWriteAt = Date.now();
    }
  }

  async function deleteCloudItem(collection, id) {
    if (!canDelete()) {
      toast("Delete permission is disabled for your admin role.", "err");
      return { ok: false, message: "Delete permission denied." };
    }
    state.syncVersion += 1;
    state.inFlightWrites += 1;
    state.lastWriteAt = Date.now();
    try {
      if (!state.session || window.location.protocol === "file:" || String(state.session.sessionToken || "").startsWith("LOCAL-")) {
        return { ok: true, local: true };
      }
      const res = await fetch("/api/store", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${state.session.sessionToken}`
        },
        body: JSON.stringify({ action: "delete_item", collection, id })
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        state.leadsStorage = json.storage || state.leadsStorage;
        updateCloudSyncPill();
        return { ok: true };
      }
      return { ok: false, message: json.message || "Failed to delete from database." };
    } catch {
      return { ok: false, message: "Network error deleting from database." };
    } finally {
      state.inFlightWrites = Math.max(0, state.inFlightWrites - 1);
      state.lastWriteAt = Date.now();
    }
  }

  function isCloudLive() {
    return state.leadsStorage === "mongodb" || state.leadsStorage === "cloud_kv";
  }

  function updateCloudSyncPill() {
    const pill = $("cloud-sync-pill");
    if (!pill) return;
    if (isCloudLive()) {
      const label = state.leadsStorage === "mongodb" ? "MongoDB Live" : "Cloud Live";
      pill.className = "hidden sm:inline-flex badge bg-emerald-50 text-emerald-800 border border-emerald-200";
      pill.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span><span>${label}</span>`;
    } else {
      pill.className = "hidden sm:inline-flex badge bg-amber-50 text-amber-800 border border-amber-200";
      pill.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span><span>Connect Cloud DB</span>`;
    }
  }

  function toast(msg, type = "ok") {
    const root = $("toast-root");
    if (!root) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.style.background = type === "err" ? "#be123c" : type === "warn" ? "#b45309" : "#0f172a";
    el.innerHTML = `<span>${type === "err" ? "✕" : type === "warn" ? "!" : "✓"}</span><span>${esc(msg)}</span>`;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  // =========================================================
  // INDEXEDDB RESUME VAULT (Handles large PDF/DOC/DOCX safely)
  // =========================================================
  function openResumeDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("aetherovate_files_db", 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("resumes")) {
          db.createObjectStore("resumes", { keyPath: "memberId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveResumeFile(memberId, file) {
    if (!file) return null;
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    });
    const record = {
      memberId,
      name: file.name,
      type: file.type || "application/octet-stream",
      size: file.size,
      uploadedAt: nowIso(),
      dataUrl
    };
    const db = await openResumeDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("resumes", "readwrite");
      tx.objectStore("resumes").put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    // Cloud-sync resumes up to 1.5MB so every admin on any device can download them
    if (state.session && state.session.sessionToken && window.location.protocol !== "file:") {
      if (file.size <= 1.5 * 1024 * 1024) {
        try {
          await fetch("/api/store", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${state.session.sessionToken}`
            },
            body: JSON.stringify({ action: "upload_resume", memberId, record })
          });
        } catch {}
      } else {
        toast("Resume saved locally (over 1.5MB cloud limit).", "warn");
      }
    }
    return { name: record.name, size: record.size, type: record.type, uploadedAt: record.uploadedAt };
  }

  async function getResumeFile(memberId) {
    // Try cloud first so mobile devices can download laptop-uploaded resumes
    if (state.session && state.session.sessionToken && window.location.protocol !== "file:") {
      try {
        const res = await fetch("/api/store", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${state.session.sessionToken}`
          },
          body: JSON.stringify({ action: "get_resume", memberId })
        });
        const json = await res.json().catch(() => ({}));
        if (json && json.ok && json.record) return json.record;
      } catch {}
    }
    try {
      const db = await openResumeDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("resumes", "readonly");
        const req = tx.objectStore("resumes").get(memberId);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }

  async function deleteResumeFile(memberId) {
    if (state.session && state.session.sessionToken && window.location.protocol !== "file:") {
      try {
        await fetch("/api/store", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${state.session.sessionToken}`
          },
          body: JSON.stringify({ action: "delete_resume", memberId })
        });
      } catch {}
    }
    try {
      const db = await openResumeDb();
      await new Promise((resolve) => {
        const tx = db.transaction("resumes", "readwrite");
        tx.objectStore("resumes").delete(memberId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {}
  }

  // =========================================================
  // DATA LOADING & AUDIT LOGGER
  // =========================================================
  function loadLocalData() {
    state.leads = readJson(KEYS.leads, []);
    state.clients = readJson(KEYS.clients, []);
    state.finance = readJson(KEYS.finance, []);
    state.projects = readJson(KEYS.projects, []);
    state.planning = readJson(KEYS.planning, []);
    state.members = readJson(KEYS.members, []);
    state.careers = readJson(KEYS.careers, []);
    state.admins = readJson(KEYS.admins, []);
    state.audit = readJson(KEYS.audit, []);
    state.settings = { ...DEFAULT_SETTINGS, ...readJson(KEYS.settings, {}) };

    // Ensure owner record metadata exists (never stores raw password)
    if (!state.admins.some((a) => a.locked && a.isOwner)) {
      state.admins.unshift({
        id: "OWNER-LOCKED",
        name: "Primary Owner",
        emailHash: OWNER_EMAIL_HASH,
        passwordHash: OWNER_PASS_HASH,
        role: "Super Admin (Owner)",
        permissions: PERMISSION_LIST.map((p) => p.id),
        isOwner: true,
        locked: true,
        createdAt: "2026-01-01T00:00:00.000Z"
      });
      writeJson(KEYS.admins, state.admins);
    }
  }

  function logAudit(moduleName, action, details) {
    const actor = state.session || { name: "System", email: "system", role: "System" };
    const entry = {
      id: uid("LOG"),
      timestamp: nowIso(),
      adminName: actor.name,
      adminEmail: actor.email,
      adminRole: actor.role,
      module: moduleName,
      action,
      details
    };
    state.audit.unshift(entry);
    if (state.audit.length > 1000) state.audit = state.audit.slice(0, 1000);
    writeJson(KEYS.audit, state.audit, true);
    if (state.session && state.session.sessionToken && window.location.protocol !== "file:") {
      fetch("/api/store", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${state.session.sessionToken}`
        },
        body: JSON.stringify({ action: "append_audit", entry })
      }).catch(() => {});
    }
  }

  function hasPermission(sectionId) {
    if (!state.session) return false;
    if (state.session.isOwner) return true;
    const perms = state.session.permissions || [];
    return perms.includes(sectionId);
  }

  function canDelete() {
    if (!state.session) return false;
    return Boolean(state.session.isOwner || state.session.canDelete);
  }

  // =========================================================
  // AUTHENTICATION (SHA-256 + MANDATORY 2-STEP EMAIL OTP)
  // =========================================================
  function showAuthMsg(type, msg) {
    $("auth-error-box").classList.add("hidden");
    $("auth-info-box").classList.add("hidden");
    if (!msg) return;
    const box = type === "error" ? $("auth-error-box") : $("auth-info-box");
    box.textContent = msg;
    box.classList.remove("hidden");
  }

  async function matchAdminCredentials(emailRaw, passRaw) {
    const email = emailRaw.trim().toLowerCase();
    const emailHash = await sha256(`${SALT}:${email}`);
    const passHash = await sha256(`${SALT}:${passRaw}`);

    // Locked Owner account check
    if (emailHash === OWNER_EMAIL_HASH && passHash === OWNER_PASS_HASH) {
      const ownerRecord = state.admins.find((a) => a.isOwner) || {};
      return {
        id: "OWNER-LOCKED",
        name: ownerRecord.name || "Primary Owner",
        email,
        role: "Super Admin (Owner)",
        permissions: PERMISSION_LIST.map((p) => p.id),
        isOwner: true,
        locked: true
      };
    }

    // Additional admins added through Admin Console
    const found = state.admins.find((a) => !a.isOwner && a.emailHash === emailHash && a.passwordHash === passHash);
    if (found) {
      return {
        id: found.id,
        name: found.name,
        email,
        role: found.role,
        permissions: Array.isArray(found.permissions) ? found.permissions : ["dashboard", "leads"],
        isOwner: false,
        locked: false
      };
    }

    return null;
  }

  async function performInstantLogin(emailRaw, passRaw) {
    const email = emailRaw.trim().toLowerCase();
    const btn = $("login-step1-btn");
    btn.disabled = true;
    btn.innerHTML = `<span>Signing In...</span>`;
    showAuthMsg("", "");

    try {
      // Primary: Server-side instant login (validates Owner + Cloud Sub-Admins across ALL devices)
      if (window.location.protocol !== "file:") {
        const res = await fetch("/api/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password: passRaw })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok && data.sessionToken && data.admin) {
          const sessionObj = {
            ...data.admin,
            sessionToken: data.sessionToken,
            loggedInAt: nowIso(),
            exp: Date.now() + 24 * 60 * 60 * 1000
          };
          state.session = sessionObj;
          sessionStorage.setItem(KEYS.session, JSON.stringify(sessionObj));
          logAudit("AUTH", "LOGIN", `Signed in (${sessionObj.role})`);
          enterConsole();
          return;
        }
        showAuthMsg("error", data.message || "Invalid email address or password.");
        return;
      }

      // Offline local file:// fallback
      const adminObj = await matchAdminCredentials(email, passRaw);
      if (!adminObj) {
        showAuthMsg("error", "Invalid email address or password.");
        return;
      }
      const sessionObj = {
        ...adminObj,
        sessionToken: `LOCAL-${Date.now()}`,
        loggedInAt: nowIso(),
        exp: Date.now() + 24 * 60 * 60 * 1000
      };
      state.session = sessionObj;
      sessionStorage.setItem(KEYS.session, JSON.stringify(sessionObj));
      logAudit("AUTH", "LOGIN", `Signed in (${sessionObj.role})`);
      enterConsole();
    } catch {
      showAuthMsg("error", "Unable to connect. Please check your internet connection and retry.");
    } finally {
      btn.disabled = false;
      btn.innerHTML = `<i data-lucide="lock-open" class="w-4 h-4"></i><span>Sign In Instantly</span>`;
      if (window.lucide) lucide.createIcons();
    }
  }

  function restoreSession() {
    try {
      const raw = sessionStorage.getItem(KEYS.session);
      if (!raw) return false;
      const s = JSON.parse(raw);
      if (!s || !s.sessionToken || Date.now() > s.exp) {
        sessionStorage.removeItem(KEYS.session);
        return false;
      }
      state.session = s;
      return true;
    } catch {
      return false;
    }
  }

  function enterConsole() {
    $("auth-gate").classList.add("hidden");
    $("admin-shell").classList.remove("hidden");

    const s = state.session;
    const initials = (s.name || "AD").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
    $("active-admin-avatar").textContent = initials;
    $("active-admin-name").textContent = s.name;
    $("active-admin-role").textContent = s.role;

    // Hide unauthorized nav items for restricted sub-admins
    document.querySelectorAll("#sidebar-nav .nav-btn").forEach((btn) => {
      const sec = btn.dataset.section;
      btn.classList.toggle("hidden", !hasPermission(sec));
    });

    switchSection(hasPermission("dashboard") ? "dashboard" : (s.permissions?.[0] || "leads"));
    syncLeadsFromServer(true);
    loadLogoForPdf();
    if (window.lucide) lucide.createIcons();

    // Auto-sync live data every 15s and whenever tab regains focus
    if (!window._aethSyncInterval) {
      window._aethSyncInterval = setInterval(() => {
        if (state.session && !document.hidden) syncLeadsFromServer(true);
      }, 15000);
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden && state.session) syncLeadsFromServer(true);
      });
    }
  }

  // =========================================================
  // FULL MULTI-DEVICE CLOUD SYNC (All Modules & All Admins)
  // =========================================================
  async function syncLeadsFromServer(silent = false) {
    if (!state.session || window.location.protocol === "file:" || String(state.session.sessionToken || "").startsWith("LOCAL-")) {
      state.leadsStorage = "local";
      updateCloudSyncPill();
      updateLeadsBadge();
      renderCurrentSection();
      return;
    }

    // Never poll over fresh in-flight writes/deletes (prevents deleted items restoring back!)
    if (silent && (state.inFlightWrites > 0 || Date.now() - state.lastWriteAt < 4000)) {
      return;
    }
    const reqVersion = state.syncVersion;

    try {
      const res = await fetch("/api/store", {
        headers: { Authorization: `Bearer ${state.session.sessionToken}` }
      });
      if (!res.ok) throw new Error("sync_failed");
      const json = await res.json();
      if (!json || !json.ok || !json.data) throw new Error("bad_payload");

      // Discard stale poll response if a create/edit/delete happened while GET was in-flight
      if (state.inFlightWrites > 0 || reqVersion !== state.syncVersion) {
        return;
      }

      const d = json.data;
      state.leadsStorage = json.storage || "ephemeral_tmp";
      updateCloudSyncPill();

      // Auto-migrate ONLY once on first empty database connection (never after intentional deletes)
      const cloudTotal =
        (d.leads?.length || 0) + (d.clients?.length || 0) + (d.finance?.length || 0) +
        (d.projects?.length || 0) + (d.planning?.length || 0) + (d.members?.length || 0) + (d.careers?.length || 0);
      const localTotal =
        state.leads.length + state.clients.length + state.finance.length +
        state.projects.length + state.planning.length + state.members.length + state.careers.length;
      const alreadyMigrated = localStorage.getItem("aeth_initial_cloud_migrated") === "1";

      if (cloudTotal === 0 && localTotal > 0 && isCloudLive() && !alreadyMigrated) {
        await pushAllLocalToCloud(true);
        localStorage.setItem("aeth_initial_cloud_migrated", "1");
        if (!silent) toast("Synced existing device data to MongoDB Atlas!");
      } else {
        if (cloudTotal > 0) localStorage.setItem("aeth_initial_cloud_migrated", "1");
        // Pull authoritative live cloud state across all collections
        state.leads = Array.isArray(d.leads) ? d.leads : [];
        state.clients = Array.isArray(d.clients) ? d.clients : [];
        state.finance = Array.isArray(d.finance) ? d.finance : [];
        state.projects = Array.isArray(d.projects) ? d.projects : [];
        state.planning = Array.isArray(d.planning) ? d.planning : [];
        state.members = Array.isArray(d.members) ? d.members : [];
        state.careers = Array.isArray(d.careers) ? d.careers : [];
        state.admins = Array.isArray(d.admins) && d.admins.length ? d.admins : state.admins;
        // Refresh active admin permissions/canDelete live if Owner edited their role
        if (state.session && !state.session.isOwner) {
          const me = state.admins.find((a) => a.id === state.session.id);
          if (me) {
            state.session.permissions = me.permissions;
            state.session.canDelete = Boolean(me.canDelete);
            state.session.role = me.role;
            state.session.name = me.name;
            sessionStorage.setItem(KEYS.session, JSON.stringify(state.session));
            $("active-admin-role").textContent = me.role;
            $("active-admin-name").textContent = me.name;
          }
        }
        state.audit = Array.isArray(d.audit) ? d.audit : [];
        state.settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };

        writeJson(KEYS.leads, state.leads, true);
        writeJson(KEYS.clients, state.clients, true);
        writeJson(KEYS.finance, state.finance, true);
        writeJson(KEYS.projects, state.projects, true);
        writeJson(KEYS.planning, state.planning, true);
        writeJson(KEYS.members, state.members, true);
        writeJson(KEYS.careers, state.careers, true);
        writeJson(KEYS.admins, state.admins, true);
        writeJson(KEYS.audit, state.audit, true);
        writeJson(KEYS.settings, state.settings, true);
        if (!silent) toast(isCloudLive() ? "All devices synced live from MongoDB Atlas!" : "Synced from temp cache — add MONGODB_URI in Vercel for permanent sync.");
      }
    } catch {
      state.leadsStorage = "local";
      updateCloudSyncPill();
      if (!silent) toast("Cloud sync unavailable — showing cached data.", "warn");
    }

    updateLeadsBadge();
    renderCurrentSection();
  }

  async function pushAllLocalToCloud(silent = false) {
    if (!state.session || window.location.protocol === "file:") return;
    try {
      const res = await fetch("/api/store", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${state.session.sessionToken}`
        },
        body: JSON.stringify({
          action: "bulk_migrate",
          data: {
            leads: state.leads,
            clients: state.clients,
            finance: state.finance,
            projects: state.projects,
            planning: state.planning,
            members: state.members,
            careers: state.careers,
            audit: state.audit,
            settings: state.settings
          }
        })
      });
      const json = await res.json().catch(() => ({}));
      if (json && json.ok) {
        state.leadsStorage = json.storage || state.leadsStorage;
        updateCloudSyncPill();
        if (!silent) toast("All data pushed to Cloud! Now open on any mobile.");
        renderSettings();
      }
    } catch {
      if (!silent) toast("Failed to push data to Cloud.", "err");
    }
  }

  function updateLeadsBadge() {
    const count = state.leads.filter((l) => l.status === "New").length;
    const badge = $("nav-leads-badge");
    if (badge) {
      badge.textContent = String(count);
      badge.classList.toggle("hidden", count === 0);
    }
    const cCount = state.careers.filter((c) => (c.status || "New") === "New").length;
    const cBadge = $("nav-careers-badge");
    if (cBadge) {
      cBadge.textContent = String(cCount);
      cBadge.classList.toggle("hidden", cCount === 0);
    }
  }

  // =========================================================
  // NAVIGATION & MODAL
  // =========================================================
  const SECTION_TITLES = {
    dashboard: "Executive Dashboard",
    leads: "Website Leads & Inquiries",
    clients: "Clients & Project Billing",
    finance: "Finance & Revenue Ledger",
    projects: "Engineering Projects Pipeline",
    planning: "Company Planning & Vision",
    members: "Startup Team Members",
    careers: "Careers & Job Applications",
    admins: "Admins & Role Permissions",
    audit: "Activity Audit Log",
    settings: "Settings & Backup"
  };

  function switchSection(sec) {
    if (!hasPermission(sec)) {
      toast("Access restricted for your assigned role.", "warn");
      return;
    }
    state.activeSection = sec;
    document.querySelectorAll(".section-view").forEach((el) => el.classList.remove("active"));
    const target = $(`view-${sec}`);
    if (target) target.classList.add("active");

    document.querySelectorAll("#sidebar-nav .nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.section === sec);
    });
    $("page-heading").textContent = SECTION_TITLES[sec] || "Admin Console";
    closeSidebar();
    renderCurrentSection();
  }

  function renderCurrentSection() {
    updateLeadsBadge();
    if (state.activeSection === "dashboard") renderDashboard();
    if (state.activeSection === "leads") renderLeads();
    if (state.activeSection === "clients") renderClients();
    if (state.activeSection === "finance") renderFinance();
    if (state.activeSection === "projects") renderProjects();
    if (state.activeSection === "planning") renderPlanning();
    if (state.activeSection === "members") renderMembers();
    if (state.activeSection === "careers") renderCareers();
    if (state.activeSection === "admins") renderAdmins();
    if (state.activeSection === "audit") renderAudit();
    if (state.activeSection === "settings") renderSettings();
    if (window.lucide) lucide.createIcons();
  }

  function openModal(title, html, onReady) {
    $("modal-title").textContent = title;
    $("modal-body").innerHTML = html;
    $("admin-modal").classList.remove("hidden");
    if (window.lucide) lucide.createIcons();
    if (onReady) onReady($("modal-body"));
  }

  function closeModal() {
    $("admin-modal").classList.add("hidden");
    $("modal-body").innerHTML = "";
  }

  function closeSidebar() {
    $("sidebar").classList.remove("open");
    $("sidebar-backdrop").classList.add("hidden");
  }

  // =========================================================
  // FINANCIAL CALCULATIONS (Investor-Grade Double-Entry Exact)
  // =========================================================
  function computeMetrics() {
    const totalContractValue = state.clients.reduce((s, c) => s + Math.max(0, Number(c.projectCost) || 0), 0);
    const totalClientPaid = state.clients.reduce((s, c) => s + Math.max(0, Number(c.amountPaid) || 0), 0);
    // Per-client pending prevents one overpaid client from hiding another client's unpaid balance
    const totalClientPending = state.clients.reduce(
      (s, c) => s + Math.max(0, (Number(c.projectCost) || 0) - (Number(c.amountPaid) || 0)),
      0
    );

    const ledgerClientIncome = state.finance
      .filter((f) => f.type === "Income" && f.category === "Client Payment")
      .reduce((s, f) => s + Math.max(0, Number(f.amount) || 0), 0);
    const otherIncome = state.finance
      .filter((f) => f.type === "Income" && f.category !== "Client Payment")
      .reduce((s, f) => s + Math.max(0, Number(f.amount) || 0), 0);
    const ledgerIncome = ledgerClientIncome + otherIncome;
    const ledgerExpense = state.finance
      .filter((f) => f.type === "Expense")
      .reduce((s, f) => s + Math.max(0, Number(f.amount) || 0), 0);

    // Exact cash-in avoids double-counting client payments while always preserving non-client income
    const collectedRevenue = Math.max(totalClientPaid, ledgerClientIncome) + otherIncome;
    const netProfit = collectedRevenue - ledgerExpense;
    const profitMargin = collectedRevenue > 0 ? Math.round((netProfit / collectedRevenue) * 1000) / 10 : 0;
    const reconciliationDiff = Math.round(totalClientPaid - ledgerClientIncome);
    const monthlyPayroll = state.members.reduce((s, m) => s + Math.max(0, Number(m.stipend) || 0), 0);

    return {
      totalContractValue,
      totalClientPaid,
      totalClientPending,
      ledgerClientIncome,
      otherIncome,
      ledgerIncome,
      ledgerExpense,
      collectedRevenue,
      netProfit,
      profitMargin,
      reconciliationDiff,
      monthlyPayroll
    };
  }

  // =========================================================
  // 1. DASHBOARD RENDER
  // =========================================================
  function renderDashboard() {
    const m = computeMetrics();
    const newLeadsCount = state.leads.filter((l) => l.status === "New").length;
    const activeClients = state.clients.filter((c) => c.status !== "Completed").length;

    const kpis = [
      { label: "Contract Revenue", val: money(m.totalContractValue), sub: `${state.clients.length} total clients`, icon: "trending-up", color: "text-blue-700", bg: "bg-blue-100" },
      { label: "Total Cash-In", val: money(m.collectedRevenue), sub: `Pending: ${money(m.totalClientPending)}${m.otherIncome > 0 ? ` • Other: ${money(m.otherIncome)}` : ""}`, icon: "indian-rupee", color: "text-emerald-700", bg: "bg-emerald-100" },
      { label: "Total Expenses", val: money(m.ledgerExpense), sub: `Payroll est: ${money(m.monthlyPayroll)}/mo`, icon: "credit-card", color: "text-rose-700", bg: "bg-rose-100" },
      { label: "Net Profit", val: money(m.netProfit), sub: `${m.profitMargin}% margin • ${m.reconciliationDiff === 0 ? "Books Matched ✓" : `Diff ${money(Math.abs(m.reconciliationDiff))}`}`, icon: "pie-chart", color: m.netProfit >= 0 ? "text-indigo-700" : "text-rose-700", bg: "bg-indigo-100" },
      { label: "New Website Leads", val: String(newLeadsCount), sub: `${state.leads.length} total inquiries`, icon: "inbox", color: "text-amber-700", bg: "bg-amber-100" },
      { label: "Active Clients", val: String(activeClients), sub: `${state.clients.length - activeClients} completed`, icon: "briefcase", color: "text-cyan-700", bg: "bg-cyan-100" },
      { label: "Active Projects", val: String(state.projects.filter((p) => p.stage !== "Delivered").length), sub: `${state.projects.length} tracked`, icon: "layers", color: "text-violet-700", bg: "bg-violet-100" },
      { label: "Team Members", val: String(state.members.length), sub: `${state.admins.length} admins configured`, icon: "users", color: "text-teal-700", bg: "bg-teal-100" }
    ];

    $("dashboard-kpis").innerHTML = kpis.map((k) => `
      <div class="glass-card-admin p-4">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 truncate">${esc(k.label)}</div>
            <div class="text-xl sm:text-2xl font-extrabold ${k.color} mt-1 truncate">${esc(k.val)}</div>
            <div class="text-[11px] font-semibold text-slate-500 mt-0.5 truncate">${esc(k.sub)}</div>
          </div>
          <div class="w-9 h-9 rounded-xl ${k.bg} ${k.color} flex items-center justify-center shrink-0">
            <i data-lucide="${k.icon}" class="w-4 h-4"></i>
          </div>
        </div>
      </div>
    `).join("");

    // Recent leads
    const recentLeads = state.leads.slice(0, 5);
    $("dash-recent-leads").innerHTML = recentLeads.length
      ? recentLeads.map((l) => `
        <div class="p-3 rounded-xl bg-white/75 border border-white flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="font-extrabold text-slate-900 truncate">${esc(l.name)} <span class="font-medium text-slate-500">• ${esc(l.company)}</span></div>
            <div class="text-[11px] text-slate-500 truncate">${esc(l.service)} • ${formatIST(l.createdAt)}</div>
          </div>
          <span class="badge ${statusBadgeClass(l.status)}">${esc(l.status)}</span>
        </div>
      `).join("")
      : `<div class="p-6 text-center text-slate-400 text-xs">No leads recorded yet. Website inquiries will appear here automatically.</div>`;

    // Recent audit
    const recentAudit = state.audit.slice(0, 5);
    $("dash-recent-audit").innerHTML = recentAudit.length
      ? recentAudit.map((a) => `
        <div class="p-3 rounded-xl bg-white/75 border border-white flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="font-bold text-slate-900 truncate">${esc(a.adminName)} <span class="text-[10px] font-semibold text-indigo-700">(${esc(a.adminRole)})</span></div>
            <div class="text-[11px] text-slate-600 truncate">${esc(a.details)}</div>
          </div>
          <span class="text-[10px] font-mono text-slate-500 shrink-0">${formatIST(a.timestamp)}</span>
        </div>
      `).join("")
      : `<div class="p-6 text-center text-slate-400 text-xs">Activity feed will populate as actions are taken.</div>`;

    renderCharts();
  }

  function renderCharts() {
    if (!window.Chart) return;
    // Monthly Revenue vs Expenses (last 6 months)
    const months = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const label = d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
      months.push({ key, label, income: 0, expense: 0 });
    }

    state.finance.forEach((f) => {
      const mk = String(f.date || f.createdAt || "").slice(0, 7);
      const bucket = months.find((m) => m.key === mk);
      if (!bucket) return;
      if (f.type === "Income") bucket.income += Number(f.amount) || 0;
      else bucket.expense += Number(f.amount) || 0;
    });

    // If no ledger income logged yet, plot client paid amounts by start/created month
    if (state.finance.filter((f) => f.type === "Income").length === 0) {
      state.clients.forEach((c) => {
        const mk = String(c.startDate || c.createdAt || "").slice(0, 7);
        const bucket = months.find((m) => m.key === mk);
        if (bucket) bucket.income += Number(c.amountPaid) || 0;
      });
    }

    const revCanvas = $("chart-revenue");
    if (revCanvas) {
      if (state.charts.revenue) state.charts.revenue.destroy();
      state.charts.revenue = new Chart(revCanvas, {
        type: "bar",
        data: {
          labels: months.map((m) => m.label),
          datasets: [
            { label: "Revenue (₹)", data: months.map((m) => m.income), backgroundColor: "rgba(37,99,235,0.85)", borderRadius: 8 },
            { label: "Expenses (₹)", data: months.map((m) => m.expense), backgroundColor: "rgba(244,63,94,0.75)", borderRadius: 8 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: "bottom", labels: { font: { family: "Plus Jakarta Sans", size: 11, weight: 700 } } } },
          scales: { y: { beginAtZero: true, grid: { color: "rgba(148,163,184,0.18)" } }, x: { grid: { display: false } } }
        }
      });
    }

    const projCanvas = $("chart-projects");
    if (projCanvas) {
      const stages = ["Onboarding", "In Progress", "Review", "Completed", "On Hold"];
      const counts = stages.map((st) => state.clients.filter((c) => c.status === st).length);
      const hasData = counts.some((v) => v > 0);
      if (state.charts.projects) state.charts.projects.destroy();
      state.charts.projects = new Chart(projCanvas, {
        type: "doughnut",
        data: {
          labels: hasData ? stages : ["No Clients Yet"],
          datasets: [{
            data: hasData ? counts : [1],
            backgroundColor: hasData ? ["#6366f1", "#2563eb", "#f59e0b", "#10b981", "#94a3b8"] : ["#e2e8f0"],
            borderWidth: 2,
            borderColor: "#ffffff"
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "66%",
          plugins: { legend: { position: "bottom", labels: { font: { family: "Plus Jakarta Sans", size: 11, weight: 600 }, boxWidth: 10 } } }
        }
      });
    }
  }

  function statusBadgeClass(st) {
    const s = String(st || "").toLowerCase();
    if (["new", "onboarding", "proposal sent", "ui/ux", "going", "reviewing"].includes(s)) return "bg-blue-100 text-blue-800 border border-blue-200";
    if (["contacted", "in progress", "review", "qa", "frontend", "backend", "pending", "shortlisted", "interview"].includes(s)) return "bg-amber-100 text-amber-800 border border-amber-200";
    if (["won", "completed", "delivered", "active", "income", "hired"].includes(s)) return "bg-emerald-100 text-emerald-800 border border-emerald-200";
    if (["lost", "on hold", "inactive", "expense", "rejected"].includes(s)) return "bg-rose-100 text-rose-800 border border-rose-200";
    return "bg-slate-100 text-slate-700 border border-slate-200";
  }

  // =========================================================
  // 2. LEADS MODULE
  // =========================================================
  function renderLeads() {
    const q = ($("lead-search")?.value || "").trim().toLowerCase();
    const st = $("lead-filter-status")?.value || "all";

    const filtered = state.leads.filter((l) => {
      if (st !== "all" && l.status !== st) return false;
      if (!q) return true;
      return [l.name, l.company, l.phone, l.email, l.service, l.source, l.message].some((v) => String(v || "").toLowerCase().includes(q));
    });

    const syncNote = isCloudLive()
      ? `✓ ${state.leadsStorage === "mongodb" ? "MongoDB Atlas" : "Cloud KV"} Live: Website inquiries sync across all mobiles, laptops & admins.`
      : "⚠ Add MONGODB_URI in Vercel Environment Variables & Redeploy for permanent cross-device sync.";
    $("leads-sync-note").textContent = syncNote;

    $("leads-tbody").innerHTML = filtered.length
      ? filtered.map((l) => {
        const waPhone = String(l.phone || "").replace(/\D/g, "");
        return `
        <tr>
          <td>
            <div class="font-extrabold text-slate-900">${esc(l.name)}</div>
            <div class="text-[11px] text-slate-500">${esc(l.company)}</div>
            ${l.message ? `<div class="text-[10.5px] text-slate-500 mt-1 max-w-[230px] truncate" title="${esc(l.message)}">${esc(l.message)}</div>` : ""}
          </td>
          <td>
            <div class="font-mono text-xs font-bold">${esc(l.phone)}</div>
            <div class="text-[11px] text-slate-500">${esc(l.email || "-")}</div>
          </td>
          <td>
            <div class="font-bold text-xs text-slate-800">${esc(l.service)}</div>
            <div class="text-[10px] font-semibold text-indigo-700">${esc(l.source || "Website")}</div>
          </td>
          <td>
            <select class="input-admin !py-1.5 !px-2 !text-[11px] font-bold w-32" data-lead-status="${esc(l.id)}">
              ${["New", "Contacted", "Proposal Sent", "Won", "Lost"].map((opt) => `<option value="${opt}" ${l.status === opt ? "selected" : ""}>${opt}</option>`).join("")}
            </select>
          </td>
          <td class="text-[11px] font-mono text-slate-600 whitespace-nowrap">${formatIST(l.createdAt)}</td>
          <td>
            <div class="flex items-center gap-1.5">
              ${waPhone ? `<a href="https://wa.me/${waPhone.length === 10 ? "91" + waPhone : waPhone}" target="_blank" class="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100" title="WhatsApp"><i data-lucide="message-circle" class="w-3.5 h-3.5"></i></a>` : ""}
              <button class="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-[10.5px] font-bold" data-lead-convert="${esc(l.id)}" title="Convert to Client">→ Client</button>
              <button class="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200" data-lead-edit="${esc(l.id)}" title="Edit / Notes"><i data-lucide="edit-3" class="w-3.5 h-3.5"></i></button>
              ${canDelete() ? `<button class="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100" data-lead-del="${esc(l.id)}" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ""}
            </div>
          </td>
        </tr>`;
      }).join("")
      : `<tr><td colspan="6" class="text-center py-10 text-slate-400">No leads found. Inquiries submitted on the website appear here automatically.</td></tr>`;

    // Bind events
    document.querySelectorAll("[data-lead-status]").forEach((sel) => {
      sel.onchange = async () => {
        const id = sel.dataset.leadStatus;
        const lead = state.leads.find((x) => x.id === id);
        if (!lead) return;
        const prevStatus = lead.status;
        const nextStatus = sel.value;
        const updated = { ...lead, status: nextStatus, updatedAt: nowIso() };
        const res = await upsertCloudItem("leads", updated);
        if (!res.ok) {
          sel.value = prevStatus;
          return toast(res.message || "Could not update lead status.", "err");
        }
        Object.assign(lead, updated);
        writeJson(KEYS.leads, state.leads, true);
        logAudit("LEADS", "UPDATE", `Changed lead "${lead.name}" status to ${nextStatus}`);
        updateLeadsBadge();
        toast("Lead status updated & synced.");
      };
    });
    document.querySelectorAll("[data-lead-convert]").forEach((btn) => {
      btn.onclick = () => convertLeadToClient(btn.dataset.leadConvert);
    });
    document.querySelectorAll("[data-lead-edit]").forEach((btn) => {
      btn.onclick = () => openLeadModal(state.leads.find((x) => x.id === btn.dataset.leadEdit));
    });
    document.querySelectorAll("[data-lead-del]").forEach((btn) => {
      btn.onclick = async () => {
        if (!canDelete()) return toast("Delete permission disabled.", "err");
        const id = btn.dataset.leadDel;
        const lead = state.leads.find((x) => x.id === id);
        if (!lead || !confirm(`Permanently delete lead "${lead.name}"?`)) return;
        const delRes = await deleteCloudItem("leads", id);
        if (!delRes.ok) return toast(delRes.message || "Could not delete lead.", "err");
        state.leads = state.leads.filter((x) => x.id !== id);
        writeJson(KEYS.leads, state.leads, true);
        logAudit("LEADS", "DELETE", `Deleted lead "${lead.name}" (${lead.company})`);
        renderCurrentSection();
        toast("Lead permanently deleted.");
      };
    });
    if (window.lucide) lucide.createIcons();
  }

  async function patchServerLead(id, updates) {
    if (!state.session || window.location.protocol === "file:") return;
    try {
      await fetch("/api/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${state.session.sessionToken}` },
        body: JSON.stringify({ id, updates })
      });
    } catch {}
  }

  async function deleteServerLead(id) {
    if (!state.session || window.location.protocol === "file:") return;
    try {
      await fetch(`/api/leads?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${state.session.sessionToken}` }
      });
    } catch {}
  }

  function openLeadModal(existing = null) {
    const l = existing || {};
    openModal(existing ? "Edit Lead Details" : "Add New Lead", `
      <form id="modal-lead-form" class="space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="block text-xs font-bold mb-1">Full Name *</label><input name="name" required class="input-admin" value="${esc(l.name || "")}" placeholder="Enter name"></div>
          <div><label class="block text-xs font-bold mb-1">Company / Business *</label><input name="company" required class="input-admin" value="${esc(l.company || "")}" placeholder="Enter company name"></div>
          <div><label class="block text-xs font-bold mb-1">Phone / WhatsApp *</label><input name="phone" required class="input-admin" value="${esc(l.phone || "")}" placeholder="Enter phone number"></div>
          <div><label class="block text-xs font-bold mb-1">Email</label><input name="email" type="email" class="input-admin" value="${esc(l.email || "")}" placeholder="Enter email"></div>
          <div><label class="block text-xs font-bold mb-1">Service Interested</label><input name="service" class="input-admin" value="${esc(l.service || "")}" placeholder="Enter service"></div>
          <div><label class="block text-xs font-bold mb-1">Source</label><input name="source" class="input-admin" value="${esc(l.source || "Manual Entry")}" placeholder="Enter source"></div>
        </div>
        <div><label class="block text-xs font-bold mb-1">Status</label>
          <select name="status" class="input-admin">
            ${["New", "Contacted", "Proposal Sent", "Won", "Lost"].map((s) => `<option value="${s}" ${(l.status || "New") === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
        <div><label class="block text-xs font-bold mb-1">Inquiry Message</label><textarea name="message" rows="2" class="input-admin" placeholder="Enter client inquiry details">${esc(l.message || "")}</textarea></div>
        <div><label class="block text-xs font-bold mb-1">Internal Follow-up Notes</label><textarea name="notes" rows="2" class="input-admin" placeholder="Enter follow-up notes">${esc(l.notes || "")}</textarea></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-secondary" id="m-cancel">Cancel</button>
          <button type="submit" class="btn-primary">${existing ? "Save Changes" : "Add Lead"}</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector("#m-cancel").onclick = closeModal;
      body.querySelector("#modal-lead-form").onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const obj = Object.fromEntries(fd.entries());
        if (existing) {
          const updated = { ...existing, ...obj, id: existing.id, updatedAt: nowIso() };
          const res = await upsertCloudItem("leads", updated);
          if (!res.ok) return toast(res.message || "Could not update lead.", "err");
          Object.assign(existing, updated);
          logAudit("LEADS", "UPDATE", `Updated lead "${obj.name}" (${obj.company})`);
        } else {
          const item = { id: uid("LD"), ...obj, createdAt: nowIso(), updatedAt: nowIso() };
          const res = await upsertCloudItem("leads", item);
          if (!res.ok) return toast(res.message || "Could not save lead.", "err");
          state.leads.unshift(item);
          logAudit("LEADS", "CREATE", `Added lead "${obj.name}" (${obj.company})`);
        }
        writeJson(KEYS.leads, state.leads, true);
        closeModal();
        renderCurrentSection();
        toast(existing ? "Lead updated & synced." : "Lead added & synced.");
      };
    });
  }

  async function convertLeadToClient(leadId) {
    const l = state.leads.find((x) => x.id === leadId);
    if (!l) return;
    const updatedLead = { ...l, status: "Won", updatedAt: nowIso() };
    const res = await upsertCloudItem("leads", updatedLead);
    if (!res.ok) return toast(res.message || "Could not update lead status.", "err");
    Object.assign(l, updatedLead);
    writeJson(KEYS.leads, state.leads, true);
    switchSection("clients");
    openClientModal({
      name: l.name, company: l.company, phone: l.phone, email: l.email,
      projectTitle: l.service, industry: "", notes: l.message, status: "Onboarding",
      projectCost: 0, amountPaid: 0
    }, true);
    logAudit("LEADS", "CONVERT_LEAD", `Converted lead "${l.name}" (${l.company}) into Client onboarding`);
  }

  // =========================================================
  // 3. CLIENTS & BILLING MODULE
  // =========================================================
  function renderClients() {
    const m = computeMetrics();
    $("clients-summary-strip").innerHTML = [
      ["Total Contract Value", money(m.totalContractValue), "text-blue-700"],
      ["Total Collected", money(m.totalClientPaid), "text-emerald-700"],
      ["Pending Receivables", money(m.totalClientPending), "text-rose-700"],
      ["Total Clients", String(state.clients.length), "text-slate-900"]
    ].map(([lbl, val, cls]) => `
      <div class="glass-card-admin p-4">
        <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">${lbl}</div>
        <div class="text-xl font-extrabold ${cls} mt-1">${val}</div>
      </div>
    `).join("");

    const q = ($("client-search")?.value || "").trim().toLowerCase();
    const st = $("client-filter-status")?.value || "all";

    const filtered = state.clients.filter((c) => {
      if (st !== "all" && c.status !== st) return false;
      if (!q) return true;
      return [c.name, c.company, c.phone, c.email, c.projectTitle, c.industry].some((v) => String(v || "").toLowerCase().includes(q));
    });

    $("clients-tbody").innerHTML = filtered.length
      ? filtered.map((c) => {
        const pending = Math.max(0, (Number(c.projectCost) || 0) - (Number(c.amountPaid) || 0));
        return `
        <tr>
          <td>
            <div class="font-extrabold text-slate-900">${esc(c.name)}</div>
            <div class="text-[11px] text-slate-500">${esc(c.company)} • ${esc(c.phone)}</div>
          </td>
          <td>
            <div class="font-bold text-slate-800">${esc(c.projectTitle)}</div>
            <div class="text-[10.5px] text-slate-500">${esc(c.industry || "Custom Software")}</div>
          </td>
          <td class="font-extrabold text-slate-900 whitespace-nowrap">${money(c.projectCost)}</td>
          <td class="whitespace-nowrap">
            <div class="text-xs font-extrabold text-emerald-700">Paid: ${money(c.amountPaid)}</div>
            <div class="text-[10.5px] font-bold ${pending > 0 ? "text-rose-600" : "text-slate-400"}">Due: ${money(pending)}</div>
          </td>
          <td><span class="badge ${statusBadgeClass(c.status)}">${esc(c.status)}</span></td>
          <td class="text-[11px] font-mono text-slate-500 whitespace-nowrap">${formatIST(c.updatedAt || c.createdAt)}</td>
          <td>
            <div class="flex items-center gap-1.5">
              <button class="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[10.5px] font-bold" data-client-pay="${esc(c.id)}" title="Record Payment">+ Pay</button>
              <button class="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100" data-client-pdf="${esc(c.id)}" title="Client Invoice PDF"><i data-lucide="file-text" class="w-3.5 h-3.5"></i></button>
              <button class="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200" data-client-edit="${esc(c.id)}" title="Edit"><i data-lucide="edit-3" class="w-3.5 h-3.5"></i></button>
              ${canDelete() ? `<button class="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100" data-client-del="${esc(c.id)}" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ""}
            </div>
          </td>
        </tr>`;
      }).join("")
      : `<tr><td colspan="7" class="text-center py-10 text-slate-400">No clients added yet. Click "+ Add Client" or convert a lead.</td></tr>`;

    document.querySelectorAll("[data-client-pay]").forEach((b) => b.onclick = () => openRecordPaymentModal(b.dataset.clientPay));
    document.querySelectorAll("[data-client-pdf]").forEach((b) => b.onclick = () => exportSingleClientPdf(b.dataset.clientPdf));
    document.querySelectorAll("[data-client-edit]").forEach((b) => b.onclick = () => openClientModal(state.clients.find((x) => x.id === b.dataset.clientEdit)));
    document.querySelectorAll("[data-client-del]").forEach((b) => b.onclick = async () => {
      if (!canDelete()) return toast("Delete permission disabled.", "err");
      const id = b.dataset.clientDel;
      const c = state.clients.find((x) => x.id === id);
      if (!c || !confirm(`Permanently delete client "${c.company}"?`)) return;
      const delRes = await deleteCloudItem("clients", id);
      if (!delRes.ok) return toast(delRes.message || "Could not delete client.", "err");
      state.clients = state.clients.filter((x) => x.id !== id);
      writeJson(KEYS.clients, state.clients, true);
      logAudit("CLIENTS", "DELETE", `Deleted client "${c.company}" (${c.projectTitle})`);
      renderCurrentSection();
      toast("Client permanently deleted.");
    });
    if (window.lucide) lucide.createIcons();
  }

  function openClientModal(existing = null, isNewPrefill = false) {
    const c = existing || {};
    const editing = Boolean(existing && !isNewPrefill);
    openModal(editing ? "Edit Client & Project Cost" : "Add New Client", `
      <form id="modal-client-form" class="space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="block text-xs font-bold mb-1">Client Name *</label><input name="name" required class="input-admin" value="${esc(c.name || "")}" placeholder="Enter client name"></div>
          <div><label class="block text-xs font-bold mb-1">Company / Business *</label><input name="company" required class="input-admin" value="${esc(c.company || "")}" placeholder="Enter business name"></div>
          <div><label class="block text-xs font-bold mb-1">Phone / WhatsApp *</label><input name="phone" required class="input-admin" value="${esc(c.phone || "")}" placeholder="Enter phone number"></div>
          <div><label class="block text-xs font-bold mb-1">Email</label><input name="email" type="email" class="input-admin" value="${esc(c.email || "")}" placeholder="Enter email"></div>
          <div><label class="block text-xs font-bold mb-1">Project Title *</label><input name="projectTitle" required class="input-admin" value="${esc(c.projectTitle || "")}" placeholder="Enter project name"></div>
          <div><label class="block text-xs font-bold mb-1">Industry</label><input name="industry" class="input-admin" value="${esc(c.industry || "")}" placeholder="Enter industry"></div>
          <div><label class="block text-xs font-bold mb-1">Total Project Cost (₹) *</label><input name="projectCost" type="number" min="0" required class="input-admin" value="${esc(c.projectCost ?? "")}" placeholder="Enter total cost"></div>
          <div><label class="block text-xs font-bold mb-1">Amount Paid (₹)</label><input name="amountPaid" type="number" min="0" class="input-admin" value="${esc(c.amountPaid ?? 0)}" placeholder="Enter paid amount"></div>
          <div><label class="block text-xs font-bold mb-1">Start Date</label><input name="startDate" type="date" class="input-admin" value="${esc(c.startDate || dateOnly())}"></div>
          <div><label class="block text-xs font-bold mb-1">Deadline</label><input name="deadline" type="date" class="input-admin" value="${esc(c.deadline || "")}"></div>
        </div>
        <div><label class="block text-xs font-bold mb-1">Project Status</label>
          <select name="status" class="input-admin">
            ${["Onboarding", "In Progress", "Review", "Completed", "On Hold"].map((s) => `<option value="${s}" ${(c.status || "Onboarding") === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
        <div><label class="block text-xs font-bold mb-1">Scope / Technical Notes</label><textarea name="notes" rows="2" class="input-admin" placeholder="Enter deliverables or requirements">${esc(c.notes || "")}</textarea></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-secondary" id="m-cancel">Cancel</button>
          <button type="submit" class="btn-primary">${editing ? "Save Client" : "Add Client"}</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector("#m-cancel").onclick = closeModal;
      body.querySelector("#modal-client-form").onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const obj = Object.fromEntries(fd.entries());
        obj.projectCost = Number(obj.projectCost) || 0;
        obj.amountPaid = Number(obj.amountPaid) || 0;

        if (editing) {
          const prevPaid = Number(existing.amountPaid) || 0;
          const delta = obj.amountPaid - prevPaid;
          const updated = { ...existing, ...obj, id: existing.id, updatedAt: nowIso() };
          const clRes = await upsertCloudItem("clients", updated);
          if (!clRes.ok) return toast(clRes.message || "Could not update client.", "err");
          Object.assign(existing, updated);
          if (delta > 0) {
            const adj = {
              id: uid("FIN"), type: "Income", category: "Client Payment",
              description: `${obj.company} — ${obj.projectTitle} (Payment Adjustment)`,
              amount: delta, mode: "UPI / Bank", reference: existing.id, clientId: existing.id,
              date: dateOnly(), createdAt: nowIso(), updatedAt: nowIso(), addedBy: `${state.session.name} (${state.session.role})`
            };
            const fRes = await upsertCloudItem("finance", adj);
            if (fRes.ok) {
              state.finance.unshift(adj);
              writeJson(KEYS.finance, state.finance, true);
            } else {
              toast("Client saved, but adjustment ledger entry failed to sync.", "warn");
            }
          } else if (delta < 0) {
            const adj = {
              id: uid("FIN"), type: "Expense", category: "Miscellaneous",
              description: `${obj.company} — Payment Adjustment / Refund`,
              amount: Math.abs(delta), mode: "UPI / Bank", reference: existing.id, clientId: existing.id,
              date: dateOnly(), createdAt: nowIso(), updatedAt: nowIso(), addedBy: `${state.session.name} (${state.session.role})`
            };
            const fRes = await upsertCloudItem("finance", adj);
            if (fRes.ok) {
              state.finance.unshift(adj);
              writeJson(KEYS.finance, state.finance, true);
            } else {
              toast("Client saved, but refund ledger entry failed to sync.", "warn");
            }
          }
          logAudit("CLIENTS", "UPDATE", `Updated client "${obj.company}" (Cost: ${money(obj.projectCost)}, Paid: ${money(obj.amountPaid)})`);
        } else {
          const item = { id: uid("CL"), ...obj, createdAt: nowIso(), updatedAt: nowIso(), addedBy: state.session.name };
          const clRes = await upsertCloudItem("clients", item);
          if (!clRes.ok) return toast(clRes.message || "Could not add client.", "err");
          state.clients.unshift(item);
          if (obj.amountPaid > 0) {
            const finItem = {
              id: uid("FIN"), type: "Income", category: "Client Payment",
              description: `${obj.company} — ${obj.projectTitle} (Initial)`,
              amount: obj.amountPaid, mode: "UPI / Bank", reference: item.id, clientId: item.id,
              date: obj.startDate || dateOnly(), createdAt: nowIso(), updatedAt: nowIso(), addedBy: `${state.session.name} (${state.session.role})`
            };
            const fRes = await upsertCloudItem("finance", finItem);
            if (fRes.ok) {
              state.finance.unshift(finItem);
              writeJson(KEYS.finance, state.finance, true);
            } else {
              toast("Client saved, but initial income entry failed to sync.", "warn");
            }
          }
          logAudit("CLIENTS", "CREATE", `Added client "${obj.company}" — ${obj.projectTitle} (${money(obj.projectCost)})`);
        }
        writeJson(KEYS.clients, state.clients, true);
        closeModal();
        renderCurrentSection();
        toast(editing ? "Client updated & synced." : "Client added & revenue synced.");
      };
    });
  }

  function openRecordPaymentModal(clientId) {
    const c = state.clients.find((x) => x.id === clientId);
    if (!c) return;
    const due = Math.max(0, (Number(c.projectCost) || 0) - (Number(c.amountPaid) || 0));
    openModal(`Record Payment — ${c.company}`, `
      <form id="pay-form" class="space-y-3">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex justify-between">
          <span>Project Cost: <strong>${money(c.projectCost)}</strong></span>
          <span>Pending Due: <strong class="text-rose-600">${money(due)}</strong></span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="block text-xs font-bold mb-1">Amount Received (₹) *</label><input name="amount" type="number" min="1" required class="input-admin" placeholder="Enter amount"></div>
          <div><label class="block text-xs font-bold mb-1">Payment Mode</label>
            <select name="mode" class="input-admin"><option>UPI</option><option>Bank Transfer</option><option>Cash</option><option>Card</option><option>Cheque</option></select>
          </div>
          <div><label class="block text-xs font-bold mb-1">Date</label><input name="date" type="date" class="input-admin" value="${dateOnly()}"></div>
          <div><label class="block text-xs font-bold mb-1">Reference / UTR No.</label><input name="reference" class="input-admin" placeholder="Enter reference number"></div>
        </div>
        <div><label class="block text-xs font-bold mb-1">Note</label><input name="note" class="input-admin" placeholder="Enter milestone description"></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-secondary" id="m-cancel">Cancel</button>
          <button type="submit" class="btn-primary">Confirm Payment &amp; Log Income</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector("#m-cancel").onclick = closeModal;
      body.querySelector("#pay-form").onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const amt = Number(fd.get("amount")) || 0;
        if (amt <= 0) return;
        const updatedClient = { ...c, amountPaid: (Number(c.amountPaid) || 0) + amt, updatedAt: nowIso() };
        const finEntry = {
          id: uid("FIN"), type: "Income", category: "Client Payment",
          description: `${c.company} — ${fd.get("note") || c.projectTitle}`,
          amount: amt, mode: fd.get("mode"), reference: fd.get("reference") || c.id,
          clientId: c.id,
          date: fd.get("date") || dateOnly(), createdAt: nowIso(), updatedAt: nowIso(),
          addedBy: `${state.session.name} (${state.session.role})`
        };
        const clRes = await upsertCloudItem("clients", updatedClient);
        if (!clRes.ok) return toast(clRes.message || "Could not record client payment.", "err");
        const finRes = await upsertCloudItem("finance", finEntry);
        if (!finRes.ok) return toast(finRes.message || "Client updated, but finance entry failed.", "warn");
        Object.assign(c, updatedClient);
        state.finance.unshift(finEntry);
        writeJson(KEYS.clients, state.clients, true);
        writeJson(KEYS.finance, state.finance, true);
        logAudit("FINANCE", "PAYMENT", `Recorded ${money(amt)} from "${c.company}" via ${fd.get("mode")}`);
        closeModal();
        renderCurrentSection();
        toast("Payment recorded & revenue synced.");
      };
    });
  }

  // =========================================================
  // 4. FINANCE MODULE
  // =========================================================
  function renderFinance() {
    const m = computeMetrics();
    $("finance-summary-strip").innerHTML = [
      ["Total Cash-In (Income)", money(m.collectedRevenue), "text-emerald-700", m.otherIncome > 0 ? `Clients: ${money(m.ledgerClientIncome)} • Other: ${money(m.otherIncome)}` : `Client Payments: ${money(m.ledgerClientIncome)}`],
      ["Total Expenses", money(m.ledgerExpense), "text-rose-700", `Est. Payroll: ${money(m.monthlyPayroll)}/mo`],
      ["Net Profit / Balance", money(m.netProfit), m.netProfit >= 0 ? "text-blue-700" : "text-rose-700", `Profit Margin: ${m.profitMargin}%`],
      ["Pending Receivables", money(m.totalClientPending), "text-amber-700", m.reconciliationDiff === 0 ? "✓ Books Reconciled" : `⚠ Gap: ${money(Math.abs(m.reconciliationDiff))}`]
    ].map(([l, v, cls, sub]) => `
      <div class="glass-card-admin p-4">
        <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">${l}</div>
        <div class="text-xl font-extrabold ${cls} mt-1">${v}</div>
        <div class="text-[10.5px] font-semibold text-slate-500 mt-0.5">${sub}</div>
      </div>
    `).join("");

    const q = ($("finance-search")?.value || "").trim().toLowerCase();
    const t = $("finance-filter-type")?.value || "all";

    const filtered = state.finance.filter((f) => {
      if (t !== "all" && f.type !== t) return false;
      if (!q) return true;
      return [f.category, f.description, f.mode, f.reference, f.addedBy].some((v) => String(v || "").toLowerCase().includes(q));
    });

    $("finance-tbody").innerHTML = filtered.length
      ? filtered.map((f) => `
        <tr>
          <td class="text-[11px] font-mono text-slate-600 whitespace-nowrap">${esc(f.date || dateOnly(f.createdAt))}<div class="text-[9.5px] text-slate-400">${formatIST(f.createdAt)}</div></td>
          <td><span class="badge ${statusBadgeClass(f.type)}">${f.type === "Income" ? "↑ Income" : "↓ Expense"}</span></td>
          <td class="font-bold text-slate-800">${esc(f.category)}</td>
          <td class="text-xs text-slate-700 max-w-[260px]">${esc(f.description)}</td>
          <td class="text-[11px] text-slate-600">${esc(f.mode)}<div class="font-mono text-[10px] text-slate-400">${esc(f.reference || "-")}</div></td>
          <td class="font-extrabold whitespace-nowrap ${f.type === "Income" ? "text-emerald-700" : "text-rose-600"}">${f.type === "Income" ? "+" : "-"}${money(f.amount)}</td>
          <td class="text-[11px] text-slate-500 whitespace-nowrap">${esc(f.addedBy || "-")}</td>
          <td>
            <div class="flex items-center gap-1.5">
              <button class="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200" data-fin-edit="${esc(f.id)}"><i data-lucide="edit-3" class="w-3.5 h-3.5"></i></button>
              ${canDelete() ? `<button class="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100" data-fin-del="${esc(f.id)}"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ""}
            </div>
          </td>
        </tr>
      `).join("")
      : `<tr><td colspan="8" class="text-center py-10 text-slate-400">No financial entries yet. Add income or expense entries to track profit &amp; cashflow.</td></tr>`;

    document.querySelectorAll("[data-fin-edit]").forEach((b) => b.onclick = () => openFinanceModal(state.finance.find((x) => x.id === b.dataset.finEdit)));
    document.querySelectorAll("[data-fin-del]").forEach((b) => b.onclick = async () => {
      if (!canDelete()) return toast("Delete permission disabled.", "err");
      const id = b.dataset.finDel;
      const f = state.finance.find((x) => x.id === id);
      if (!f || !confirm("Permanently delete this finance entry?")) return;
      const delRes = await deleteCloudItem("finance", id);
      if (!delRes.ok) return toast(delRes.message || "Could not delete entry.", "err");
      state.finance = state.finance.filter((x) => x.id !== id);
      writeJson(KEYS.finance, state.finance, true);
      logAudit("FINANCE", "DELETE", `Deleted ${f.type} entry: ${f.category} (${money(f.amount)})`);
      renderCurrentSection();
      toast("Finance entry permanently deleted.");
    });
    if (window.lucide) lucide.createIcons();
  }

  function openFinanceModal(existing = null) {
    const f = existing || {};
    openModal(existing ? "Edit Finance Entry" : "Add Finance Entry", `
      <form id="modal-fin-form" class="space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="block text-xs font-bold mb-1">Type *</label>
            <select name="type" class="input-admin">
              <option value="Income" ${(f.type || "Income") === "Income" ? "selected" : ""}>Income (+)</option>
              <option value="Expense" ${f.type === "Expense" ? "selected" : ""}>Expense (-)</option>
            </select>
          </div>
          <div><label class="block text-xs font-bold mb-1">Amount (₹) *</label><input name="amount" type="number" min="1" required class="input-admin" value="${esc(f.amount || "")}" placeholder="Enter amount"></div>
          <div><label class="block text-xs font-bold mb-1">Category *</label>
            <select name="category" class="input-admin">
              ${["Client Payment", "Maintenance / AMC", "Consulting", "Server & Cloud Hosting", "Salaries & Payouts", "Marketing & Ads", "Software & Tools", "Office & Operations", "Miscellaneous"].map((c) => `<option value="${c}" ${(f.category || "Client Payment") === c ? "selected" : ""}>${c}</option>`).join("")}
            </select>
          </div>
          <div><label class="block text-xs font-bold mb-1">Date *</label><input name="date" type="date" required class="input-admin" value="${esc(f.date || dateOnly())}"></div>
          <div><label class="block text-xs font-bold mb-1">Payment Mode</label>
            <select name="mode" class="input-admin">
              ${["UPI", "Bank Transfer", "Cash", "Card", "Cheque"].map((m) => `<option value="${m}" ${(f.mode || "UPI") === m ? "selected" : ""}>${m}</option>`).join("")}
            </select>
          </div>
          <div><label class="block text-xs font-bold mb-1">Reference / Invoice No.</label><input name="reference" class="input-admin" value="${esc(f.reference || "")}" placeholder="Enter reference"></div>
        </div>
        <div><label class="block text-xs font-bold mb-1">Description *</label><textarea name="description" rows="2" required class="input-admin" placeholder="Enter transaction details">${esc(f.description || "")}</textarea></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-secondary" id="m-cancel">Cancel</button>
          <button type="submit" class="btn-primary">${existing ? "Save Entry" : "Record Entry"}</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector("#m-cancel").onclick = closeModal;
      body.querySelector("#modal-fin-form").onsubmit = async (e) => {
        e.preventDefault();
        const obj = Object.fromEntries(new FormData(e.target).entries());
        obj.amount = Number(obj.amount) || 0;
        if (existing) {
          const updated = { ...existing, ...obj, id: existing.id, updatedAt: nowIso() };
          const res = await upsertCloudItem("finance", updated);
          if (!res.ok) return toast(res.message || "Could not update finance entry.", "err");
          Object.assign(existing, updated);
          logAudit("FINANCE", "UPDATE", `Updated ${obj.type} entry: ${obj.category} (${money(obj.amount)})`);
        } else {
          const item = {
            id: uid("FIN"), ...obj, createdAt: nowIso(), updatedAt: nowIso(),
            addedBy: `${state.session.name} (${state.session.role})`
          };
          const res = await upsertCloudItem("finance", item);
          if (!res.ok) return toast(res.message || "Could not save finance entry.", "err");
          state.finance.unshift(item);
          logAudit("FINANCE", "CREATE", `Logged ${obj.type}: ${obj.category} (${money(obj.amount)}) — ${obj.description}`);
        }
        writeJson(KEYS.finance, state.finance, true);
        closeModal();
        renderCurrentSection();
        toast("Finance ledger updated & synced.");
      };
    });
  }

  // =========================================================
  // 5. PROJECTS PIPELINE MODULE (WITH POST-DELIVERY UPDATES LOG)
  // =========================================================
  function projectUpdatesStats(p) {
    const list = Array.isArray(p.updates) ? p.updates : [];
    const pending = list.filter((u) => (u.status || "Pending") === "Pending").length;
    const going = list.filter((u) => u.status === "Going").length;
    const completed = list.filter((u) => u.status === "Completed").length;
    return { total: list.length, pending, going, completed, list };
  }

  function renderProjects() {
    const q = ($("project-search")?.value || "").trim().toLowerCase();
    const st = $("project-filter-stage")?.value || "all";

    const filtered = state.projects.filter((p) => {
      if (st !== "all" && p.stage !== st) return false;
      if (!q) return true;
      const updText = (Array.isArray(p.updates) ? p.updates : []).map((u) => `${u.title || ""} ${u.details || ""}`).join(" ");
      return [p.title, p.clientName, p.lead, p.notes, p.stage, updText].some((v) => String(v || "").toLowerCase().includes(q));
    });

    $("projects-grid").innerHTML = filtered.length
      ? filtered.map((p) => {
        const up = projectUpdatesStats(p);
        const latest = up.list[0] || null;
        return `
        <div class="glass-card-admin p-5 space-y-3 flex flex-col justify-between">
          <div>
            <div class="flex items-start justify-between gap-2 mb-2">
              <span class="badge ${statusBadgeClass(p.stage)}">${esc(p.stage)}</span>
              <span class="text-[10.5px] font-mono text-slate-500">Due: ${esc(p.deadline || "-")}</span>
            </div>
            <h4 class="text-base font-extrabold text-slate-900">${esc(p.title)}</h4>
            <p class="text-xs font-semibold text-indigo-700">${esc(p.clientName || "Internal")}${p.lead ? ` <span class="text-slate-400">• Lead: ${esc(p.lead)}</span>` : ""}</p>
            <p class="text-xs text-slate-600 mt-1.5">${esc(p.notes || "No notes added.")}</p>
            <div class="mt-3">
              <div class="flex justify-between text-[10.5px] font-bold mb-1"><span>Progress</span><span>${Number(p.progress) || 0}%</span></div>
              <div class="h-2 rounded-full bg-slate-200 overflow-hidden"><div class="h-full bg-gradient-to-r from-blue-600 to-indigo-600 rounded-full" style="width:${Math.min(100, Math.max(0, Number(p.progress) || 0))}%"></div></div>
            </div>
            <div class="mt-3 p-2.5 rounded-xl bg-slate-50/90 border border-slate-200/80 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <button type="button" class="text-[11px] font-extrabold text-blue-700 hover:underline flex items-center gap-1" data-proj-updates="${esc(p.id)}">
                  <i data-lucide="list-checks" class="w-3.5 h-3.5"></i>
                  <span>Updates Log (${up.total}) ↗</span>
                </button>
                <span class="text-[10px] font-bold text-slate-500">${up.going > 0 ? `<span class="text-blue-700">${up.going} Going</span>` : ""}${up.going > 0 && up.pending > 0 ? " • " : ""}${up.pending > 0 ? `<span class="text-amber-700">${up.pending} Pending</span>` : ""}${up.total > 0 && up.going === 0 && up.pending === 0 ? `<span class="text-emerald-700">All Done ✓</span>` : ""}</span>
              </div>
              ${latest ? `
                <div class="text-[11px] text-slate-700 flex items-start justify-between gap-2">
                  <span class="truncate"><strong>${esc(latest.title)}</strong></span>
                  <span class="badge ${statusBadgeClass(latest.status || "Pending")} !text-[9.5px] !py-0.5 !px-1.5 shrink-0">${esc(latest.status || "Pending")}</span>
                </div>
                <div class="text-[10px] font-mono text-slate-500">${formatISTDay(latest.requestedAt || latest.createdAt)}</div>
              ` : `<div class="text-[10.5px] text-slate-400">No client/post-delivery updates yet.</div>`}
            </div>
          </div>
          <div class="pt-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div class="flex items-center gap-2.5 flex-wrap">
              ${p.stagingUrl ? `<a href="${esc(p.stagingUrl)}" target="_blank" rel="noopener noreferrer" class="text-blue-700 font-bold hover:underline">Staging ↗</a>` : ""}
              ${p.repoUrl ? `<a href="${esc(p.repoUrl)}" target="_blank" rel="noopener noreferrer" class="text-slate-700 font-bold hover:underline">Repo ↗</a>` : ""}
            </div>
            <div class="flex items-center gap-1.5">
              <button class="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[10.5px] font-extrabold flex items-center gap-1" data-proj-updates="${esc(p.id)}" title="Manage Client / Project Updates">+ Update</button>
              <button class="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700" data-proj-edit="${esc(p.id)}" title="Edit Project"><i data-lucide="edit-3" class="w-3.5 h-3.5"></i></button>
              ${canDelete() ? `<button class="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700" data-proj-del="${esc(p.id)}" title="Delete Project"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ""}
            </div>
          </div>
        </div>
      `;
      }).join("")
      : `<div class="col-span-full glass-card-admin p-10 text-center text-slate-400 text-xs">No engineering projects match your filter. Click "+ Add Project" to track desk progress.</div>`;

    document.querySelectorAll("[data-proj-updates]").forEach((b) => b.onclick = () => openProjectUpdatesModal(b.dataset.projUpdates));
    document.querySelectorAll("[data-proj-edit]").forEach((b) => b.onclick = () => openProjectModal(state.projects.find((x) => x.id === b.dataset.projEdit)));
    document.querySelectorAll("[data-proj-del]").forEach((b) => b.onclick = async () => {
      if (!canDelete()) return toast("Delete permission disabled.", "err");
      const id = b.dataset.projDel;
      const p = state.projects.find((x) => x.id === id);
      if (!p || !confirm(`Permanently delete project "${p.title}"?`)) return;
      const delRes = await deleteCloudItem("projects", id);
      if (!delRes.ok) return toast(delRes.message || "Could not delete project.", "err");
      state.projects = state.projects.filter((x) => x.id !== id);
      writeJson(KEYS.projects, state.projects, true);
      logAudit("PROJECTS", "DELETE", `Deleted project "${p.title}"`);
      renderCurrentSection();
      toast("Project permanently deleted.");
    });
    if (window.lucide) lucide.createIcons();
  }

  function openProjectUpdatesModal(projectId, editUpdateId = null) {
    const p = state.projects.find((x) => x.id === projectId);
    if (!p) return;
    if (!Array.isArray(p.updates)) p.updates = [];
    const editingUpd = editUpdateId ? p.updates.find((u) => u.id === editUpdateId) : null;
    const stats = projectUpdatesStats(p);

    openModal(`Updates Log — ${p.title}`, `
      <div class="space-y-4">
        <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <div class="font-extrabold text-slate-900">${esc(p.clientName || "Internal")} • <span class="badge ${statusBadgeClass(p.stage)}">${esc(p.stage)}</span></div>
            <div class="text-[11px] text-slate-500 mt-1">Total: <strong>${stats.total}</strong> • Going: <strong class="text-blue-700">${stats.going}</strong> • Pending: <strong class="text-amber-700">${stats.pending}</strong> • Completed: <strong class="text-emerald-700">${stats.completed}</strong></div>
          </div>
          <button type="button" id="proj-upd-pdf-btn" class="btn-secondary !py-1.5 !px-3 !text-[11px]"><i data-lucide="file-text" class="w-3.5 h-3.5 text-rose-600"></i><span>Updates PDF</span></button>
        </div>

        <form id="proj-upd-form" class="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3">
          <div class="text-xs font-extrabold text-blue-900">${editingUpd ? "Edit Update Entry" : "+ Add New Client / Post-Delivery Update"}</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label class="block text-[11px] font-bold mb-1">Update Heading / Request *</label><input name="title" required class="input-admin" value="${esc(editingUpd?.title || "")}" placeholder="e.g. Change hero banner & add WhatsApp button"></div>
            <div><label class="block text-[11px] font-bold mb-1">Status</label>
              <select name="status" class="input-admin">
                ${["Pending", "Going", "Completed"].map((s) => `<option value="${s}" ${(editingUpd?.status || "Pending") === s ? "selected" : ""}>${s}</option>`).join("")}
              </select>
            </div>
            <div><label class="block text-[11px] font-bold mb-1">Date &amp; Time</label><input name="requestedAt" type="datetime-local" class="input-admin" value="${esc(toLocalDateTimeInput(editingUpd?.requestedAt || nowIso()))}"></div>
            <div><label class="block text-[11px] font-bold mb-1">Requested By / Assigned To</label><input name="assignedTo" class="input-admin" value="${esc(editingUpd?.assignedTo || "")}" placeholder="e.g. Client / Rahul"></div>
          </div>
          <div><label class="block text-[11px] font-bold mb-1">Reference / Preview Link (Optional)</label><input name="link" class="input-admin" value="${esc(editingUpd?.link || "")}" placeholder="https://..."></div>
          <div><label class="block text-[11px] font-bold mb-1">Details / Notes</label><textarea name="details" rows="2" class="input-admin" placeholder="Write exact update details requested by client...">${esc(editingUpd?.details || "")}</textarea></div>
          <div class="flex justify-end gap-2">
            ${editingUpd ? `<button type="button" id="proj-upd-cancel-edit" class="btn-secondary !py-1.5 !px-3 !text-xs">Cancel Edit</button>` : ""}
            <button type="submit" class="btn-primary !py-2 !px-4 !text-xs">${editingUpd ? "Save Update" : "Add Update to Project"}</button>
          </div>
        </form>

        <div class="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
          ${stats.list.length ? stats.list.map((u) => `
            <div class="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0 flex-1">
                  <div class="font-extrabold text-sm text-slate-900">${esc(u.title)}</div>
                  <div class="text-[10.5px] font-mono text-slate-500 mt-0.5">${formatISTDay(u.requestedAt || u.createdAt)}${u.assignedTo ? ` • ${esc(u.assignedTo)}` : ""}</div>
                </div>
                <select class="input-admin !py-1 !px-2 !text-[10.5px] font-bold w-28" data-pu-status="${esc(u.id)}">
                  ${["Pending", "Going", "Completed"].map((s) => `<option value="${s}" ${(u.status || "Pending") === s ? "selected" : ""}>${s}</option>`).join("")}
                </select>
              </div>
              ${u.details ? `<p class="text-xs text-slate-600 leading-relaxed">${esc(u.details)}</p>` : ""}
              <div class="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                <div>
                  ${u.link ? `<a href="${esc(u.link)}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-blue-700 hover:underline">Open Link ↗</a>` : `<span class="text-[10px] text-slate-400">Logged by ${esc(u.addedBy || "Admin")}</span>`}
                </div>
                <div class="flex items-center gap-1.5">
                  <button type="button" class="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700" data-pu-edit="${esc(u.id)}" title="Edit"><i data-lucide="edit-3" class="w-3.5 h-3.5"></i></button>
                  ${canDelete() ? `<button type="button" class="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700" data-pu-del="${esc(u.id)}" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ""}
                </div>
              </div>
            </div>
          `).join("") : `<div class="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">No updates logged for this project yet. Add any post-delivery change request above!</div>`}
        </div>
      </div>
    `, (body) => {
      body.querySelector("#proj-upd-pdf-btn").onclick = () => exportProjectUpdatesPdf(p.id);
      const cancelEdit = body.querySelector("#proj-upd-cancel-edit");
      if (cancelEdit) cancelEdit.onclick = () => openProjectUpdatesModal(projectId, null);

      body.querySelector("#proj-upd-form").onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const dtRaw = String(fd.get("requestedAt") || "");
        const requestedIso = dtRaw ? new Date(dtRaw).toISOString() : nowIso();
        const nextList = [...p.updates];
        if (editingUpd) {
          const idx = nextList.findIndex((u) => u.id === editingUpd.id);
          if (idx !== -1) {
            nextList[idx] = {
              ...nextList[idx],
              title: String(fd.get("title")).trim(),
              status: String(fd.get("status") || "Pending"),
              requestedAt: requestedIso,
              assignedTo: String(fd.get("assignedTo") || "").trim(),
              link: String(fd.get("link") || "").trim(),
              details: String(fd.get("details") || "").trim(),
              updatedAt: nowIso()
            };
          }
        } else {
          nextList.unshift({
            id: uid("UPD"),
            title: String(fd.get("title")).trim(),
            status: String(fd.get("status") || "Pending"),
            requestedAt: requestedIso,
            assignedTo: String(fd.get("assignedTo") || "").trim(),
            link: String(fd.get("link") || "").trim(),
            details: String(fd.get("details") || "").trim(),
            addedBy: `${state.session.name} (${state.session.role})`,
            createdAt: nowIso(),
            updatedAt: nowIso()
          });
        }
        const updatedProject = { ...p, updates: nextList, updatedAt: nowIso() };
        const res = await upsertCloudItem("projects", updatedProject);
        if (!res.ok) return toast(res.message || "Could not save project update.", "err");
        Object.assign(p, updatedProject);
        writeJson(KEYS.projects, state.projects, true);
        logAudit("PROJECTS", editingUpd ? "UPDATE_LOG_EDIT" : "UPDATE_LOG_ADD", `${editingUpd ? "Edited" : "Added"} update "${fd.get("title")}" on "${p.title}"`);
        renderCurrentSection();
        openProjectUpdatesModal(projectId, null);
        toast(editingUpd ? "Project update saved." : "New project update added!");
      };

      body.querySelectorAll("[data-pu-status]").forEach((sel) => {
        sel.onchange = async () => {
          const uidVal = sel.dataset.puStatus;
          const prevList = p.updates;
          const nextList = prevList.map((u) => u.id === uidVal ? { ...u, status: sel.value, updatedAt: nowIso() } : u);
          const updatedProject = { ...p, updates: nextList, updatedAt: nowIso() };
          const res = await upsertCloudItem("projects", updatedProject);
          if (!res.ok) return toast(res.message || "Could not update status.", "err");
          Object.assign(p, updatedProject);
          writeJson(KEYS.projects, state.projects, true);
          logAudit("PROJECTS", "UPDATE_STATUS", `Changed update status to "${sel.value}" on "${p.title}"`);
          renderCurrentSection();
          openProjectUpdatesModal(projectId, null);
          toast("Update status saved.");
        };
      });

      body.querySelectorAll("[data-pu-edit]").forEach((btn) => {
        btn.onclick = () => openProjectUpdatesModal(projectId, btn.dataset.puEdit);
      });

      body.querySelectorAll("[data-pu-del]").forEach((btn) => {
        btn.onclick = async () => {
          if (!canDelete()) return toast("Delete permission disabled.", "err");
          if (!confirm("Delete this update entry from the project log?")) return;
          const nextList = p.updates.filter((u) => u.id !== btn.dataset.puDel);
          const updatedProject = { ...p, updates: nextList, updatedAt: nowIso() };
          const res = await upsertCloudItem("projects", updatedProject);
          if (!res.ok) return toast(res.message || "Could not delete update.", "err");
          Object.assign(p, updatedProject);
          writeJson(KEYS.projects, state.projects, true);
          logAudit("PROJECTS", "UPDATE_LOG_DELETE", `Deleted an update entry on "${p.title}"`);
          renderCurrentSection();
          openProjectUpdatesModal(projectId, null);
          toast("Update entry deleted.");
        };
      });
    });
  }

  function openProjectModal(existing = null) {
    const p = existing || {};
    openModal(existing ? "Edit Project" : "Add Engineering Project", `
      <form id="modal-proj-form" class="space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="block text-xs font-bold mb-1">Project Title *</label><input name="title" required class="input-admin" value="${esc(p.title || "")}" placeholder="Enter project title"></div>
          <div><label class="block text-xs font-bold mb-1">Client Name *</label><input name="clientName" required class="input-admin" value="${esc(p.clientName || "")}" placeholder="Enter client name"></div>
          <div><label class="block text-xs font-bold mb-1">Desk Stage</label>
            <select name="stage" class="input-admin">
              ${["UI/UX", "Frontend", "Backend", "QA", "Delivered", "On Hold"].map((s) => `<option value="${s}" ${(p.stage || "UI/UX") === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
          <div><label class="block text-xs font-bold mb-1">Progress (%)</label><input name="progress" type="number" min="0" max="100" class="input-admin" value="${esc(p.progress ?? 10)}"></div>
          <div><label class="block text-xs font-bold mb-1">Deadline</label><input name="deadline" type="date" class="input-admin" value="${esc(p.deadline || "")}"></div>
          <div><label class="block text-xs font-bold mb-1">Assigned Lead</label><input name="lead" class="input-admin" value="${esc(p.lead || "")}" placeholder="Enter assigned lead"></div>
          <div><label class="block text-xs font-bold mb-1">Staging / Live URL</label><input name="stagingUrl" class="input-admin" value="${esc(p.stagingUrl || "")}" placeholder="Enter staging URL"></div>
          <div><label class="block text-xs font-bold mb-1">GitHub Repo URL</label><input name="repoUrl" class="input-admin" value="${esc(p.repoUrl || "")}" placeholder="Enter repository URL"></div>
        </div>
        <div><label class="block text-xs font-bold mb-1">Notes</label><textarea name="notes" rows="2" class="input-admin" placeholder="Enter milestone notes">${esc(p.notes || "")}</textarea></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-secondary" id="m-cancel">Cancel</button>
          <button type="submit" class="btn-primary">${existing ? "Save Project" : "Create Project"}</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector("#m-cancel").onclick = closeModal;
      body.querySelector("#modal-proj-form").onsubmit = async (e) => {
        e.preventDefault();
        const obj = Object.fromEntries(new FormData(e.target).entries());
        obj.progress = Number(obj.progress) || 0;
        if (existing) {
          const updated = { ...existing, ...obj, id: existing.id, updates: Array.isArray(existing.updates) ? existing.updates : [], updatedAt: nowIso() };
          const res = await upsertCloudItem("projects", updated);
          if (!res.ok) return toast(res.message || "Could not update project.", "err");
          Object.assign(existing, updated);
          logAudit("PROJECTS", "UPDATE", `Updated project "${obj.title}" (${obj.stage}, ${obj.progress}%)`);
        } else {
          const item = { id: uid("PRJ"), ...obj, updates: [], createdAt: nowIso(), updatedAt: nowIso() };
          const res = await upsertCloudItem("projects", item);
          if (!res.ok) return toast(res.message || "Could not create project.", "err");
          state.projects.unshift(item);
          logAudit("PROJECTS", "CREATE", `Created project "${obj.title}" for ${obj.clientName}`);
        }
        writeJson(KEYS.projects, state.projects, true);
        closeModal();
        renderCurrentSection();
        toast(existing ? "Project updated & synced." : "Project saved & synced.");
      };
    });
  }

  // =========================================================
  // 5B. COMPANY PLANNING & VISION MODULE (AUTO + CUSTOM COLORS)
  // =========================================================
  function planSubStats(plan) {
    const subs = Array.isArray(plan.subHeadings) ? plan.subHeadings : [];
    const done = subs.filter((s) => s.status === "Completed").length;
    const going = subs.filter((s) => s.status === "Going").length;
    const pending = subs.filter((s) => (s.status || "Pending") === "Pending").length;
    const pct = subs.length > 0 ? Math.round((done / subs.length) * 100) : (plan.status === "Completed" ? 100 : plan.status === "Going" ? 50 : 0);
    return { subs, total: subs.length, done, going, pending, pct };
  }

  function renderPlanning() {
    const totalPlans = state.planning.length;
    const goingCount = state.planning.filter((p) => p.status === "Going").length;
    const pendingCount = state.planning.filter((p) => (p.status || "Pending") === "Pending").length;
    const doneCount = state.planning.filter((p) => p.status === "Completed").length;

    $("planning-summary-strip").innerHTML = [
      ["Total Plans & Vision", String(totalPlans), "text-slate-900"],
      ["Going (Active)", String(goingCount), "text-blue-700"],
      ["Pending", String(pendingCount), "text-amber-700"],
      ["Completed", String(doneCount), "text-emerald-700"]
    ].map(([lbl, val, cls]) => `
      <div class="glass-card-admin p-4">
        <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">${lbl}</div>
        <div class="text-xl font-extrabold ${cls} mt-1">${val}</div>
      </div>
    `).join("");

    const q = ($("plan-search")?.value || "").trim().toLowerCase();
    const st = $("plan-filter-status")?.value || "all";
    const cat = $("plan-filter-cat")?.value || "all";

    const filtered = state.planning.filter((p) => {
      if (st !== "all" && (p.status || "Pending") !== st) return false;
      if (cat !== "all" && p.category !== cat) return false;
      if (!q) return true;
      const subText = (Array.isArray(p.subHeadings) ? p.subHeadings : []).map((s) => `${s.title || ""} ${s.details || ""}`).join(" ");
      return [p.heading, p.description, p.category, p.priority, p.owner, subText].some((v) => String(v || "").toLowerCase().includes(q));
    });

    $("planning-grid").innerHTML = filtered.length
      ? filtered.map((p) => {
        const color = p.color || "#2563eb";
        const stats = planSubStats(p);
        return `
        <div class="glass-card-admin p-5 space-y-3 flex flex-col justify-between overflow-hidden relative" style="border-color:${hexToRgba(color, 0.35)}; background: linear-gradient(180deg, ${hexToRgba(color, 0.08)} 0%, rgba(255,255,255,0.88) 38%);">
          <div style="position:absolute;top:0;left:0;right:0;height:5px;background:${esc(color)};"></div>
          <div class="space-y-2.5 pt-1">
            <div class="flex items-start justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="badge" style="background:${hexToRgba(color, 0.14)};color:${esc(color)};border:1px solid ${hexToRgba(color, 0.3)};">${esc(p.category || "Vision")}</span>
                <span class="badge bg-white/90 text-slate-700 border border-slate-200">${esc(p.priority || "Medium")}</span>
              </div>
              <select class="input-admin !py-1 !px-2 !text-[10.5px] font-bold w-28" data-plan-status="${esc(p.id)}">
                ${["Going", "Pending", "Completed"].map((s) => `<option value="${s}" ${(p.status || "Pending") === s ? "selected" : ""}>${s}</option>`).join("")}
              </select>
            </div>
            <div>
              <h4 class="text-base font-extrabold text-slate-900 leading-snug">${esc(p.heading)}</h4>
              ${p.description ? `<p class="text-xs text-slate-600 mt-1 leading-relaxed">${esc(p.description)}</p>` : ""}
              <div class="text-[10.5px] font-mono text-slate-500 mt-1.5">Target: ${formatISTDay(p.targetDate || p.createdAt)}</div>
            </div>

            <div>
              <div class="flex justify-between text-[10.5px] font-bold mb-1">
                <span>Sub-Headings (${stats.done}/${stats.total} Done)</span>
                <span style="color:${esc(color)}">${stats.pct}%</span>
              </div>
              <div class="h-2 rounded-full bg-slate-200/90 overflow-hidden">
                <div class="h-full rounded-full transition-all" style="width:${stats.pct}%;background:${esc(color)};"></div>
              </div>
            </div>

            <div class="space-y-1.5 pt-1">
              ${stats.subs.slice(0, 3).map((s) => `
                <div class="flex items-center justify-between gap-2 text-[11px] bg-white/85 rounded-lg px-2.5 py-1.5 border border-slate-200/80">
                  <span class="truncate font-semibold ${s.status === "Completed" ? "line-through text-slate-400" : "text-slate-800"}">${esc(s.title)}</span>
                  <span class="badge ${statusBadgeClass(s.status || "Pending")} !text-[9px] !py-0.5 !px-1.5 shrink-0">${esc(s.status || "Pending")}</span>
                </div>
              `).join("")}
              ${stats.total > 3 ? `<div class="text-[10.5px] font-bold text-slate-500 px-1">+${stats.total - 3} more sub-headings</div>` : ""}
              ${stats.total === 0 ? `<div class="text-[10.5px] text-slate-400 px-1">No sub-headings yet — click "Sub-Headings" to break down this plan.</div>` : ""}
            </div>
          </div>

          <div class="pt-3 border-t border-slate-200/80 flex items-center justify-between gap-2">
            <button class="px-2.5 py-1.5 rounded-lg text-white text-[11px] font-extrabold flex items-center gap-1 shadow-xs" style="background:${esc(color)};" data-plan-subs="${esc(p.id)}">
              <i data-lucide="list-tree" class="w-3.5 h-3.5"></i>
              <span>Sub-Headings (${stats.total})</span>
            </button>
            <div class="flex items-center gap-1.5">
              <button class="p-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700" data-plan-edit="${esc(p.id)}" title="Edit Plan & Color"><i data-lucide="edit-3" class="w-3.5 h-3.5"></i></button>
              ${canDelete() ? `<button class="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700" data-plan-del="${esc(p.id)}" title="Delete Plan"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ""}
            </div>
          </div>
        </div>
      `;
      }).join("")
      : `<div class="col-span-full glass-card-admin p-10 text-center text-slate-400 text-xs">No company plans or vision targets yet. Click "+ New Plan" to create your first roadmap heading with color &amp; sub-headings!</div>`;

    document.querySelectorAll("[data-plan-status]").forEach((sel) => {
      sel.onchange = async () => {
        const plan = state.planning.find((x) => x.id === sel.dataset.planStatus);
        if (!plan) return;
        const prev = plan.status;
        const updated = { ...plan, status: sel.value, updatedAt: nowIso() };
        const res = await upsertCloudItem("planning", updated);
        if (!res.ok) {
          sel.value = prev;
          return toast(res.message || "Could not update plan status.", "err");
        }
        Object.assign(plan, updated);
        writeJson(KEYS.planning, state.planning, true);
        logAudit("PLANNING", "STATUS", `Changed plan "${plan.heading}" status to ${sel.value}`);
        renderCurrentSection();
        toast("Plan status updated.");
      };
    });
    document.querySelectorAll("[data-plan-subs]").forEach((b) => b.onclick = () => openPlanSubHeadingsModal(b.dataset.planSubs));
    document.querySelectorAll("[data-plan-edit]").forEach((b) => b.onclick = () => openPlanModal(state.planning.find((x) => x.id === b.dataset.planEdit)));
    document.querySelectorAll("[data-plan-del]").forEach((b) => b.onclick = async () => {
      if (!canDelete()) return toast("Delete permission disabled.", "err");
      const id = b.dataset.planDel;
      const plan = state.planning.find((x) => x.id === id);
      if (!plan || !confirm(`Permanently delete plan "${plan.heading}"?`)) return;
      const delRes = await deleteCloudItem("planning", id);
      if (!delRes.ok) return toast(delRes.message || "Could not delete plan.", "err");
      state.planning = state.planning.filter((x) => x.id !== id);
      writeJson(KEYS.planning, state.planning, true);
      logAudit("PLANNING", "DELETE", `Deleted plan "${plan.heading}"`);
      renderCurrentSection();
      toast("Plan deleted permanently.");
    });
    if (window.lucide) lucide.createIcons();
  }

  function openPlanModal(existing = null) {
    const p = existing || {};
    const initialColor = p.color || nextPlanColor();
    openModal(existing ? "Edit Plan & Vision" : "Create New Plan / Target", `
      <form id="modal-plan-form" class="space-y-3">
        <div><label class="block text-xs font-bold mb-1">Main Plan Heading / Vision *</label><input name="heading" required class="input-admin" value="${esc(p.heading || "")}" placeholder="e.g. Reach 50 Active SaaS Clients in 2027"></div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="block text-xs font-bold mb-1">Category</label>
            <select name="category" class="input-admin">
              ${["Vision", "Target", "Product", "Marketing", "Hiring", "Sales", "Operations"].map((c) => `<option value="${c}" ${(p.category || "Vision") === c ? "selected" : ""}>${c}</option>`).join("")}
            </select>
          </div>
          <div><label class="block text-xs font-bold mb-1">Status</label>
            <select name="status" class="input-admin">
              ${["Going", "Pending", "Completed"].map((s) => `<option value="${s}" ${(p.status || "Pending") === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
          <div><label class="block text-xs font-bold mb-1">Priority</label>
            <select name="priority" class="input-admin">
              ${["High", "Medium", "Low"].map((pr) => `<option value="${pr}" ${(p.priority || "High") === pr ? "selected" : ""}>${pr}</option>`).join("")}
            </select>
          </div>
          <div><label class="block text-xs font-bold mb-1">Target Date &amp; Time</label><input name="targetDate" type="datetime-local" class="input-admin" value="${esc(toLocalDateTimeInput(p.targetDate || nowIso()))}"></div>
        </div>
        <div>
          <label class="block text-xs font-bold mb-1.5">Plan Card Color (Auto-assigned or Customize)</label>
          <div class="flex flex-wrap items-center gap-2">
            ${PLAN_COLORS.map((c) => `
              <button type="button" class="w-7 h-7 rounded-full border-2 border-white shadow-sm transition-transform hover:scale-110" style="background:${c.hex};" data-color-swatch="${c.hex}" title="${c.name}"></button>
            `).join("")}
            <input type="color" name="color" id="plan-color-input" value="${esc(initialColor)}" class="w-9 h-8 rounded-lg border border-slate-200 cursor-pointer bg-white p-0.5">
            <button type="button" id="plan-auto-color-btn" class="btn-secondary !py-1 !px-2.5 !text-[11px]">Auto Color</button>
          </div>
        </div>
        <div><label class="block text-xs font-bold mb-1">Owner / Responsible Lead</label><input name="owner" class="input-admin" value="${esc(p.owner || "")}" placeholder="e.g. Leadership Team"></div>
        <div><label class="block text-xs font-bold mb-1">Plan Description / Vision Notes</label><textarea name="description" rows="2" class="input-admin" placeholder="Describe the goal, KPIs, or expected outcome...">${esc(p.description || "")}</textarea></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-secondary" id="m-cancel">Cancel</button>
          <button type="submit" class="btn-primary">${existing ? "Save Plan" : "Create Plan"}</button>
        </div>
      </form>
    `, (body) => {
      const colorInp = body.querySelector("#plan-color-input");
      body.querySelectorAll("[data-color-swatch]").forEach((btn) => {
        btn.onclick = () => { colorInp.value = btn.dataset.colorSwatch; };
      });
      body.querySelector("#plan-auto-color-btn").onclick = () => {
        colorInp.value = PLAN_COLORS[Math.floor(Math.random() * PLAN_COLORS.length)].hex;
      };
      body.querySelector("#m-cancel").onclick = closeModal;
      body.querySelector("#modal-plan-form").onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const dtRaw = String(fd.get("targetDate") || "");
        const obj = {
          heading: String(fd.get("heading")).trim(),
          category: String(fd.get("category")),
          status: String(fd.get("status")),
          priority: String(fd.get("priority")),
          targetDate: dtRaw ? new Date(dtRaw).toISOString() : nowIso(),
          color: String(fd.get("color") || initialColor),
          owner: String(fd.get("owner") || "").trim(),
          description: String(fd.get("description") || "").trim()
        };
        if (existing) {
          const updated = { ...existing, ...obj, id: existing.id, subHeadings: Array.isArray(existing.subHeadings) ? existing.subHeadings : [], updatedAt: nowIso() };
          const res = await upsertCloudItem("planning", updated);
          if (!res.ok) return toast(res.message || "Could not update plan.", "err");
          Object.assign(existing, updated);
          logAudit("PLANNING", "UPDATE", `Updated plan "${obj.heading}" (${obj.status})`);
        } else {
          const item = { id: uid("PLN"), ...obj, subHeadings: [], createdAt: nowIso(), updatedAt: nowIso() };
          const res = await upsertCloudItem("planning", item);
          if (!res.ok) return toast(res.message || "Could not create plan.", "err");
          state.planning.unshift(item);
          logAudit("PLANNING", "CREATE", `Created plan "${obj.heading}" (${obj.category}, ${obj.status})`);
        }
        writeJson(KEYS.planning, state.planning, true);
        closeModal();
        renderCurrentSection();
        toast(existing ? "Plan updated & synced." : "Plan created with custom color!");
      };
    });
  }

  function openPlanSubHeadingsModal(planId, editSubId = null) {
    const plan = state.planning.find((x) => x.id === planId);
    if (!plan) return;
    if (!Array.isArray(plan.subHeadings)) plan.subHeadings = [];
    const color = plan.color || "#2563eb";
    const stats = planSubStats(plan);
    const editingSub = editSubId ? plan.subHeadings.find((s) => s.id === editSubId) : null;

    openModal(`Sub-Headings — ${plan.heading}`, `
      <div class="space-y-4">
        <div class="p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs" style="background:${hexToRgba(color, 0.08)};border-color:${hexToRgba(color, 0.3)};">
          <div>
            <div class="font-extrabold text-slate-900">${esc(plan.category)} • <span class="badge ${statusBadgeClass(plan.status || "Pending")}">${esc(plan.status || "Pending")}</span></div>
            <div class="text-[11px] text-slate-600 mt-1">Completed: <strong>${stats.done}/${stats.total} (${stats.pct}%)</strong> • Going: <strong>${stats.going}</strong> • Pending: <strong>${stats.pending}</strong></div>
          </div>
          <div class="text-[10.5px] font-mono text-slate-500">Target: ${formatISTDay(plan.targetDate || plan.createdAt)}</div>
        </div>

        <form id="plan-sub-form" class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
          <div class="text-xs font-extrabold text-slate-900">${editingSub ? "Edit Sub-Heading" : "+ Add Sub-Heading / Action Step"}</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label class="block text-[11px] font-bold mb-1">Sub-Heading Title *</label><input name="title" required class="input-admin" value="${esc(editingSub?.title || "")}" placeholder="e.g. Launch LinkedIn outreach campaign"></div>
            <div><label class="block text-[11px] font-bold mb-1">Status</label>
              <select name="status" class="input-admin">
                ${["Pending", "Going", "Completed"].map((s) => `<option value="${s}" ${(editingSub?.status || "Pending") === s ? "selected" : ""}>${s}</option>`).join("")}
              </select>
            </div>
            <div class="sm:col-span-2"><label class="block text-[11px] font-bold mb-1">Target Date &amp; Time</label><input name="dueDate" type="datetime-local" class="input-admin" value="${esc(toLocalDateTimeInput(editingSub?.dueDate || plan.targetDate || nowIso()))}"></div>
          </div>
          <div><label class="block text-[11px] font-bold mb-1">Details / Notes</label><textarea name="details" rows="2" class="input-admin" placeholder="Optional details, milestone notes, or responsible member...">${esc(editingSub?.details || "")}</textarea></div>
          <div class="flex justify-end gap-2">
            ${editingSub ? `<button type="button" id="plan-sub-cancel-edit" class="btn-secondary !py-1.5 !px-3 !text-xs">Cancel Edit</button>` : ""}
            <button type="submit" class="btn-primary !py-2 !px-4 !text-xs" style="background:${esc(color)};">${editingSub ? "Save Sub-Heading" : "Add Sub-Heading"}</button>
          </div>
        </form>

        <div class="space-y-2 max-h-[320px] overflow-y-auto pr-1">
          ${stats.subs.length ? stats.subs.map((s) => `
            <div class="p-3 rounded-xl bg-white border border-slate-200 space-y-1.5">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0 flex-1">
                  <div class="font-extrabold text-sm ${s.status === "Completed" ? "line-through text-slate-400" : "text-slate-900"}">${esc(s.title)}</div>
                  <div class="text-[10.5px] font-mono text-slate-500 mt-0.5">${formatISTDay(s.dueDate || s.createdAt)}</div>
                </div>
                <select class="input-admin !py-1 !px-2 !text-[10.5px] font-bold w-28" data-ps-status="${esc(s.id)}">
                  ${["Pending", "Going", "Completed"].map((st) => `<option value="${st}" ${(s.status || "Pending") === st ? "selected" : ""}>${st}</option>`).join("")}
                </select>
              </div>
              ${s.details ? `<p class="text-xs text-slate-600">${esc(s.details)}</p>` : ""}
              <div class="flex justify-end gap-1.5 pt-1">
                <button type="button" class="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700" data-ps-edit="${esc(s.id)}" title="Edit"><i data-lucide="edit-3" class="w-3.5 h-3.5"></i></button>
                ${canDelete() ? `<button type="button" class="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700" data-ps-del="${esc(s.id)}" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ""}
              </div>
            </div>
          `).join("") : `<div class="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">No sub-headings added yet. Break this plan into steps above!</div>`}
        </div>
      </div>
    `, (body) => {
      const cancelBtn = body.querySelector("#plan-sub-cancel-edit");
      if (cancelBtn) cancelBtn.onclick = () => openPlanSubHeadingsModal(planId, null);

      body.querySelector("#plan-sub-form").onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const dtRaw = String(fd.get("dueDate") || "");
        const dueIso = dtRaw ? new Date(dtRaw).toISOString() : nowIso();
        const nextSubs = [...plan.subHeadings];
        if (editingSub) {
          const idx = nextSubs.findIndex((s) => s.id === editingSub.id);
          if (idx !== -1) {
            nextSubs[idx] = {
              ...nextSubs[idx],
              title: String(fd.get("title")).trim(),
              status: String(fd.get("status") || "Pending"),
              dueDate: dueIso,
              details: String(fd.get("details") || "").trim(),
              updatedAt: nowIso()
            };
          }
        } else {
          nextSubs.push({
            id: uid("SUB"),
            title: String(fd.get("title")).trim(),
            status: String(fd.get("status") || "Pending"),
            dueDate: dueIso,
            details: String(fd.get("details") || "").trim(),
            createdAt: nowIso(),
            updatedAt: nowIso()
          });
        }
        const updatedPlan = { ...plan, subHeadings: nextSubs, updatedAt: nowIso() };
        const res = await upsertCloudItem("planning", updatedPlan);
        if (!res.ok) return toast(res.message || "Could not save sub-heading.", "err");
        Object.assign(plan, updatedPlan);
        writeJson(KEYS.planning, state.planning, true);
        logAudit("PLANNING", editingSub ? "SUB_UPDATE" : "SUB_ADD", `${editingSub ? "Updated" : "Added"} sub-heading "${fd.get("title")}" under "${plan.heading}"`);
        renderCurrentSection();
        openPlanSubHeadingsModal(planId, null);
        toast(editingSub ? "Sub-heading updated." : "Sub-heading added!");
      };

      body.querySelectorAll("[data-ps-status]").forEach((sel) => {
        sel.onchange = async () => {
          const nextSubs = plan.subHeadings.map((s) => s.id === sel.dataset.psStatus ? { ...s, status: sel.value, updatedAt: nowIso() } : s);
          const updatedPlan = { ...plan, subHeadings: nextSubs, updatedAt: nowIso() };
          const res = await upsertCloudItem("planning", updatedPlan);
          if (!res.ok) return toast(res.message || "Could not update status.", "err");
          Object.assign(plan, updatedPlan);
          writeJson(KEYS.planning, state.planning, true);
          logAudit("PLANNING", "SUB_STATUS", `Updated sub-heading status to "${sel.value}" under "${plan.heading}"`);
          renderCurrentSection();
          openPlanSubHeadingsModal(planId, null);
          toast("Sub-heading status updated.");
        };
      });

      body.querySelectorAll("[data-ps-edit]").forEach((b) => b.onclick = () => openPlanSubHeadingsModal(planId, b.dataset.psEdit));
      body.querySelectorAll("[data-ps-del]").forEach((b) => b.onclick = async () => {
        if (!canDelete()) return toast("Delete permission disabled.", "err");
        if (!confirm("Delete this sub-heading?")) return;
        const nextSubs = plan.subHeadings.filter((s) => s.id !== b.dataset.psDel);
        const updatedPlan = { ...plan, subHeadings: nextSubs, updatedAt: nowIso() };
        const res = await upsertCloudItem("planning", updatedPlan);
        if (!res.ok) return toast(res.message || "Could not delete sub-heading.", "err");
        Object.assign(plan, updatedPlan);
        writeJson(KEYS.planning, state.planning, true);
        logAudit("PLANNING", "SUB_DELETE", `Deleted sub-heading under "${plan.heading}"`);
        renderCurrentSection();
        openPlanSubHeadingsModal(planId, null);
        toast("Sub-heading deleted.");
      });
    });
  }

  // =========================================================
  // 6. MEMBERS MODULE (WITH RESUME UPLOAD & DOWNLOAD)
  // =========================================================
  function renderMembers() {
    const q = ($("member-search")?.value || "").trim().toLowerCase();
    const desk = $("member-filter-desk")?.value || "all";

    const filtered = state.members.filter((mb) => {
      if (desk !== "all" && mb.desk !== desk) return false;
      if (!q) return true;
      return [mb.name, mb.role, mb.desk, mb.email, mb.phone, mb.skills].some((v) => String(v || "").toLowerCase().includes(q));
    });

    $("members-grid").innerHTML = filtered.length
      ? filtered.map((mb) => {
        const initials = (mb.name || "TM").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
        return `
        <div class="glass-card-admin p-5 space-y-3 flex flex-col justify-between">
          <div class="space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-3 min-w-0">
                <div class="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white font-extrabold text-sm flex items-center justify-center shrink-0">${esc(initials)}</div>
                <div class="min-w-0">
                  <h4 class="text-sm font-extrabold text-slate-900 truncate">${esc(mb.name)}</h4>
                  <p class="text-[11px] font-bold text-indigo-700 truncate">${esc(mb.role)}</p>
                </div>
              </div>
              <span class="badge ${statusBadgeClass(mb.status)}">${esc(mb.status || "Active")}</span>
            </div>
            <div class="text-xs text-slate-600 space-y-1">
              <div><strong>Desk:</strong> ${esc(mb.desk)}</div>
              <div><strong>Phone:</strong> ${esc(mb.phone)}</div>
              <div><strong>Email:</strong> ${esc(mb.email || "-")}</div>
              <div><strong>Joined:</strong> ${esc(mb.joinDate || "-")} ${mb.stipend ? `• <strong>${money(mb.stipend)}/mo</strong>` : ""}</div>
              ${mb.skills ? `<div class="pt-1 flex flex-wrap gap-1">${mb.skills.split(",").map((s) => `<span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">${esc(s.trim())}</span>`).join("")}</div>` : ""}
            </div>
            <div class="p-2.5 rounded-xl bg-blue-50/75 border border-blue-200/70 flex items-center justify-between gap-2 text-xs">
              <div class="truncate min-w-0">
                <div class="font-bold text-blue-900 truncate">${mb.resumeMeta ? esc(mb.resumeMeta.name) : "No Resume Uploaded"}</div>
                ${mb.resumeMeta ? `<div class="text-[10px] text-blue-700">${(mb.resumeMeta.size / 1024).toFixed(1)} KB • ${formatIST(mb.resumeMeta.uploadedAt)}</div>` : ""}
              </div>
              ${mb.resumeMeta ? `<button class="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[10.5px] font-bold shrink-0" data-resume-dl="${esc(mb.id)}">Download</button>` : ""}
            </div>
          </div>
          <div class="pt-3 border-t border-slate-200/80 flex items-center justify-between">
            <span class="text-[10px] font-mono text-slate-400">Added ${formatIST(mb.createdAt)}</span>
            <div class="flex items-center gap-1.5">
              <button class="p-1.5 rounded-lg bg-slate-100 text-slate-700" data-mb-edit="${esc(mb.id)}"><i data-lucide="edit-3" class="w-3.5 h-3.5"></i></button>
              ${canDelete() ? `<button class="p-1.5 rounded-lg bg-rose-50 text-rose-700" data-mb-del="${esc(mb.id)}"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ""}
            </div>
          </div>
        </div>`;
      }).join("")
      : `<div class="col-span-full glass-card-admin p-10 text-center text-slate-400 text-xs">No team members added yet. Click "+ Add Member" to build your startup directory with resume uploads.</div>`;

    document.querySelectorAll("[data-resume-dl]").forEach((b) => b.onclick = async () => {
      const mb = state.members.find((x) => x.id === b.dataset.resumeDl);
      const resumeKey = (mb && mb.resumeMeta && mb.resumeMeta.resumeKey) || b.dataset.resumeDl;
      const rec = await getResumeFile(resumeKey);
      if (!rec) return toast("Resume file not found in cloud vault.", "warn");
      const a = document.createElement("a");
      a.href = rec.dataUrl;
      a.download = rec.name;
      a.click();
    });
    document.querySelectorAll("[data-mb-edit]").forEach((b) => b.onclick = () => openMemberModal(state.members.find((x) => x.id === b.dataset.mbEdit)));
    document.querySelectorAll("[data-mb-del]").forEach((b) => b.onclick = async () => {
      if (!canDelete()) return toast("Delete permission disabled.", "err");
      const id = b.dataset.mbDel;
      const mb = state.members.find((x) => x.id === id);
      if (!mb || !confirm(`Permanently remove member "${mb.name}"?`)) return;
      const delRes = await deleteCloudItem("members", id);
      if (!delRes.ok) return toast(delRes.message || "Could not remove member.", "err");
      state.members = state.members.filter((x) => x.id !== id);
      writeJson(KEYS.members, state.members, true);
      await deleteResumeFile(id);
      logAudit("MEMBERS", "DELETE", `Removed team member "${mb.name}" (${mb.role})`);
      renderCurrentSection();
      toast("Member permanently removed.");
    });
    if (window.lucide) lucide.createIcons();
  }

  function openMemberModal(existing = null) {
    const m = existing || {};
    openModal(existing ? "Edit Team Member" : "Add Startup Team Member", `
      <form id="modal-mb-form" class="space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="block text-xs font-bold mb-1">Full Name *</label><input name="name" required class="input-admin" value="${esc(m.name || "")}" placeholder="Enter full name"></div>
          <div><label class="block text-xs font-bold mb-1">Designation / Role *</label><input name="role" required class="input-admin" value="${esc(m.role || "")}" placeholder="Enter role title"></div>
          <div><label class="block text-xs font-bold mb-1">Department / Desk</label>
            <select name="desk" class="input-admin">
              ${["UI/UX Design", "Frontend", "Backend / API", "QA & Testing", "Sales & Client", "Operations"].map((d) => `<option value="${d}" ${(m.desk || "Frontend") === d ? "selected" : ""}>${d}</option>`).join("")}
            </select>
          </div>
          <div><label class="block text-xs font-bold mb-1">Status</label>
            <select name="status" class="input-admin">
              ${["Active", "Remote", "Intern", "Part-Time", "On Leave"].map((s) => `<option value="${s}" ${(m.status || "Active") === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
          <div><label class="block text-xs font-bold mb-1">Phone Number *</label><input name="phone" required class="input-admin" value="${esc(m.phone || "")}" placeholder="Enter phone number"></div>
          <div><label class="block text-xs font-bold mb-1">Email Address</label><input name="email" type="email" class="input-admin" value="${esc(m.email || "")}" placeholder="Enter email"></div>
          <div><label class="block text-xs font-bold mb-1">Join Date</label><input name="joinDate" type="date" class="input-admin" value="${esc(m.joinDate || dateOnly())}"></div>
          <div><label class="block text-xs font-bold mb-1">Monthly Stipend / Salary (₹)</label><input name="stipend" type="number" min="0" class="input-admin" value="${esc(m.stipend || "")}" placeholder="Enter amount"></div>
        </div>
        <div><label class="block text-xs font-bold mb-1">Key Skills (comma separated)</label><input name="skills" class="input-admin" value="${esc(m.skills || "")}" placeholder="Enter skills"></div>
        <div>
          <label class="block text-xs font-bold mb-1">Upload Resume (PDF, DOC, DOCX)</label>
          <input type="file" name="resume" accept=".pdf,.doc,.docx" class="input-admin !p-2">
          ${m.resumeMeta ? `<p class="text-[11px] text-emerald-700 mt-1">Current file: ${esc(m.resumeMeta.name)}</p>` : ""}
        </div>
        <div><label class="block text-xs font-bold mb-1">Notes</label><textarea name="notes" rows="2" class="input-admin" placeholder="Enter member notes">${esc(m.notes || "")}</textarea></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-secondary" id="m-cancel">Cancel</button>
          <button type="submit" class="btn-primary">${existing ? "Save Member" : "Add Member"}</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector("#m-cancel").onclick = closeModal;
      body.querySelector("#modal-mb-form").onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const file = fd.get("resume");
        const memberId = existing ? existing.id : uid("MB");
        let resumeMeta = existing ? existing.resumeMeta || null : null;
        if (file && file.size > 0) {
          resumeMeta = await saveResumeFile(memberId, file);
        }
        const obj = {
          name: fd.get("name"), role: fd.get("role"), desk: fd.get("desk"),
          status: fd.get("status"), phone: fd.get("phone"), email: fd.get("email"),
          joinDate: fd.get("joinDate"), stipend: Number(fd.get("stipend")) || 0,
          skills: fd.get("skills"), notes: fd.get("notes"), resumeMeta
        };
        if (existing) {
          const updated = { ...existing, ...obj, id: existing.id, updatedAt: nowIso() };
          const res = await upsertCloudItem("members", updated);
          if (!res.ok) return toast(res.message || "Could not update member.", "err");
          Object.assign(existing, updated);
          logAudit("MEMBERS", "UPDATE", `Updated member "${obj.name}" (${obj.role})`);
        } else {
          const item = { id: memberId, ...obj, createdAt: nowIso(), updatedAt: nowIso() };
          const res = await upsertCloudItem("members", item);
          if (!res.ok) return toast(res.message || "Could not add member.", "err");
          state.members.unshift(item);
          logAudit("MEMBERS", "CREATE", `Added team member "${obj.name}" (${obj.role})${resumeMeta ? " with resume" : ""}`);
        }
        writeJson(KEYS.members, state.members, true);
        writeJson(KEYS.careers, state.careers, true);
        closeModal();
        renderCurrentSection();
        toast("Member saved & synced.");
      };
    });
  }

  // =========================================================
  // 6B. CAREERS & JOB APPLICATIONS MODULE (WITH RESUME VAULT)
  // =========================================================
  function renderCareers() {
    const total = state.careers.length;
    const newCnt = state.careers.filter((c) => (c.status || "New") === "New").length;
    const shortCnt = state.careers.filter((c) => ["Shortlisted", "Interview"].includes(c.status)).length;
    const hiredCnt = state.careers.filter((c) => c.status === "Hired").length;

    $("careers-summary-strip").innerHTML = [
      ["Total Applications", String(total), "text-slate-900"],
      ["New (Unread)", String(newCnt), "text-blue-700"],
      ["Shortlisted / Interview", String(shortCnt), "text-amber-700"],
      ["Hired", String(hiredCnt), "text-emerald-700"]
    ].map(([lbl, val, cls]) => `
      <div class="glass-card-admin p-4">
        <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">${lbl}</div>
        <div class="text-xl font-extrabold ${cls} mt-1">${val}</div>
      </div>
    `).join("");

    const q = ($("career-search")?.value || "").trim().toLowerCase();
    const st = $("career-filter-status")?.value || "all";

    const filtered = state.careers.filter((c) => {
      if (st !== "all" && (c.status || "New") !== st) return false;
      if (!q) return true;
      return [c.name, c.email, c.phone, c.role, c.city, c.skills, c.experience, c.message].some((v) => String(v || "").toLowerCase().includes(q));
    });

    $("careers-grid").innerHTML = filtered.length
      ? filtered.map((c) => {
        const initials = (c.name || "AP").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
        const waDigits = String(c.phone || "").replace(/\D/g, "");
        const waPhone = waDigits.length === 10 ? "91" + waDigits : waDigits;
        const rKey = (c.resumeMeta && c.resumeMeta.resumeKey) || `career:${c.id}`;
        return `
        <div class="glass-card-admin p-5 space-y-3 flex flex-col justify-between">
          <div class="space-y-2.5">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-3 min-w-0">
                <div class="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-600 text-white font-extrabold text-sm flex items-center justify-center shrink-0">${esc(initials)}</div>
                <div class="min-w-0">
                  <h4 class="text-sm font-extrabold text-slate-900 truncate">${esc(c.name)}</h4>
                  <p class="text-[11px] font-bold text-indigo-700 truncate">${esc(c.role)}</p>
                </div>
              </div>
              <select class="input-admin !py-1 !px-2 !text-[10.5px] font-bold w-28 shrink-0" data-cr-status="${esc(c.id)}">
                ${["New", "Reviewing", "Shortlisted", "Interview", "Hired", "Rejected"].map((s) => `<option value="${s}" ${(c.status || "New") === s ? "selected" : ""}>${s}</option>`).join("")}
              </select>
            </div>
            <div class="text-xs text-slate-600 space-y-1">
              <div><strong>Exp:</strong> ${esc(c.experience || "-")} • <strong>City:</strong> ${esc(c.city || "-")}</div>
              <div><strong>Phone:</strong> ${esc(c.phone)} • <strong>Email:</strong> ${esc(c.email)}</div>
              ${c.expectedComp ? `<div><strong>Expected:</strong> ${esc(c.expectedComp)}</div>` : ""}
              <div class="text-[10.5px] font-mono text-slate-500">Applied: ${formatISTDay(c.createdAt)}</div>
              ${c.skills ? `<div class="pt-1 flex flex-wrap gap-1">${c.skills.split(",").map((s) => `<span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">${esc(s.trim())}</span>`).join("")}</div>` : ""}
            </div>
            <div class="p-2.5 rounded-xl bg-emerald-50/75 border border-emerald-200/80 flex items-center justify-between gap-2 text-xs">
              <div class="truncate min-w-0">
                <div class="font-bold text-emerald-900 truncate">${c.resumeMeta ? esc(c.resumeMeta.name) : "No Resume Attached"}</div>
                ${c.resumeMeta ? `<div class="text-[10px] text-emerald-700">${(c.resumeMeta.size / 1024).toFixed(1)} KB • Cloud Vault</div>` : ""}
              </div>
              ${c.resumeMeta ? `<button class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold shrink-0" data-cr-resume="${esc(rKey)}" data-cr-name="${esc(c.resumeMeta.name)}">Download</button>` : ""}
            </div>
          </div>
          <div class="pt-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              ${waPhone ? `<a href="https://wa.me/${waPhone}" target="_blank" rel="noopener noreferrer" class="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100" title="WhatsApp"><i data-lucide="message-circle" class="w-3.5 h-3.5"></i></a>` : ""}
              ${c.portfolio ? `<a href="${esc(c.portfolio)}" target="_blank" rel="noopener noreferrer" class="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-[10.5px] font-bold">Portfolio ↗</a>` : ""}
            </div>
            <div class="flex items-center gap-1.5">
              <button class="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10.5px] font-bold" data-cr-hire="${esc(c.id)}" title="Convert to Team Member">→ Member</button>
              <button class="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700" data-cr-view="${esc(c.id)}" title="Details & Notes"><i data-lucide="edit-3" class="w-3.5 h-3.5"></i></button>
              ${canDelete() ? `<button class="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700" data-cr-del="${esc(c.id)}" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ""}
            </div>
          </div>
        </div>`;
      }).join("")
      : `<div class="col-span-full glass-card-admin p-10 text-center text-slate-400 text-xs">No job applications yet. Share <a href="/careers" target="_blank" class="text-blue-700 underline font-bold">aetherovate.in/careers</a> to receive applications with resumes here automatically!</div>`;

    document.querySelectorAll("[data-cr-status]").forEach((sel) => {
      sel.onchange = async () => {
        const app = state.careers.find((x) => x.id === sel.dataset.crStatus);
        if (!app) return;
        const prev = app.status;
        const updated = { ...app, status: sel.value, updatedAt: nowIso() };
        const res = await upsertCloudItem("careers", updated);
        if (!res.ok) {
          sel.value = prev;
          return toast(res.message || "Could not update applicant status.", "err");
        }
        Object.assign(app, updated);
        writeJson(KEYS.careers, state.careers, true);
        logAudit("CAREERS", "STATUS", `Changed "${app.name}" (${app.role}) status to ${sel.value}`);
        renderCurrentSection();
        toast("Applicant status updated & synced.");
      };
    });

    document.querySelectorAll("[data-cr-resume]").forEach((b) => {
      b.onclick = async () => {
        toast("Fetching resume from cloud...", "ok");
        const rec = await getResumeFile(b.dataset.crResume);
        if (!rec || !rec.dataUrl) return toast("Resume file not found in cloud vault.", "warn");
        const a = document.createElement("a");
        a.href = rec.dataUrl;
        a.download = b.dataset.crName || rec.name || "resume.pdf";
        a.click();
      };
    });

    document.querySelectorAll("[data-cr-view]").forEach((b) => {
      b.onclick = () => openCareerModal(state.careers.find((x) => x.id === b.dataset.crView));
    });

    document.querySelectorAll("[data-cr-hire]").forEach((b) => {
      b.onclick = () => convertApplicantToMember(b.dataset.crHire);
    });

    document.querySelectorAll("[data-cr-del]").forEach((b) => {
      b.onclick = async () => {
        if (!canDelete()) return toast("Delete permission disabled.", "err");
        const id = b.dataset.crDel;
        const app = state.careers.find((x) => x.id === id);
        if (!app || !confirm(`Permanently delete application from "${app.name}"?`)) return;
        const delRes = await deleteCloudItem("careers", id);
        if (!delRes.ok) return toast(delRes.message || "Could not delete application.", "err");
        await deleteResumeFile(`career:${id}`);
        state.careers = state.careers.filter((x) => x.id !== id);
        writeJson(KEYS.careers, state.careers, true);
        logAudit("CAREERS", "DELETE", `Deleted application from "${app.name}" (${app.role})`);
        renderCurrentSection();
        toast("Application permanently deleted.");
      };
    });
    if (window.lucide) lucide.createIcons();
  }

  function openCareerModal(app) {
    if (!app) return;
    openModal(`Applicant — ${app.name}`, `
      <form id="career-edit-form" class="space-y-3">
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
          <div><strong>Role:</strong> ${esc(app.role)} • <strong>Experience:</strong> ${esc(app.experience || "-")}</div>
          <div><strong>Contact:</strong> ${esc(app.email)} • ${esc(app.phone)} • ${esc(app.city || "-")}</div>
          <div><strong>Applied:</strong> ${formatISTDay(app.createdAt)}</div>
          ${app.expectedComp ? `<div><strong>Expected:</strong> ${esc(app.expectedComp)}</div>` : ""}
          ${app.portfolio ? `<div><strong>Portfolio:</strong> <a href="${esc(app.portfolio)}" target="_blank" rel="noopener noreferrer" class="text-blue-700 font-bold hover:underline">${esc(app.portfolio)}</a></div>` : ""}
        </div>
        <div class="text-xs">
          <div class="font-bold text-slate-700 mb-1">Candidate Pitch / Cover Note</div>
          <div class="p-3 rounded-xl bg-white border border-slate-200 text-slate-700 leading-relaxed">${esc(app.message || "No message provided.")}</div>
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">Hiring Status</label>
          <select name="status" class="input-admin">
            ${["New", "Reviewing", "Shortlisted", "Interview", "Hired", "Rejected"].map((s) => `<option value="${s}" ${(app.status || "New") === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">Internal Interview / HR Notes</label>
          <textarea name="notes" rows="3" class="input-admin" placeholder="Add interview date, task score, feedback...">${esc(app.notes || "")}</textarea>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-secondary" id="m-cancel">Cancel</button>
          <button type="submit" class="btn-primary">Save Notes &amp; Status</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector("#m-cancel").onclick = closeModal;
      body.querySelector("#career-edit-form").onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const updated = { ...app, status: String(fd.get("status")), notes: String(fd.get("notes") || "").trim(), updatedAt: nowIso() };
        const res = await upsertCloudItem("careers", updated);
        if (!res.ok) return toast(res.message || "Could not update application.", "err");
        Object.assign(app, updated);
        writeJson(KEYS.careers, state.careers, true);
        logAudit("CAREERS", "UPDATE", `Updated notes/status for "${app.name}" (${updated.status})`);
        closeModal();
        renderCurrentSection();
        toast("Application updated & synced.");
      };
    });
  }

  async function convertApplicantToMember(appId) {
    const app = state.careers.find((x) => x.id === appId);
    if (!app) return;
    if (!confirm(`Mark "${app.name}" as Hired and add to Team Members?`)) return;
    const roleStr = String(app.role || "");
    const desk = /ui|ux|design/i.test(roleStr) ? "UI/UX Design"
      : /back|node|mongo|api/i.test(roleStr) ? "Backend / API"
      : /qa|test/i.test(roleStr) ? "QA & Testing"
      : /business|sales|bd/i.test(roleStr) ? "Sales & Client"
      : /front|react|next/i.test(roleStr) ? "Frontend" : "Operations";

    const updatedApp = { ...app, status: "Hired", updatedAt: nowIso() };
    const member = {
      id: uid("MB"),
      name: app.name,
      role: app.role,
      desk,
      status: /intern/i.test(app.experience) ? "Intern" : "Remote",
      phone: app.phone,
      email: app.email,
      joinDate: dateOnly(),
      stipend: 0,
      skills: app.skills || "",
      notes: `Hired from Careers Portal (${app.id}). ${app.notes || ""}`.trim(),
      resumeMeta: app.resumeMeta ? { ...app.resumeMeta } : null,
      createdAt: nowIso(),
      updatedAt: nowIso()
    };
    const mRes = await upsertCloudItem("members", member);
    if (!mRes.ok) return toast(mRes.message || "Could not add team member.", "err");
    await upsertCloudItem("careers", updatedApp);
    Object.assign(app, updatedApp);
    state.members.unshift(member);
    writeJson(KEYS.careers, state.careers, true);
    writeJson(KEYS.members, state.members, true);
    logAudit("CAREERS", "HIRE", `Hired "${app.name}" as ${app.role} and added to Team Members`);
    switchSection("members");
    toast(`🎉 ${app.name} added to Team Members with resume!`);
  }

  // =========================================================
  // 7. ADMINS & ROLES MODULE (OWNER PERMANENTLY LOCKED)
  // =========================================================
  function renderAdmins() {
    $("admins-grid").innerHTML = state.admins.map((a) => {
      const perms = Array.isArray(a.permissions) ? a.permissions : [];
      return `
      <div class="glass-card-admin p-5 space-y-3 border-2 ${a.locked ? "border-amber-300/90" : "border-white"}">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-11 h-11 rounded-xl ${a.locked ? "bg-gradient-to-br from-amber-500 to-orange-600" : "bg-gradient-to-br from-slate-800 to-indigo-700"} text-white flex items-center justify-center shrink-0">
              <i data-lucide="${a.locked ? "crown" : "shield"}" class="w-5 h-5"></i>
            </div>
            <div class="min-w-0">
              <h4 class="text-sm font-extrabold text-slate-900 truncate">${esc(a.name)}</h4>
              <p class="text-[11px] font-bold ${a.locked ? "text-amber-700" : "text-indigo-700"} truncate">${esc(a.role)}</p>
            </div>
          </div>
          ${a.locked
            ? `<span class="badge bg-amber-100 text-amber-800 border border-amber-300"><i data-lucide="lock" class="w-3 h-3"></i> LOCKED</span>`
            : `<div class="flex items-center gap-1.5 shrink-0">
                 <button class="btn-secondary !py-1.5 !px-2.5 !text-[11px]" data-adm-edit="${esc(a.id)}"><i data-lucide="edit-3" class="w-3.5 h-3.5 text-blue-600"></i> Edit</button>
                 ${canDelete() ? `<button class="btn-danger" data-adm-del="${esc(a.id)}"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i> Remove</button>` : ""}
               </div>`}
        </div>
        <div class="text-xs text-slate-600 space-y-1">
          <div><strong>Login Mode:</strong> Instant Email &amp; Password (Multi-Device)</div>
          <div><strong>Delete Permission:</strong> ${a.locked || a.canDelete ? `<span class="badge bg-emerald-100 text-emerald-800 border border-emerald-200">Delete Allowed</span>` : `<span class="badge bg-slate-100 text-slate-700 border border-slate-200">Delete Blocked</span>`}</div>
          <div><strong>Email Hash / Ref:</strong> <span class="font-mono text-[10.5px]">${esc(a.emailLabel || a.emailHash.slice(0, 14) + "…")}</span></div>
          <div><strong>Added:</strong> ${formatIST(a.createdAt)}</div>
        </div>
        <div class="pt-2 flex flex-wrap gap-1.5">
          ${perms.map((p) => `<span class="px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-bold uppercase">${esc(p)}</span>`).join("")}
        </div>
        ${a.locked ? `<div class="text-[10.5px] font-bold text-amber-800 bg-amber-50/90 border border-amber-200 rounded-lg px-3 py-2">Permanent Owner Account — cannot be modified, downgraded, or deleted.</div>` : ""}
      </div>`;
    }).join("");

    document.querySelectorAll("[data-adm-edit]").forEach((b) => {
      b.onclick = () => {
        const target = state.admins.find((x) => x.id === b.dataset.admEdit);
        if (!target || target.locked || target.isOwner) {
          return toast("Primary Owner account is permanently locked.", "err");
        }
        openAdminFormModal(target);
      };
    });

    document.querySelectorAll("[data-adm-del]").forEach((b) => {
      b.onclick = async () => {
        if (!canDelete()) return toast("Delete permission disabled.", "err");
        const id = b.dataset.admDel;
        const target = state.admins.find((x) => x.id === id);
        if (!target) return;
        if (target.locked || target.isOwner) {
          toast("Owner account is permanently locked.", "err");
          return;
        }
        if (!confirm(`Permanently delete admin "${target.name}" (${target.role})?`)) return;
        state.syncVersion += 1;
        state.inFlightWrites += 1;
        state.lastWriteAt = Date.now();
        try {
          const res = await fetch("/api/store", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${state.session.sessionToken}`
            },
            body: JSON.stringify({ action: "delete_admin", id })
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json.ok) {
            toast(json.message || "Could not remove admin.", "err");
            return;
          }
          state.admins = Array.isArray(json.admins) ? json.admins : state.admins.filter((x) => x.id !== id);
        } catch {
          toast("Network error deleting admin.", "err");
          return;
        } finally {
          state.inFlightWrites = Math.max(0, state.inFlightWrites - 1);
          state.lastWriteAt = Date.now();
        }
        writeJson(KEYS.admins, state.admins, true);
        logAudit("ADMINS", "DELETE", `Removed admin "${target.name}" (${target.role})`);
        renderCurrentSection();
        toast("Admin account permanently removed across all devices.");
      };
    });
    if (window.lucide) lucide.createIcons();
  }

  function openAddAdminModal() {
    openAdminFormModal(null);
  }

  function openAdminFormModal(existing = null) {
    const a = existing || {};
    const editing = Boolean(existing);
    const presetRoles = ["Project Manager", "Finance Manager", "HR / Team Lead", "Sales / Leads Manager", "Developer Admin"];
    const isPreset = editing && presetRoles.includes(a.role);
    const currentPerms = Array.isArray(a.permissions) ? a.permissions : PERMISSION_LIST.filter((p) => p.id !== "admins").map((p) => p.id);

    openModal(editing ? `Edit Admin — ${a.name}` : "Add New Admin & Role", `
      <form id="modal-adm-form" class="space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="block text-xs font-bold mb-1">Full Name *</label><input name="name" required class="input-admin" value="${esc(a.name || "")}" placeholder="Enter full name"></div>
          <div><label class="block text-xs font-bold mb-1">Email Address ${editing ? "(leave blank to keep)" : "*"}</label><input name="email" type="email" ${editing ? "" : "required"} class="input-admin" placeholder="${editing ? "Keep current email" : "Enter email address"}"></div>
          <div><label class="block text-xs font-bold mb-1">${editing ? "New Password (optional)" : "Password *"}</label><input name="password" type="password" ${editing ? "" : "required"} minlength="6" class="input-admin" placeholder="${editing ? "Leave blank to keep current" : "Enter password"}" autocomplete="new-password"></div>
          <div><label class="block text-xs font-bold mb-1">Select Preset Role</label>
            <select name="presetRole" id="adm-preset-role" class="input-admin">
              ${presetRoles.map((r) => `<option value="${r}" ${(editing ? (isPreset && a.role === r) : r === "Project Manager") ? "selected" : ""}>${r}</option>`).join("")}
              <option value="Custom" ${editing && !isPreset ? "selected" : ""}>Custom Role (Enter Below)</option>
            </select>
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">Custom Role Title (Optional / Space for Exact Role)</label>
          <input name="customRole" class="input-admin" value="${editing && !isPreset ? esc(a.role || "") : ""}" placeholder="Enter custom role title">
        </div>
        <div>
          <label class="block text-xs font-bold mb-1.5">Allowed Sections / Permissions</label>
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
            ${PERMISSION_LIST.filter((p) => p.id !== "admins").map((p) => `
              <label class="flex items-center gap-2 p-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                <input type="checkbox" name="perm" value="${p.id}" ${currentPerms.includes(p.id) ? "checked" : ""} class="accent-blue-600">
                <span>${p.label}</span>
              </label>
            `).join("")}
          </div>
        </div>
        <label class="flex items-center gap-2.5 p-3 rounded-xl bg-rose-50/80 border border-rose-200 text-xs font-bold text-rose-900 cursor-pointer">
          <input type="checkbox" name="canDelete" ${a.canDelete ? "checked" : ""} class="w-4 h-4 accent-rose-600 rounded">
          <span>Allow this admin to permanently DELETE records (Leads, Clients, Finance, Projects, Members)</span>
        </label>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-secondary" id="m-cancel">Cancel</button>
          <button type="submit" class="btn-primary">${editing ? "Save Admin Changes" : "Create Admin Account"}</button>
        </div>
      </form>
    `, (body) => {
      body.querySelector("#m-cancel").onclick = closeModal;
      body.querySelector("#modal-adm-form").onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const name = String(fd.get("name")).trim();
        const email = String(fd.get("email") || "").trim().toLowerCase();
        const password = String(fd.get("password") || "");
        const customRole = String(fd.get("customRole") || "").trim();
        const presetRole = String(fd.get("presetRole"));
        const role = customRole || (presetRole === "Custom" ? "Admin" : presetRole);
        const permissions = fd.getAll("perm");
        const allowDelete = fd.get("canDelete") === "on";

        state.syncVersion += 1;
        state.inFlightWrites += 1;
        state.lastWriteAt = Date.now();
        try {
          const payload = editing
            ? { action: "update_admin", admin: { id: a.id, name, email, password, role, permissions: permissions.length ? permissions : ["dashboard"], canDelete: allowDelete } }
            : { action: "create_admin", admin: { id: uid("ADM"), name, email, password, role, permissions: permissions.length ? permissions : ["dashboard"], canDelete: allowDelete, createdAt: nowIso() } };
          const res = await fetch("/api/store", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${state.session.sessionToken}`
            },
            body: JSON.stringify(payload)
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json.ok) {
            toast(json.message || `Could not ${editing ? "update" : "create"} admin.`, "err");
            return;
          }
          if (Array.isArray(json.admins)) {
            state.admins = json.admins;
            writeJson(KEYS.admins, state.admins, true);
          }
        } catch {
          toast("Network error saving admin.", "err");
          return;
        } finally {
          state.inFlightWrites = Math.max(0, state.inFlightWrites - 1);
          state.lastWriteAt = Date.now();
        }
        logAudit("ADMINS", editing ? "UPDATE" : "CREATE", `${editing ? "Updated" : "Added"} admin "${name}" (${role}, Delete: ${allowDelete ? "Allowed" : "Blocked"})`);
        closeModal();
        renderCurrentSection();
        toast(editing ? "Admin updated across all devices!" : "Admin added! They can now log in immediately on any device.");
      };
    });
  }

  // =========================================================
  // 8. ACTIVITY AUDIT LOG
  // =========================================================
  function renderAudit() {
    const q = ($("audit-search")?.value || "").trim().toLowerCase();
    const mod = $("audit-filter-module")?.value || "all";

    const filtered = state.audit.filter((a) => {
      if (mod !== "all" && a.module !== mod) return false;
      if (!q) return true;
      return [a.adminName, a.adminRole, a.module, a.action, a.details].some((v) => String(v || "").toLowerCase().includes(q));
    });

    $("audit-tbody").innerHTML = filtered.length
      ? filtered.map((a) => `
        <tr>
          <td class="text-[11px] font-mono text-slate-600 whitespace-nowrap">${formatIST(a.timestamp)}</td>
          <td class="font-bold text-slate-900 whitespace-nowrap">${esc(a.adminName)}</td>
          <td><span class="badge bg-indigo-50 text-indigo-700 border border-indigo-200">${esc(a.adminRole)}</span></td>
          <td class="text-[11px] font-mono font-bold text-slate-600">${esc(a.module)}</td>
          <td><span class="badge bg-slate-100 text-slate-800 border border-slate-200">${esc(a.action)}</span></td>
          <td class="text-xs text-slate-700">${esc(a.details)}</td>
        </tr>
      `).join("")
      : `<tr><td colspan="6" class="text-center py-10 text-slate-400">No audit records match your filter.</td></tr>`;
  }

  // =========================================================
  // 9. SETTINGS & BACKUP
  // =========================================================
  function renderSettings() {
    $("set-company").value = state.settings.company || "";
    $("set-email").value = state.settings.email || "";
    $("set-phone").value = state.settings.phone || "";
    $("set-address").value = state.settings.address || "";
    $("set-website").value = state.settings.website || "";

    $("storage-status-box").innerHTML = `
      <div class="font-extrabold text-slate-900 mb-1">Live Cloud Sync Status</div>
      <div>Leads: <strong>${state.leads.length}</strong> &bull; Clients: <strong>${state.clients.length}</strong> &bull; Finance: <strong>${state.finance.length}</strong> &bull; Projects: <strong>${state.projects.length}</strong> &bull; Plans: <strong>${state.planning.length}</strong> &bull; Members: <strong>${state.members.length}</strong> &bull; Applicants: <strong>${state.careers.length}</strong> &bull; Admins: <strong>${state.admins.length}</strong></div>
      <div class="mt-2 p-2.5 rounded-lg text-[11px] font-semibold ${isCloudLive() ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-amber-50 text-amber-900 border border-amber-200"}">
        ${isCloudLive()
          ? `✓ ${state.leadsStorage === "mongodb" ? "MongoDB Atlas" : "Cloud KV"} Connected! All laptops, mobiles & admins share the exact same live data.`
          : "⚠ Add MONGODB_URI in Vercel → Project → Settings → Environment Variables → Redeploy. After that, every mobile & admin sees live data permanently!"}
      </div>
    `;
  }

  function exportJsonBackup() {
    const payload = {
      exportedAt: nowIso(),
      exportedBy: `${state.session.name} (${state.session.role})`,
      leads: state.leads,
      clients: state.clients,
      finance: state.finance,
      projects: state.projects,
      planning: state.planning,
      members: state.members,
      careers: state.careers,
      audit: state.audit,
      settings: state.settings
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aetherovate-backup-${dateOnly()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    logAudit("EXPORT", "BACKUP", "Exported full JSON database backup");
    toast("JSON backup downloaded.");
  }

  function importJsonBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const d = JSON.parse(String(reader.result));
        if (Array.isArray(d.leads)) { state.leads = d.leads; writeJson(KEYS.leads, d.leads); }
        if (Array.isArray(d.clients)) { state.clients = d.clients; writeJson(KEYS.clients, d.clients); }
        if (Array.isArray(d.finance)) { state.finance = d.finance; writeJson(KEYS.finance, d.finance); }
        if (Array.isArray(d.projects)) { state.projects = d.projects; writeJson(KEYS.projects, d.projects); }
        if (Array.isArray(d.planning)) { state.planning = d.planning; writeJson(KEYS.planning, d.planning); }
        if (Array.isArray(d.members)) { state.members = d.members; writeJson(KEYS.members, d.members); }
        if (Array.isArray(d.careers)) { state.careers = d.careers; writeJson(KEYS.careers, d.careers); }
        if (d.settings) { state.settings = { ...DEFAULT_SETTINGS, ...d.settings }; writeJson(KEYS.settings, state.settings); }
        logAudit("SETTINGS", "RESTORE", `Restored JSON backup from ${file.name}`);
        renderCurrentSection();
        toast("Backup restored successfully.");
      } catch {
        toast("Invalid backup JSON file.", "err");
      }
    };
    reader.readAsText(file);
  }

  // =========================================================
  // PROFESSIONAL EXECUTIVE PDF EXPORTS (jsPDF + AutoTable)
  // =========================================================
  function loadLogoForPdf() {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cv = document.createElement("canvas");
        cv.width = 160; cv.height = 160;
        const ctx = cv.getContext("2d");
        ctx.drawImage(img, 0, 0, 160, 160);
        state.logoDataUrl = cv.toDataURL("image/jpeg", 0.9);
      } catch {}
    };
    img.src = "/assets/aetherovate-logo.jpg";
  }

  function createPdfDoc(reportTitle, kpiPairs = []) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const s = state.settings;

    // Dark Midnight Navy Header Band
    doc.setFillColor(7, 14, 29);
    doc.rect(0, 0, 210, 34, "F");
    doc.setFillColor(37, 99, 235);
    doc.rect(0, 34, 210, 2, "F");

    if (state.logoDataUrl) {
      try { doc.addImage(state.logoDataUrl, "JPEG", 14, 7, 20, 20); } catch {}
    }

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text(s.company || "Aetherovate Software Solutions", state.logoDataUrl ? 39 : 14, 15);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(186, 230, 253);
    doc.text(`${s.address}  |  ${s.email}  |  ${s.phone}`, state.logoDataUrl ? 39 : 14, 21.5);
    doc.setTextColor(203, 213, 225);
    doc.text(`Official Report: ${reportTitle}`, state.logoDataUrl ? 39 : 14, 27.5);

    // Metadata strip
    doc.setTextColor(71, 85, 105);
    doc.setFontSize(8);
    doc.text(`Generated: ${formatIST(nowIso())} (IST)`, 14, 43);
    doc.text(`Exported By: ${state.session.name} (${state.session.role})`, 196, 43, { align: "right" });

    let y = 49;
    if (kpiPairs.length) {
      const cardW = (182 - (kpiPairs.length - 1) * 4) / kpiPairs.length;
      kpiPairs.forEach(([lbl, val], idx) => {
        const x = 14 + idx * (cardW + 4);
        doc.setFillColor(241, 245, 249);
        doc.roundedRect(x, y, cardW, 17, 2.5, 2.5, "F");
        doc.setTextColor(100, 116, 139);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.text(String(lbl).toUpperCase(), x + 3, y + 6);
        doc.setTextColor(15, 23, 42);
        doc.setFontSize(10.5);
        doc.text(String(val), x + 3, y + 13);
      });
      y += 23;
    }

    return { doc, startY: y };
  }

  function finalizePdf(doc, filename) {
    const pages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.text("Confidential — Aetherovate Internal Executive Report", 14, 290);
      doc.text(`Page ${i} of ${pages}`, 196, 290, { align: "right" });
    }
    doc.save(filename);
    logAudit("EXPORT", "EXPORT_PDF", `Exported PDF report: ${filename}`);
    toast(`PDF saved: ${filename}`);
  }

  function pdfMoney(n) {
    return `INR ${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;
  }

  function exportDashboardPdf() {
    const m = computeMetrics();
    const { doc, startY } = createPdfDoc("Executive Business Summary", [
      ["Contract Revenue", pdfMoney(m.totalContractValue)],
      ["Total Cash-In", pdfMoney(m.collectedRevenue)],
      ["Expenses", pdfMoney(m.ledgerExpense)],
      ["Net Profit", `${pdfMoney(m.netProfit)} (${m.profitMargin}%)`]
    ]);
    doc.setFontSize(8);
    doc.setTextColor(m.reconciliationDiff === 0 ? 5 : 180, m.reconciliationDiff === 0 ? 150 : 83, m.reconciliationDiff === 0 ? 105 : 9);
    doc.text(
      m.reconciliationDiff === 0
        ? `Books Status: Reconciled (Client Paid: ${pdfMoney(m.totalClientPaid)} = Ledger Client Income: ${pdfMoney(m.ledgerClientIncome)} | Other Income: ${pdfMoney(m.otherIncome)} | Per-Client Pending: ${pdfMoney(m.totalClientPending)})`
        : `Books Notice: Variance of ${pdfMoney(Math.abs(m.reconciliationDiff))} between Client Paid (${pdfMoney(m.totalClientPaid)}) and Finance Ledger (${pdfMoney(m.ledgerClientIncome)})`,
      14, startY
    );
    doc.autoTable({
      startY: startY + 5,
      head: [["Client", "Project", "Cost", "Paid", "Due", "Status"]],
      body: state.clients.map((c) => [
        c.company, c.projectTitle, pdfMoney(c.projectCost), pdfMoney(c.amountPaid),
        pdfMoney(Math.max(0, c.projectCost - c.amountPaid)), c.status
      ]),
      styles: { fontSize: 8, cellPadding: 2.8 },
      headStyles: { fillColor: [37, 99, 235] }
    });
    finalizePdf(doc, `aetherovate-executive-summary-${dateOnly()}.pdf`);
  }

  function exportLeadsPdf() {
    const { doc, startY } = createPdfDoc("Website Leads Report", [
      ["Total Leads", state.leads.length],
      ["New", state.leads.filter((l) => l.status === "New").length],
      ["Won", state.leads.filter((l) => l.status === "Won").length]
    ]);
    doc.autoTable({
      startY,
      head: [["Name", "Company", "Phone", "Service", "Source", "Status", "Date"]],
      body: state.leads.map((l) => [l.name, l.company, l.phone, l.service, l.source || "Website", l.status, formatIST(l.createdAt)]),
      styles: { fontSize: 7.5, cellPadding: 2.5 },
      headStyles: { fillColor: [37, 99, 235] }
    });
    finalizePdf(doc, `aetherovate-leads-${dateOnly()}.pdf`);
  }

  function exportClientsPdf() {
    const m = computeMetrics();
    const { doc, startY } = createPdfDoc("Clients & Billing Directory", [
      ["Clients", state.clients.length],
      ["Total Cost", pdfMoney(m.totalContractValue)],
      ["Collected", pdfMoney(m.totalClientPaid)],
      ["Pending", pdfMoney(m.totalClientPending)]
    ]);
    doc.autoTable({
      startY,
      head: [["Client", "Company", "Phone", "Project", "Cost", "Paid", "Due", "Status"]],
      body: state.clients.map((c) => [
        c.name, c.company, c.phone, c.projectTitle, pdfMoney(c.projectCost),
        pdfMoney(c.amountPaid), pdfMoney(Math.max(0, c.projectCost - c.amountPaid)), c.status
      ]),
      styles: { fontSize: 7.2, cellPadding: 2.4 },
      headStyles: { fillColor: [37, 99, 235] }
    });
    finalizePdf(doc, `aetherovate-clients-${dateOnly()}.pdf`);
  }

  function exportSingleClientPdf(clientId) {
    const c = state.clients.find((x) => x.id === clientId);
    if (!c) return;
    const due = Math.max(0, (Number(c.projectCost) || 0) - (Number(c.amountPaid) || 0));
    const { doc, startY } = createPdfDoc(`Client Invoice — ${c.company}`, [
      ["Project Cost", pdfMoney(c.projectCost)],
      ["Amount Paid", pdfMoney(c.amountPaid)],
      ["Balance Due", pdfMoney(due)]
    ]);
    doc.autoTable({
      startY,
      head: [["Field", "Details"]],
      body: [
        ["Client Name", c.name],
        ["Company / Business", c.company],
        ["Phone / WhatsApp", c.phone],
        ["Email", c.email || "-"],
        ["Project Title", c.projectTitle],
        ["Industry", c.industry || "Custom Software"],
        ["Start Date", c.startDate || "-"],
        ["Deadline", c.deadline || "-"],
        ["Status", c.status],
        ["Scope & Notes", c.notes || "-"]
      ],
      styles: { fontSize: 9, cellPadding: 3.5 },
      headStyles: { fillColor: [7, 14, 29] },
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 55 } }
    });
    finalizePdf(doc, `aetherovate-invoice-${c.company.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${dateOnly()}.pdf`);
  }

  function exportFinancePdf() {
    const m = computeMetrics();
    const { doc, startY } = createPdfDoc("Official Finance Statement", [
      ["Total Cash-In", pdfMoney(m.collectedRevenue)],
      ["Expenses", pdfMoney(m.ledgerExpense)],
      ["Net Profit", `${pdfMoney(m.netProfit)} (${m.profitMargin}%)`],
      ["Receivables", pdfMoney(m.totalClientPending)]
    ]);
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(`Breakdown — Client Payments: ${pdfMoney(m.ledgerClientIncome)}  |  Other Income: ${pdfMoney(m.otherIncome)}  |  Monthly Payroll Est: ${pdfMoney(m.monthlyPayroll)}  |  Books: ${m.reconciliationDiff === 0 ? "Reconciled" : `Diff ${pdfMoney(Math.abs(m.reconciliationDiff))}`}`, 14, startY);
    doc.autoTable({
      startY: startY + 5,
      head: [["Date", "Type", "Category", "Description", "Mode", "Amount", "Logged By"]],
      body: state.finance.map((f) => [
        f.date || dateOnly(f.createdAt), f.type, f.category, f.description,
        f.mode, `${f.type === "Income" ? "+" : "-"}${pdfMoney(f.amount)}`, f.addedBy || "-"
      ]),
      styles: { fontSize: 7.3, cellPadding: 2.5 },
      headStyles: { fillColor: [5, 150, 105] }
    });
    finalizePdf(doc, `aetherovate-finance-statement-${dateOnly()}.pdf`);
  }

  function exportProjectsPdf() {
    const { doc, startY } = createPdfDoc("Engineering Projects Pipeline", [
      ["Total Projects", state.projects.length],
      ["Delivered", state.projects.filter((p) => p.stage === "Delivered").length],
      ["Total Updates", state.projects.reduce((s, p) => s + (Array.isArray(p.updates) ? p.updates.length : 0), 0)]
    ]);
    doc.autoTable({
      startY,
      head: [["Project", "Client", "Stage", "Progress", "Updates", "Deadline", "Lead"]],
      body: state.projects.map((p) => [
        p.title, p.clientName, p.stage, `${p.progress || 0}%`,
        String(Array.isArray(p.updates) ? p.updates.length : 0), p.deadline || "-", p.lead || "-"
      ]),
      styles: { fontSize: 7.8, cellPadding: 2.5 },
      headStyles: { fillColor: [79, 70, 229] }
    });
    finalizePdf(doc, `aetherovate-projects-${dateOnly()}.pdf`);
  }

  function exportProjectUpdatesPdf(projectId) {
    const p = state.projects.find((x) => x.id === projectId);
    if (!p) return;
    const stats = projectUpdatesStats(p);
    const { doc, startY } = createPdfDoc(`Project Updates — ${p.title}`, [
      ["Client", p.clientName || "-"],
      ["Stage", p.stage || "-"],
      ["Total Updates", stats.total],
      ["Pending / Going", `${stats.pending} / ${stats.going}`]
    ]);
    doc.autoTable({
      startY,
      head: [["Date & Day (IST)", "Update Heading", "Status", "Assigned", "Details", "Link"]],
      body: stats.list.map((u) => [
        formatISTDay(u.requestedAt || u.createdAt), u.title, u.status || "Pending", u.assignedTo || "-", u.details || "-", u.link || "-"
      ]),
      styles: { fontSize: 7.2, cellPadding: 2.3 },
      headStyles: { fillColor: [37, 99, 235] }
    });
    finalizePdf(doc, `aetherovate-updates-${p.id}.pdf`);
  }

  function exportPlanningPdf() {
    const { doc, startY } = createPdfDoc("Company Planning, Targets & Vision", [
      ["Total Plans", state.planning.length],
      ["Going", state.planning.filter((p) => p.status === "Going").length],
      ["Pending", state.planning.filter((p) => (p.status || "Pending") === "Pending").length],
      ["Completed", state.planning.filter((p) => p.status === "Completed").length]
    ]);
    const rows = [];
    state.planning.forEach((p) => {
      const st = planSubStats(p);
      rows.push([p.heading, p.category || "-", p.priority || "-", p.status || "Pending", formatISTDay(p.targetDate || p.createdAt), `${st.done}/${st.total} (${st.pct}%)`]);
      st.subs.forEach((s) => {
        rows.push([`  ↳ ${s.title}`, "Sub-Heading", "-", s.status || "Pending", formatISTDay(s.dueDate || s.createdAt), s.details || "-"]);
      });
    });
    doc.autoTable({
      startY,
      head: [["Heading / Sub-Heading", "Type / Category", "Priority", "Status", "Target Date (IST)", "Progress / Notes"]],
      body: rows,
      styles: { fontSize: 7.2, cellPadding: 2.3 },
      headStyles: { fillColor: [15, 23, 42] }
    });
    finalizePdf(doc, `aetherovate-planning-roadmap-${dateOnly()}.pdf`);
  }

  function exportMembersPdf() {
    const totalSalary = state.members.reduce((s, m) => s + (Number(m.stipend) || 0), 0);
    const { doc, startY } = createPdfDoc("Startup Team Members Directory", [
      ["Total Members", state.members.length],
      ["Monthly Payroll", pdfMoney(totalSalary)],
      ["Resumes On File", state.members.filter((m) => m.resumeMeta).length]
    ]);
    doc.autoTable({
      startY,
      head: [["Name", "Role", "Desk", "Phone", "Joined", "Status", "Resume"]],
      body: state.members.map((m) => [
        m.name, m.role, m.desk, m.phone, m.joinDate || "-", m.status, m.resumeMeta ? m.resumeMeta.name : "Pending"
      ]),
      styles: { fontSize: 7.6, cellPadding: 2.5 },
      headStyles: { fillColor: [37, 99, 235] }
    });
    finalizePdf(doc, `aetherovate-team-members-${dateOnly()}.pdf`);
  }

  function exportCareersPdf() {
    const { doc, startY } = createPdfDoc("Careers & Job Applications", [
      ["Total Applicants", state.careers.length],
      ["New", state.careers.filter((c) => (c.status || "New") === "New").length],
      ["Shortlisted / Interview", state.careers.filter((c) => ["Shortlisted", "Interview"].includes(c.status)).length],
      ["Hired", state.careers.filter((c) => c.status === "Hired").length]
    ]);
    doc.autoTable({
      startY,
      head: [["Name", "Role", "Exp", "City", "Phone", "Status", "Resume", "Applied (IST)"]],
      body: state.careers.map((c) => [
        c.name, c.role, c.experience || "-", c.city || "-", c.phone, c.status || "New",
        c.resumeMeta ? c.resumeMeta.name : "None", formatISTDay(c.createdAt)
      ]),
      styles: { fontSize: 7, cellPadding: 2.2 },
      headStyles: { fillColor: [5, 150, 105] }
    });
    finalizePdf(doc, `aetherovate-applicants-${dateOnly()}.pdf`);
  }

  function exportAuditPdf() {
    const { doc, startY } = createPdfDoc("Security & Activity Audit Log", [
      ["Total Logs", state.audit.length]
    ]);
    doc.autoTable({
      startY,
      head: [["Date & Time (IST)", "Admin", "Role", "Module", "Action", "Details"]],
      body: state.audit.slice(0, 300).map((a) => [
        formatIST(a.timestamp), a.adminName, a.adminRole, a.module, a.action, a.details
      ]),
      styles: { fontSize: 7, cellPadding: 2.2 },
      headStyles: { fillColor: [7, 14, 29] }
    });
    finalizePdf(doc, `aetherovate-audit-log-${dateOnly()}.pdf`);
  }

  function exportActivePdf() {
    const map = {
      dashboard: exportDashboardPdf,
      leads: exportLeadsPdf,
      clients: exportClientsPdf,
      finance: exportFinancePdf,
      projects: exportProjectsPdf,
      planning: exportPlanningPdf,
      members: exportMembersPdf,
      careers: exportCareersPdf,
      audit: exportAuditPdf
    };
    (map[state.activeSection] || exportDashboardPdf)();
  }

  // =========================================================
  // BOOTSTRAP & EVENT WIRING
  // =========================================================
  function startClock() {
    const tick = () => {
      const el = $("live-clock");
      if (el) el.textContent = formatIST(nowIso()) + " IST";
    };
    tick();
    setInterval(tick, 15000);
  }

  function init() {
    loadLocalData();
    startClock();
    if (window.lucide) lucide.createIcons();

    // Auth bindings
    $("toggle-pass-btn").onclick = () => {
      const inp = $("login-password");
      inp.type = inp.type === "password" ? "text" : "password";
    };

    $("login-step1-form").onsubmit = async (e) => {
      e.preventDefault();
      await performInstantLogin($("login-email").value, $("login-password").value);
    };

    $("logout-btn").onclick = () => {
      logAudit("AUTH", "LOGOUT", "Signed out from Admin Console");
      sessionStorage.removeItem(KEYS.session);
      state.session = null;
      $("admin-shell").classList.add("hidden");
      $("auth-gate").classList.remove("hidden");
      $("login-password").value = "";
      showAuthMsg("", "");
    };

    // Nav & mobile drawer
    document.querySelectorAll("#sidebar-nav .nav-btn").forEach((btn) => {
      btn.onclick = () => switchSection(btn.dataset.section);
    });
    document.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.onclick = () => switchSection(btn.dataset.jump);
    });
    $("open-sidebar-btn").onclick = () => {
      $("sidebar").classList.add("open");
      $("sidebar-backdrop").classList.remove("hidden");
    };
    $("close-sidebar-btn").onclick = closeSidebar;
    $("sidebar-backdrop").onclick = closeSidebar;
    $("modal-close-btn").onclick = closeModal;

    // Header actions
    $("sync-leads-btn").onclick = () => syncLeadsFromServer(false);
    $("global-pdf-btn").onclick = exportActivePdf;

    // Section actions
    $("add-lead-btn").onclick = () => openLeadModal();
    $("pdf-leads-btn").onclick = exportLeadsPdf;
    $("lead-search").oninput = renderLeads;
    $("lead-filter-status").onchange = renderLeads;

    $("add-client-btn").onclick = () => openClientModal();
    $("pdf-clients-btn").onclick = exportClientsPdf;
    $("client-search").oninput = renderClients;
    $("client-filter-status").onchange = renderClients;

    $("add-finance-btn").onclick = () => openFinanceModal();
    $("pdf-finance-btn").onclick = exportFinancePdf;
    $("finance-search").oninput = renderFinance;
    $("finance-filter-type").onchange = renderFinance;

    $("add-project-btn").onclick = () => openProjectModal();
    $("pdf-projects-btn").onclick = exportProjectsPdf;
    if ($("project-search")) $("project-search").oninput = renderProjects;
    if ($("project-filter-stage")) $("project-filter-stage").onchange = renderProjects;

    if ($("add-plan-btn")) $("add-plan-btn").onclick = () => openPlanModal();
    if ($("pdf-planning-btn")) $("pdf-planning-btn").onclick = exportPlanningPdf;
    if ($("plan-search")) $("plan-search").oninput = renderPlanning;
    if ($("plan-filter-status")) $("plan-filter-status").onchange = renderPlanning;
    if ($("plan-filter-cat")) $("plan-filter-cat").onchange = renderPlanning;

    $("add-member-btn").onclick = () => openMemberModal();
    $("pdf-members-btn").onclick = exportMembersPdf;
    $("member-search").oninput = renderMembers;
    $("member-filter-desk").onchange = renderMembers;

    if ($("pdf-careers-btn")) $("pdf-careers-btn").onclick = exportCareersPdf;
    if ($("career-search")) $("career-search").oninput = renderCareers;
    if ($("career-filter-status")) $("career-filter-status").onchange = renderCareers;

    $("add-admin-btn").onclick = openAddAdminModal;

    $("audit-search").oninput = renderAudit;
    $("audit-filter-module").onchange = renderAudit;
    $("pdf-audit-btn").onclick = exportAuditPdf;

    $("settings-form").onsubmit = async (e) => {
      e.preventDefault();
      const nextSettings = {
        company: $("set-company").value.trim(),
        email: $("set-email").value.trim(),
        phone: $("set-phone").value.trim(),
        address: $("set-address").value.trim(),
        website: $("set-website").value.trim()
      };
      if (state.session && state.session.sessionToken && window.location.protocol !== "file:") {
        const ok = await pushCollectionToCloud("settings", nextSettings);
        if (!ok) return toast("Could not save company profile to Cloud.", "err");
      }
      state.settings = nextSettings;
      writeJson(KEYS.settings, state.settings, true);
      logAudit("SETTINGS", "UPDATE", "Updated company letterhead profile");
      toast("Company profile saved & synced.");
    };

    if ($("push-cloud-btn")) $("push-cloud-btn").onclick = () => pushAllLocalToCloud(false);
    $("backup-export-btn").onclick = exportJsonBackup;
    $("backup-import-input").onchange = (e) => importJsonBackup(e.target.files[0]);

    if (restoreSession()) {
      enterConsole();
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
