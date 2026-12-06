const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const net = require("net");
const { Transform, Readable } = require("stream");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.join(__dirname, "public");
const DATA_DIR = path.join(__dirname, "shared");
const META_FILE = path.join(DATA_DIR, "files.json");
const MAX_UPLOAD = 2 * 1024 * 1024 * 1024;
const MAX_DOWNLOAD_ZIP = 1024 * 1024 * 1024;
const FILE_UPLOADS_ENABLED = !["false", "0", "off"].includes(String(process.env.ENABLE_FILE_UPLOADS || "true").toLowerCase());
fs.mkdirSync(DATA_DIR, { recursive: true });

const mime = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".mp3": "audio/mpeg", ".mpeg": "audio/mpeg", ".mp4": "video/mp4",
  ".m4a": "audio/mp4", ".aac": "audio/aac", ".wav": "audio/wav",
  ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg",
  ".flac": "audio/flac", ".mid": "audio/midi", ".midi": "audio/midi",
  ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".zip": "application/zip", ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8", ".csv": "text/csv; charset=utf-8"
};
const audioExtensions = new Set([".mp3", ".mpeg", ".m4a", ".aac", ".wav", ".ogg", ".oga", ".opus", ".flac", ".mid", ".midi"]);
const safeMime = value => /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(String(value || "")) ? String(value) : "application/octet-stream";

let sharedFiles = [];
try {
  const parsed = JSON.parse(fs.readFileSync(META_FILE, "utf8"));
  if (Array.isArray(parsed)) sharedFiles = parsed.filter(f => f && typeof f.id === "string" && typeof f.name === "string");
} catch { /* First run: no shared files yet. */ }

function persistFiles() {
  const temp = `${META_FILE}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(sharedFiles, null, 2));
  fs.renameSync(temp, META_FILE);
}
function safeName(value) {
  return String(value || "PLAYER").replace(/[^a-z0-9 _-]/gi, "").trim().slice(0, 14) || "PLAYER";
}
function safeFileName(value) {
  const normalized = String(value || "shared-file").replace(/\\/g, "/");
  const base = path.posix.basename(normalized).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (base || "shared-file").slice(0, 160);
}
function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "";
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || "";
const SHOP_TEST_MODE = ["true", "1", "yes", "on"].includes(String(process.env.NEONARENA_SHOP_TEST_MODE || "").toLowerCase());
const SHOP_TEST_ADMIN_EMAILS = new Set(String(process.env.NEONARENA_ADMIN_EMAILS || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean));
const SHOP_TEST_ADMIN_USER_IDS = new Set(String(process.env.NEONARENA_ADMIN_USER_IDS || "").split(",").map(value => value.trim().toLowerCase()).filter(value => /^[0-9a-f-]{36}$/i.test(value)));
const supabaseConfigured = !!(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY && SUPABASE_SECRET_KEY);
const wsTickets = new Map();
const activeAccountSockets = new Map();
const activePlaySessions = new Map();
async function supabaseAuthRequest(pathname, body) {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) throw new Error("Supabase authentication is not configured on the game server.");
  const response = await fetch(`${SUPABASE_URL}/auth/v1/${pathname}`, {
    method: "POST", headers: { apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body || {}), signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || `Supabase authentication failed (${response.status}).`);
  return data;
}
async function verifySupabaseToken(token) {
  if (!supabaseConfigured || !token) return null;
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) return null;
  const user = await response.json().catch(() => null);
  return user && /^[0-9a-f-]{36}$/i.test(user.id || "") ? user : null;
}
async function supabaseAdmin(pathname, options = {}) {
  if (!supabaseConfigured) throw new Error("Supabase server credentials are missing in Render Environment.");
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${pathname}`, {
    ...options,
    headers: { apikey: SUPABASE_SECRET_KEY, "Content-Type": "application/json", ...(options.headers || {}) },
    signal: AbortSignal.timeout(15000)
  });
  const text = await response.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (!response.ok) throw new Error(data?.message || data?.hint || `Supabase database request failed (${response.status}).`);
  return data;
}
function bearerToken(req) {
  const match = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}
async function authenticatedUser(req) { return verifySupabaseToken(bearerToken(req)); }
function isConfiguredAdmin(user) {
  if (!user?.id) return false;
  const email = String(user.email || "").trim().toLowerCase();
  return SHOP_TEST_ADMIN_USER_IDS.has(String(user.id).toLowerCase()) || (!!email && SHOP_TEST_ADMIN_EMAILS.has(email));
}
function isShopTestAdmin(user) { return SHOP_TEST_MODE && isConfiguredAdmin(user); }
async function writeAdminAudit(actor, targetUserId, eventType, details = {}) {
  try {
    await supabaseAdmin("security_events", {
      method: "POST", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ user_id: targetUserId || actor.id, event_type: eventType, details: { ...details, admin_user_id: actor.id, admin_email: actor.email || null } })
    });
  } catch (error) { console.warn("Admin audit log failed:", error.message); }
}
function closePlayerConnection(userId, reason) {
  const ws = activeAccountSockets.get(userId);
  if (ws && ws.readyState === 1) ws.close(4001, String(reason || "Disconnected by an administrator").slice(0, 120));
  const session = activePlaySessions.get(userId);
  if (session?.timer) clearInterval(session.timer);
  if (session) activePlaySessions.delete(userId);
  return !!ws;
}
async function handleAdminApi(req, res, clean) {
  try {
    const actor = await authenticatedUser(req);
    if (!actor) return json(res, 401, { error: "Please sign in again." });
    if (!isConfiguredAdmin(actor)) return json(res, 403, { error: "GamerDAC admin access is not enabled for this account." });

    if (req.method === "GET" && clean === "/api/admin/overview") {
      const [profiles, bans, events] = await Promise.all([
        supabaseAdmin("player_profiles?select=user_id,username,created_at,updated_at&order=updated_at.desc&limit=200"),
        supabaseAdmin("player_bans?select=id,user_id,reason,created_at,expires_at,created_by&order=created_at.desc&limit=200"),
        supabaseAdmin("security_events?select=id,user_id,event_type,details,created_at&order=created_at.desc&limit=60")
      ]);
      const active = [...players.values()].map(player => ({ id: player.id, userId: player.userId, name: player.name, roomCode: player.roomCode, joinedAt: player.joinedAt }));
      return json(res, 200, { ok: true, admin: { id: actor.id, email: actor.email || null }, totals: { online: active.length, accounts: (profiles || []).length }, players: profiles || [], activePlayers: active, bans: bans || [], events: events || [] });
    }

    if (req.method === "POST" && clean === "/api/admin/player-action") {
      const body = await readJsonBody(req, 5000);
      const target = String(body.userId || "").toLowerCase();
      const action = String(body.action || "");
      const reason = String(body.reason || "Violation of NEONARENA rules").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 240);
      if (!/^[0-9a-f-]{36}$/i.test(target)) return json(res, 400, { error: "A valid player account ID is required." });
      if (target === actor.id.toLowerCase()) return json(res, 400, { error: "You cannot moderate your own admin account." });
      let result = {};
      if (action === "disconnect" || action === "revoke_sessions") {
        const disconnected = closePlayerConnection(target, action === "disconnect" ? "Disconnected by GamerDAC moderation" : "Active game session revoked by GamerDAC");
        result = { disconnected, message: disconnected ? "Active game connection closed." : "No active game connection was found." };
      } else if (action === "suspend") {
        const durationHours = Math.max(0, Math.min(87600, Math.floor(Number(body.durationHours) || 0)));
        const expiresAt = durationHours ? new Date(Date.now() + durationHours * 3600000).toISOString() : null;
        await supabaseAdmin("player_bans", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ user_id: target, reason, expires_at: expiresAt, created_by: actor.email || actor.id }) });
        closePlayerConnection(target, "Account suspended by GamerDAC moderation");
        result = { suspended: true, expiresAt };
      } else if (action === "unsuspend") {
        await supabaseAdmin(`player_bans?user_id=eq.${target}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
        result = { unsuspended: true };
      } else if (action === "contain") {
        await supabaseAdmin("player_bans", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ user_id: target, reason: `Containment: ${reason}`.slice(0, 240), expires_at: new Date(Date.now() + 30 * 60000).toISOString(), created_by: actor.email || actor.id }) });
        closePlayerConnection(target, "Account temporarily isolated for security review");
        result = { contained: true, expiresAt: new Date(Date.now() + 30 * 60000).toISOString() };
      } else return json(res, 400, { error: "Unknown moderation action." });
      await writeAdminAudit(actor, target, `admin_${action}`, { reason, ...result });
      return json(res, 200, { ok: true, action, ...result });
    }
    return json(res, 404, { error: "Admin endpoint not found." });
  } catch (error) {
    console.error("Admin API error:", error.message);
    return json(res, 400, { error: error.message || "Admin request failed." });
  }
}
async function handleShopTestApi(req, res, clean) {
  try {
    const user = await authenticatedUser(req);
    if (!user) return json(res, 401, { error: "Please sign in again." });
    if (!isShopTestAdmin(user)) return json(res, 403, { error: "Shop test tools are not enabled for this account." });
    const rows = await supabaseAdmin(`player_saves?user_id=eq.${user.id}&select=coins,total_xp,career_profile`);
    const current = rows?.[0] || { coins: 0, total_xp: 0, career_profile: {} };
    const currentProfile = current.career_profile && typeof current.career_profile === "object" ? current.career_profile : {};
    const currentCoins = Math.max(0, Math.floor(Number(current.coins) || 0));
    const currentTokens = Math.max(0, Math.floor(Number(currentProfile.tokens) || 0));
    const gameProfile = currentProfile.careerProfile && typeof currentProfile.careerProfile === "object" ? currentProfile.careerProfile : {};
    if (req.method === "GET" && clean === "/api/admin/shop-test") {
      return json(res, 200, { enabled: true, coins: currentCoins, tokens: currentTokens, shopNoAds: gameProfile.shopNoAds === true, shopSeasonPass: gameProfile.shopSeasonPass === true, shopPassSeason: Math.max(0, Math.floor(Number(gameProfile.shopPassSeason) || 0)) });
    }
    if (req.method === "POST" && clean === "/api/admin/shop-test") {
      const body = await readJsonBody(req, 3000);
      const action = String(body.action || "");
      const safeAmount = value => Math.max(0, Math.min(10000000, Math.floor(Number(value) || 0)));
      let coins = currentCoins, tokens = currentTokens;
      let nextGameProfile = { ...gameProfile };
      if (action === "grant") {
        coins = Math.min(1000000000, currentCoins + safeAmount(body.coins));
        tokens = Math.min(100000000, currentTokens + safeAmount(body.tokens));
      } else if (action === "grant_no_ads") {
        nextGameProfile.shopNoAds = true;
      } else if (action === "grant_season_pass") {
        nextGameProfile.shopSeasonPass = true;
        nextGameProfile.shopPassSeason = Math.max(1, Math.min(100, safeAmount(body.season) || 1));
      } else if (action === "reset_shop_items") {
        nextGameProfile.shopNoAds = false;
        nextGameProfile.shopSeasonPass = false;
        nextGameProfile.shopPassSeason = 0;
      } else if (action === "reset") {
        coins = 0; tokens = 0;
      } else {
        return json(res, 400, { error: "Unknown shop test action." });
      }
      const nextProfile = { ...currentProfile, tokens, careerProfile: nextGameProfile };
      const payload = { user_id: user.id, coins, total_xp: Math.max(0, Math.floor(Number(current.total_xp) || 0)), career_profile: nextProfile };
      if (rows?.length) {
        await supabaseAdmin(`player_saves?user_id=eq.${user.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ coins, career_profile: nextProfile }) });
      } else {
        await supabaseAdmin("player_saves?on_conflict=user_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(payload) });
      }
      try {
        await supabaseAdmin("security_events", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ user_id: user.id, event_type: "admin_shop_test", details: { action, coins_delta: coins - currentCoins, tokens_delta: tokens - currentTokens } }) });
      } catch (logError) { console.warn("Shop test audit log skipped:", logError.message); }
      return json(res, 200, { ok: true, coins, tokens, shopNoAds: nextGameProfile.shopNoAds === true, shopSeasonPass: nextGameProfile.shopSeasonPass === true, shopPassSeason: Math.max(0, Math.floor(Number(nextGameProfile.shopPassSeason) || 0)) });
    }
    return json(res, 404, { error: "Shop test endpoint not found." });
  } catch (error) {
    console.error("Shop test API error:", error.message);
    return json(res, 400, { error: error.message || "Shop test request failed." });
  }
}
async function handleAuthApi(req, res, clean) {
  try {
    if (clean === "/api/admin/shop-test") return void await handleShopTestApi(req, res, clean);
    if (clean.startsWith("/api/admin/")) return void await handleAdminApi(req, res, clean);
    if (req.method === "POST" && clean === "/api/auth/signup") {
      const body = await readJsonBody(req, 5000);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const username = String(body.username || "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(res, 400, { error: "Enter a valid email address." });
      if (password.length < 8) return json(res, 400, { error: "Your password must be at least 8 characters." });
      if (!/^[A-Za-z0-9 _-]{3,16}$/.test(username)) return json(res, 400, { error: "Username must be 3–16 characters using letters, numbers, spaces, _ or -." });
      const data = await supabaseAuthRequest("signup", { email, password, data: { username } });
      if (data.user?.id) {
        await supabaseAdmin(`player_profiles?on_conflict=user_id`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ user_id: data.user.id, username }) });
      }
      return json(res, 200, data);
    }
    if (req.method === "POST" && clean === "/api/auth/login") {
      const body = await readJsonBody(req, 5000);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!email || !password) return json(res, 400, { error: "Enter your email and password." });
      return json(res, 200, await supabaseAuthRequest("token?grant_type=password", { email, password }));
    }
    if (req.method === "POST" && clean === "/api/auth/refresh") {
      const body = await readJsonBody(req, 3000);
      if (!body.refresh_token) return json(res, 400, { error: "Session refresh token is missing." });
      return json(res, 200, await supabaseAuthRequest("token?grant_type=refresh_token", { refresh_token: body.refresh_token }));
    }
    if (req.method === "GET" && clean === "/api/auth/me") {
      const user = await authenticatedUser(req);
      if (!user) return json(res, 401, { error: "Your confirmation session is invalid or expired." });
      return json(res, 200, { user });
    }
    if (req.method === "POST" && clean === "/api/auth/ws-ticket") {
      const user = await authenticatedUser(req);
      if (!user) return json(res, 401, { error: "Your session expired. Sign in again." });
      const ticket = crypto.randomBytes(32).toString("base64url");
      wsTickets.set(ticket, { userId: user.id, expiresAt: Date.now() + 30000 });
      return json(res, 200, { ticket });
    }
    if (req.method === "GET" && clean === "/api/player/load") {
      const user = await authenticatedUser(req);
      if (!user) return json(res, 401, { error: "Please sign in again." });
      const [saves, profiles] = await Promise.all([
        supabaseAdmin(`player_saves?user_id=eq.${user.id}&select=*`),
        supabaseAdmin(`player_profiles?user_id=eq.${user.id}&select=username`)
      ]);
      return json(res, 200, { save: saves?.[0] || null, profile: profiles?.[0] || null });
    }
    if (req.method === "POST" && clean === "/api/player/save") {
      const user = await authenticatedUser(req);
      if (!user) return json(res, 401, { error: "Please sign in again." });
      const body = await readJsonBody(req, 60000);
      const safeInt = (v, max = 1000000000) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
      const careerProfile = {
        tokens: safeInt(body.tokens, 100000000),
        unlockedWeapons: Array.isArray(body.unlockedWeapons) ? body.unlockedWeapons.filter(x => typeof x === "string").slice(0, 40) : [],
        equippedWeaponId: String(body.equippedWeaponId || "pulse").slice(0, 40),
        consumables: body.consumables && typeof body.consumables === "object" ? body.consumables : {},
        quickSlots: Array.isArray(body.quickSlots) ? body.quickSlots.slice(0, 12) : [],
        careerProfile: body.careerProfile && typeof body.careerProfile === "object" ? body.careerProfile : {}
      };
      await supabaseAdmin("player_saves?on_conflict=user_id", {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ user_id: user.id, coins: safeInt(body.coins), total_xp: safeInt(body.xp), career_profile: careerProfile })
      });
      return json(res, 200, { ok: true });
    }
    if (req.method === "POST" && clean === "/api/player/session/start") {
      const user = await authenticatedUser(req);
      if (!user) return json(res, 401, { error: "Please sign in again." });
      const bans = await supabaseAdmin(`player_bans?user_id=eq.${user.id}&select=reason,expires_at&order=created_at.desc&limit=5`);
      const activeBan = (bans || []).find(b => !b.expires_at || new Date(b.expires_at).getTime() > Date.now());
      if (activeBan) return json(res, 403, { error: `Account suspended: ${String(activeBan.reason || "Policy violation").slice(0, 80)}` });
      const existing = activePlaySessions.get(user.id);
      if (existing && Date.now() - existing.lastHeartbeatAt < 45000) return json(res, 409, { error: "This account already has an active game session in another tab or device." });
      if (existing?.timer) clearInterval(existing.timer);
      const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString().slice(0, 10); };
      const month = monthStart();
      const rows = await supabaseAdmin(`monthly_playtime?user_id=eq.${user.id}&month_start=eq.${month}&select=minutes_used`);
      const used = Number(rows?.[0]?.minutes_used || 0);
      if (used >= 30000) return json(res, 403, { error: "You have reached your 500-hour monthly playtime limit. You can play again next month." });
      const session = { userId: user.id, lastHeartbeatAt: Date.now(), blocked: false, error: false, warned: used >= 27000, timer: null };
      session.timer = setInterval(async () => {
        if (Date.now() - session.lastHeartbeatAt > 45000) {
          clearInterval(session.timer);
          if (activePlaySessions.get(user.id) === session) activePlaySessions.delete(user.id);
          return;
        }
        try {
          const currentMonth = monthStart();
          const currentRows = await supabaseAdmin(`monthly_playtime?user_id=eq.${user.id}&month_start=eq.${currentMonth}&select=minutes_used`);
          const current = Number(currentRows?.[0]?.minutes_used || 0);
          if (current >= 30000) { session.blocked = true; return; }
          const next = Math.min(30000, current + 1);
          await supabaseAdmin("monthly_playtime?on_conflict=user_id,month_start", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ user_id: user.id, month_start: currentMonth, minutes_used: next }) });
          if (next >= 27000) session.warned = true;
          if (next >= 30000) session.blocked = true;
        } catch (error) { console.error("Playtime meter update failed:", error.message); session.error = true; }
      }, 60000);
      activePlaySessions.set(user.id, session);
      return json(res, 200, { ok: true, minutesUsed: used, warning: used >= 27000 });
    }
    if (req.method === "POST" && clean === "/api/player/session/heartbeat") {
      const user = await authenticatedUser(req);
      if (!user) return json(res, 401, { error: "Please sign in again." });
      const session = activePlaySessions.get(user.id);
      if (!session) return json(res, 409, { error: "Your play session expired. Return to the menu and start again." });
      if (session.blocked) return json(res, 403, { error: "You have reached your 500-hour monthly playtime limit." });
      if (session.error) return json(res, 503, { error: "Monthly playtime verification is unavailable. Gameplay is paused until tracking is restored." });
      session.lastHeartbeatAt = Date.now();
      const monthStart = (() => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString().slice(0, 10); })();
      const rows = await supabaseAdmin(`monthly_playtime?user_id=eq.${user.id}&month_start=eq.${monthStart}&select=minutes_used`);
      const used = Number(rows?.[0]?.minutes_used || 0);
      return json(res, 200, { ok: true, minutesUsed: used, warning: used >= 27000 });
    }
    if (req.method === "POST" && clean === "/api/player/session/end") {
      const user = await authenticatedUser(req);
      if (!user) return json(res, 401, { error: "Please sign in again." });
      const session = activePlaySessions.get(user.id);
      if (session) { clearInterval(session.timer); activePlaySessions.delete(user.id); }
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: "Authentication endpoint not found." });
  } catch (error) {
    console.error("Supabase API error:", error.message);
    return json(res, 400, { error: error.message || "Supabase request failed." });
  }
}

const HOMES_FILE = path.join(DATA_DIR, "homes.json");
let sharedHomes = [];
try { const stored = JSON.parse(fs.readFileSync(HOMES_FILE, "utf8")); if (Array.isArray(stored)) sharedHomes = stored; } catch {}
function persistHomes() { const tmp = `${HOMES_FILE}.tmp`; fs.writeFileSync(tmp, JSON.stringify(sharedHomes, null, 2)); fs.renameSync(tmp, HOMES_FILE); }
function readJsonBody(req, limit = 24000) {
  return new Promise((resolve, reject) => {
    let raw = ""; req.setEncoding("utf8");
    req.on("data", chunk => { raw += chunk; if (raw.length > limit) { reject(new Error("Request too large")); req.destroy(); } });
    req.on("end", () => { try { resolve(JSON.parse(raw || "{}")); } catch { reject(new Error("Invalid JSON")); } });
    req.on("error", reject);
  });
}
function cleanHome(value) {
  const decorAllowed = new Set(["garden","drive","lights","pool","garage","tower","portal","statue"]);
  const decor = Array.isArray(value?.decor) ? [...new Set(value.decor.filter(x => decorAllowed.has(x)))].slice(0, 8) : [];
  const interiorAllowed = new Set(["sofa","table","bed","tv","plant","arcade","bookshelf","aquarium","chandelier","trophy"]);
  const interior = Array.isArray(value?.interior) ? [...new Set(value.interior.filter(x => interiorAllowed.has(x)))].slice(0, 10) : [];
  const defenseAllowed = new Set(["cameras","laserFence","turret","shield","reinforcedDoor","alarm"]);
  const defenses = Array.isArray(value?.defenses) ? [...new Set(value.defenses.filter(x => defenseAllowed.has(x)))].slice(0, 6) : [];
  const rawMaterials = value?.buildMaterials && typeof value.buildMaterials === "object" ? value.buildMaterials : {};
  const buildMaterials = { wood: Math.max(0, Math.min(1000000, Math.floor(Number(rawMaterials.wood)||0))), stone: Math.max(0, Math.min(1000000, Math.floor(Number(rawMaterials.stone)||0))), dirt: Math.max(0, Math.min(1000000, Math.floor(Number(rawMaterials.dirt)||0))) };
  const ownerKey = String(value?.ownerKey || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 64);
  if (ownerKey.length < 16) return null;
  const name = String(value?.name || "ARENA PLAYER").replace(/[^a-z0-9 _-]/gi, "").trim().slice(0, 18) || "ARENA PLAYER";
  const frags = Math.max(0, Math.min(1000000, Math.floor(Number(value?.frags) || 0)));
  const upgrades = Math.max(0, Math.min(100, Math.floor(Number(value?.upgrades) || 0)));
  const rank = Math.max(0, Math.min(5, Math.floor(Number(value?.rank) || 0)));
  return { ownerKey, name, frags, upgrades, rank, decor, interior, defenses, buildMaterials, updatedAt: Date.now() };
}

function publicFile(file) {
  return { id: file.id, name: file.name, type: file.type, size: file.size, createdAt: file.createdAt, owner: file.owner, kind: file.kind };
}
function contentDisposition(name, disposition = "attachment") {
  const fallback = name.replace(/[^\x20-\x7E]|["\\]/g, "_");
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

const ARCHIVE_AUDIO_EXTENSIONS = new Set([".mp3", ".mpeg", ".m4a", ".aac", ".wav", ".ogg", ".oga", ".opus", ".flac", ".mid", ".midi"]);
const ARCHIVE_MAX_FILE = 1024 * 1024 * 1024;
const GENERAL_DOWNLOAD_MAX = 1024 * 1024 * 1024;
const ARCHIVE_GENERAL_EXTENSIONS = new Set([
  ".pdf", ".epub", ".txt", ".md", ".rtf", ".csv", ".tsv", ".json", ".xml", ".yaml", ".yml",
  ".html", ".htm", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".tif", ".tiff", ".svg",
  ".zip", ".7z", ".tar", ".gz", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
  ".odt", ".ods", ".odp", ".tex"
]);
const activeArenas = new Map();
const activeWorldSeeds = new Map();
function archiveSafeFile(file) {
  const isPrivate = file?.private === true || ["true", "1"].includes(String(file?.private || "").toLowerCase());
  return file && typeof file.name === "string" && !isPrivate;
}
function archiveFileKind(file) {
  const ext = path.extname(String(file?.name || "").toLowerCase());
  if (ext === ".zip") return "zip";
  if (ARCHIVE_AUDIO_EXTENSIONS.has(ext)) return "audio";
  return "";
}
function archiveGeneralFile(file) {
  const ext = path.extname(String(file?.name || "").toLowerCase());
  const size = Number(file?.size);
  return archiveSafeFile(file) && ARCHIVE_GENERAL_EXTENSIONS.has(ext) &&
    !ARCHIVE_AUDIO_EXTENSIONS.has(ext) && Number.isFinite(size) && size > 0 && size <= GENERAL_DOWNLOAD_MAX;
}
function archiveIdentifier(value) {
  const raw = String(value || "").trim();
  const fromUrl = raw.match(/(?:archive\.org\/(?:details|download)\/)([a-z0-9._-]{1,120})/i);
  const id = fromUrl ? fromUrl[1] : raw;
  return /^[a-z0-9._-]{1,120}$/i.test(id) ? id : "";
}
function decodeHtml(value) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n))))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(0x10ffff, parseInt(n, 16))))
    .replace(/\s+/g, " ").trim();
}
function archiveText(value, max = 220) {
  const text = Array.isArray(value) ? value.join(", ") : String(value || "");
  return text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
async function archiveJSON(url, timeout = 18000) {
  const response = await fetch(url, {
    headers: { "User-Agent": "NEONARENA-by-GamerDAC/1.9.56 (Internet Archive catalog search)" },
    signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) throw new Error(`Internet Archive returned ${response.status}.`);
  return response.json();
}
async function searchArchive(url, res) {
  const rawQuery = String(url.searchParams.get("q") || "").trim();
  if (rawQuery.length < 2) return json(res, 400, { error: "Enter at least two characters to search." });
  if (rawQuery.length > 100) return json(res, 400, { error: "Search terms must be 100 characters or fewer." });
  const terms = rawQuery.replace(/[^a-z0-9\s]/gi, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 8).join(" AND ");
  if (!terms) return json(res, 400, { error: "Use letters or numbers in the search." });
  const api = new URL("https://archive.org/advancedsearch.php");
  api.searchParams.set("q", `(${terms}) AND (mediatype:audio OR mediatype:collection OR mediatype:software)`);
  ["identifier", "title", "creator", "year", "description", "mediatype"].forEach(field => api.searchParams.append("fl[]", field));
  api.searchParams.set("rows", "12");
  api.searchParams.set("page", "1");
  api.searchParams.set("output", "json");
  try {
    const data = await archiveJSON(api);
    const docs = Array.isArray(data.response?.docs) ? data.response.docs : [];
    const items = await Promise.all(docs.map(async doc => {
      const identifier = String(doc.identifier || "");
      if (!/^[a-z0-9._-]{1,120}$/i.test(identifier)) return null;
      try {
        const metadata = await archiveJSON(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
        const allFiles = Array.isArray(metadata.files) ? metadata.files.filter(archiveSafeFile) : [];
        const zipFiles = allFiles.filter(file => archiveFileKind(file) === "zip" && Number(file.size || 0) <= ARCHIVE_MAX_FILE).slice(0, 5).map(file => ({
          name: file.name, size: Number(file.size) || 0, format: archiveText(file.format, 60)
        }));
        const audioFiles = allFiles.filter(file => archiveFileKind(file) === "audio")
          .sort((a, b) => String(a.name).localeCompare(String(b.name)))
          .slice(0, 24).map(file => ({ name: file.name, size: Number(file.size) || 0, format: archiveText(file.format, 60) }));
        return {
          id: identifier,
          title: archiveText(doc.title || identifier, 160),
          creator: archiveText(doc.creator, 100),
          year: archiveText(doc.year, 20),
          description: archiveText(doc.description, 220),
          mediatype: archiveText(doc.mediatype, 30),
          pageUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
          zipFiles, audioFiles
        };
      } catch {
        return {
          id: identifier,
          title: archiveText(doc.title || identifier, 160),
          creator: archiveText(doc.creator, 100),
          year: archiveText(doc.year, 20),
          description: archiveText(doc.description, 220),
          mediatype: archiveText(doc.mediatype, 30),
          pageUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
          zipFiles: [], audioFiles: []
        };
      }
    }));
    json(res, 200, { query: rawQuery, total: Number(data.response?.numFound) || items.filter(Boolean).length, items: items.filter(Boolean) });
  } catch (error) {
    json(res, 502, { error: error.message || "Could not search Internet Archive right now." });
  }
}
async function downloadArchiveFile(url, res) {
  const identifier = String(url.searchParams.get("identifier") || "");
  const fileName = String(url.searchParams.get("file") || "");
  if (!/^[a-z0-9._-]{1,120}$/i.test(identifier) || !fileName || fileName.length > 512 || fileName.includes("\\") || fileName.includes("\0")) {
    return json(res, 400, { error: "Invalid Archive item or file." });
  }
  try {
    const metadata = await archiveJSON(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
    const file = (metadata.files || []).find(entry => archiveSafeFile(entry) && entry.name === fileName);
    const kind = archiveFileKind(file);
    if (!file || !kind) return json(res, 404, { error: "That downloadable ZIP or audio file was not found in this Archive item." });
    const size = Number(file.size) || 0;
    if (size > ARCHIVE_MAX_FILE) return json(res, 413, { error: "This file is larger than the 1 GB in-game download limit." });
    const encodedName = fileName.split("/").map(part => encodeURIComponent(part)).join("/");
    const remoteUrl = `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedName}`;
    const response = await fetch(remoteUrl, {
      headers: { "User-Agent": "NEONARENA-by-GamerDAC/1.9.56 (Internet Archive file download)" },
      redirect: "follow", signal: AbortSignal.timeout(4 * 60 * 60 * 1000)
    });
    if (!response.ok || !response.body) return json(res, 502, { error: `Archive file download failed (${response.status}).` });
    const headers = {
      "Content-Type": kind === "zip" ? "application/zip" : (mime[path.extname(fileName).toLowerCase()] || "application/octet-stream"),
      "Content-Disposition": contentDisposition(path.basename(fileName), "attachment"),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store"
    };
    if (size > 0) headers["Content-Length"] = size;
    res.writeHead(200, headers);
    let streamed = 0;
    const limiter = new Transform({ transform(chunk, encoding, callback) {
      streamed += chunk.length;
      if (streamed > ARCHIVE_MAX_FILE) callback(new Error("Archive download exceeded the 1 GB limit."));
      else callback(null, chunk);
    }});
    limiter.on("error", () => res.destroy());
    Readable.fromWeb(response.body).on("error", () => res.destroy()).pipe(limiter).pipe(res);
  } catch (error) {
    if (!res.headersSent) json(res, 502, { error: error.message || "Could not retrieve the Archive file." });
    else res.destroy();
  }
}

async function searchGeneralArchive(url, res) {
  const rawQuery = String(url.searchParams.get("q") || "").trim();
  if (rawQuery.length < 2) return json(res, 400, { error: "Enter at least two characters to search." });
  if (rawQuery.length > 100) return json(res, 400, { error: "Search terms must be 100 characters or fewer." });
  const terms = rawQuery.replace(/[^a-z0-9\s]/gi, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 8).join(" AND ");
  if (!terms) return json(res, 400, { error: "Use letters or numbers in the search." });
  const api = new URL("https://archive.org/advancedsearch.php");
  api.searchParams.set("q", `(${terms}) AND (mediatype:texts OR mediatype:software OR mediatype:data OR mediatype:image OR mediatype:movies OR mediatype:collection)`);
  ["identifier", "title", "creator", "year", "description", "mediatype"].forEach(field => api.searchParams.append("fl[]", field));
  api.searchParams.set("rows", "12"); api.searchParams.set("page", "1"); api.searchParams.set("output", "json");
  try {
    const data = await archiveJSON(api);
    const docs = Array.isArray(data.response?.docs) ? data.response.docs : [];
    const items = await Promise.all(docs.map(async doc => {
      const identifier = archiveIdentifier(doc.identifier);
      if (!identifier) return null;
      try {
        const metadata = await archiveJSON(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
        const files = (Array.isArray(metadata.files) ? metadata.files : []).filter(archiveGeneralFile)
          .sort((a, b) => (Number(a.size) || 0) - (Number(b.size) || 0)).slice(0, 8)
          .map(file => ({ name: file.name, size: Number(file.size), format: archiveText(file.format, 60) }));
        return {
          id: identifier, title: archiveText(doc.title || identifier, 160), creator: archiveText(doc.creator, 100),
          year: archiveText(doc.year, 20), description: archiveText(doc.description, 220),
          mediatype: archiveText(doc.mediatype, 30), pageUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`, files
        };
      } catch {
        return { id: identifier, title: archiveText(doc.title || identifier, 160), creator: archiveText(doc.creator, 100),
          year: archiveText(doc.year, 20), description: archiveText(doc.description, 220),
          mediatype: archiveText(doc.mediatype, 30), pageUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`, files: [] };
      }
    }));
    json(res, 200, { query: rawQuery, total: Number(data.response?.numFound) || items.filter(Boolean).length, items: items.filter(Boolean) });
  } catch (error) {
    json(res, 502, { error: error.message || "Could not search the public file catalog right now." });
  }
}
async function listGeneralArchiveFiles(url, res) {
  const identifier = archiveIdentifier(url.searchParams.get("identifier"));
  if (!identifier) return json(res, 400, { error: "Enter a valid Internet Archive item ID or archive.org item URL." });
  try {
    const metadata = await archiveJSON(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
    const files = (Array.isArray(metadata.files) ? metadata.files : []).filter(archiveGeneralFile)
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
      .slice(0, 100).map(file => ({ name: file.name, size: Number(file.size), format: archiveText(file.format, 60) }));
    json(res, 200, { id: identifier, title: archiveText(metadata.metadata?.title || identifier, 160),
      pageUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`, files });
  } catch (error) {
    json(res, 502, { error: error.message || "Could not list files for this Archive item." });
  }
}
async function downloadGeneralArchiveFile(url, res) {
  const identifier = archiveIdentifier(url.searchParams.get("identifier"));
  const fileName = String(url.searchParams.get("file") || "");
  if (!identifier || !fileName || fileName.length > 512 || fileName.includes("\\") || fileName.includes("\0") || fileName.split("/").includes(".."))
    return json(res, 400, { error: "Invalid Archive item or file." });
  try {
    const metadata = await archiveJSON(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
    const file = (metadata.files || []).find(entry => archiveGeneralFile(entry) && entry.name === fileName);
    if (!file) return json(res, 404, { error: "That file is not in the public, supported download list for this Archive item." });
    const size = Number(file.size);
    if (!Number.isFinite(size) || size <= 0 || size > GENERAL_DOWNLOAD_MAX)
      return json(res, 413, { error: "General-file downloads are limited to 1 GB per file." });
    const encodedName = fileName.split("/").map(part => encodeURIComponent(part)).join("/");
    const remoteUrl = `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedName}`;
    const response = await fetch(remoteUrl, { headers: { "User-Agent": "NEONARENA-by-GamerDAC/1.9.56 (public file download helper)" },
      redirect: "follow", signal: AbortSignal.timeout(4 * 60 * 60 * 1000) });
    if (!response.ok || !response.body) return json(res, 502, { error: `Archive file download failed (${response.status}).` });
    const extension = path.extname(fileName).toLowerCase();
    res.writeHead(200, { "Content-Type": mime[extension] || "application/octet-stream",
      "Content-Disposition": contentDisposition(path.basename(fileName), "attachment"),
      "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
    let streamed = 0;
    const limiter = new Transform({ transform(chunk, encoding, callback) {
      streamed += chunk.length;
      if (streamed > GENERAL_DOWNLOAD_MAX) callback(new Error("General-file download exceeded the 1 GB limit."));
      else callback(null, chunk);
    }});
    limiter.on("error", () => res.destroy());
    Readable.fromWeb(response.body).on("error", () => res.destroy()).pipe(limiter).pipe(res);
  } catch (error) {
    if (!res.headersSent) json(res, 502, { error: error.message || "Could not retrieve the public file." });
    else res.destroy();
  }
}
async function searchWeb(url, res) {
  const query = String(url.searchParams.get("q") || "").trim();
  if (query.length < 2) return json(res, 400, { error: "Enter at least two characters to search." });
  if (query.length > 120) return json(res, 400, { error: "Search terms must be 120 characters or fewer." });
  try {
    const endpoint = new URL("https://html.duckduckgo.com/html/");
    endpoint.searchParams.set("q", query);
    const response = await fetch(endpoint, { headers: { "User-Agent": "Mozilla/5.0 (compatible; NEONARENA-by-GamerDAC/1.9.56; web search)",
      "Accept": "text/html" }, signal: AbortSignal.timeout(18000) });
    if (!response.ok) throw new Error(`Search provider returned ${response.status}.`);
    const html = await response.text();
    const anchors = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
    const matches = anchors.filter(match => /class=["'][^"']*(?:result__a|result-link)[^"']*["']/i.test(match[1]) && /href=["'][^"']+["']/i.test(match[1]));
    const results = matches.slice(0, 12).map((match, index) => {
      const hrefMatch = match[1].match(/href=["']([^"']+)["']/i);
      let href = (hrefMatch?.[1] || "").replace(/&amp;/g, "&");
      try {
        const parsed = new URL(href.startsWith("//") ? `https:${href}` : href, "https://html.duckduckgo.com");
        if ((parsed.hostname === "duckduckgo.com" || parsed.hostname.endsWith(".duckduckgo.com")) && parsed.searchParams.has("uddg")) href = parsed.searchParams.get("uddg");
        else href = parsed.href;
      } catch { return null; }
      if (!/^https?:\/\//i.test(href)) return null;
      const nextIndex = index + 1 < matches.length ? matches[index + 1].index : Math.min(html.length, match.index + 5000);
      const chunk = html.slice(match.index, nextIndex);
      const snippetMatch = chunk.match(/class=["'][^"']*(?:result__snippet|result-snippet)[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|td|div)>/i);
      return { title: decodeHtml(match[2]).slice(0, 180), url: href, snippet: decodeHtml(snippetMatch?.[1] || "").slice(0, 320) };
    }).filter(item => item && item.title && item.url);
    json(res, 200, { query, results });
  } catch (error) {
    json(res, 502, { error: error.message || "Web search is temporarily unavailable." });
  }
}

function sanitizeArena(value) {
  if (!value || typeof value !== "object") return null;
  const number = (v, fallback, min, max) => Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Number(v))) : fallback;
  const color = (v, fallback) => Number.isInteger(Number(v)) ? (Number(v) & 0xffffff) : fallback;
  const themeIn = value.theme && typeof value.theme === "object" ? value.theme : {};
  const theme = {
    background: color(themeIn.background, 0x080f20), floor: color(themeIn.floor, 0x17233a),
    grid: color(themeIn.grid, 0x1e8396), wall: color(themeIn.wall, 0x1a3650), accent: color(themeIn.accent, 0x54f6ff)
  };
  const obstacles = Array.isArray(value.obstacles) ? value.obstacles.slice(0, 100).map(item => ({
    x: number(item?.x, 0, -56, 56), z: number(item?.z, 0, -56, 56),
    width: number(item?.width, 3, 0.8, 18), depth: number(item?.depth, 3, 0.8, 18),
    height: number(item?.height, 2.5, 0.5, 14), elevation: number(item?.elevation, 0, 0, 12), color: color(item?.color, 0x174d65),
    shape: ["crate", "pillar", "barrier", "ramp", "jump-pad", "spire", "launch-pad", "speed-pad", "heal-station", "portal", "turret", "shield-dome", "laser-wall", "gravity-well"].includes(item?.shape) ? item.shape : "crate",
    rotation: number(item?.rotation, 0, -Math.PI * 4, Math.PI * 4)
  })) : [];
  const botSpawners = Array.isArray(value.botSpawners) ? value.botSpawners.slice(0, 12).map(item => ({
    x: number(item?.x, 0, -54, 54), z: number(item?.z, 0, -54, 54), count: number(item?.count, 2, 1, 4)
  })) : [];
  const itemSpawners = Array.isArray(value.itemSpawners) ? value.itemSpawners.slice(0, 20).map(item => ({
    x: number(item?.x, 0, -54, 54), z: number(item?.z, 0, -54, 54),
    kind: item?.kind === "token" ? "token" : "coin", interval: number(item?.interval, 22, 8, 90)
  })) : [];
  const name = String(value.name || "NEONARENA by GamerDAC").replace(/[^a-z0-9 _-]/gi, "").trim().slice(0, 24) || "NEONARENA by GamerDAC";
  const id = String(value.id || "custom-arena").replace(/[^a-z0-9_-]/gi, "").slice(0, 40) || "custom-arena";
  return { id, name, description: "Shared room arena", theme, obstacles, botSpawners, itemSpawners };
}


function cleanForumText(value,max){
  return String(value||"").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"").trim().slice(0,max);
}
const guestForumThreads=[];
const guestForumReports=[];
let guestForumNextId=1;
async function handleForum(req,res,route,url){
  const displayName=value=>cleanForumText(value,16).replace(/[^a-z0-9 _-]/gi,"").trim().slice(0,16)||"GUEST";
  if(req.method==="GET"&&route==="/api/forum/threads"){
    const category=cleanForumText(url.searchParams.get("category"),24);
    const threads=guestForumThreads.filter(t=>!category||category==="ALL"||t.category===category).slice().sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,60).map(t=>({id:t.id,username:t.username,category:t.category,title:t.title,body:t.body,created_at:t.created_at,reply_count:t.replies.length}));
    return json(res,200,{threads});
  }
  if(req.method==="GET"&&route==="/api/forum/thread"){
    const id=Number(url.searchParams.get("id")),thread=guestForumThreads.find(t=>t.id===id);
    if(!thread)return json(res,404,{error:"Discussion not found."});
    const {replies,...publicThread}=thread;return json(res,200,{thread:publicThread,replies});
  }
  if(req.method==="POST"&&route==="/api/forum/threads"){
    const body=await readJsonBody(req,8000),title=cleanForumText(body.title,90),content=cleanForumText(body.body,3000);
    const categories=new Set(["GENERAL","LOOKING FOR PLAYERS","BUG REPORTS","IDEAS & FEEDBACK","SHOWCASE"]);
    const category=categories.has(String(body.category||"").toUpperCase())?String(body.category).toUpperCase():"GENERAL";
    if(title.length<4||content.length<10)return json(res,400,{error:"Add a title (at least 4 characters) and a message (at least 10 characters)."});
    const username=displayName(body.username),now=Date.now();
    if(guestForumThreads.filter(t=>t.username===username&&now-new Date(t.created_at).getTime()<3600000).length>=5)return json(res,429,{error:"You can start up to 5 discussions per hour with this callsign."});
    const thread={id:guestForumNextId++,username,category,title,body:content,created_at:new Date(now).toISOString(),replies:[]};guestForumThreads.unshift(thread);if(guestForumThreads.length>200)guestForumThreads.pop();
    return json(res,201,{ok:true,id:thread.id,createdAt:thread.created_at});
  }
  const replyMatch=route.match(/^\/api\/forum\/threads\/(\d+)\/replies$/);
  if(req.method==="POST"&&replyMatch){
    const thread=guestForumThreads.find(t=>t.id===Number(replyMatch[1]));if(!thread)return json(res,404,{error:"Discussion not found."});
    const body=await readJsonBody(req,5000),content=cleanForumText(body.body,1500);if(content.length<2)return json(res,400,{error:"Write a little more before posting."});
    const username=displayName(body.username),now=Date.now();if(thread.replies.filter(r=>r.username===username&&now-new Date(r.created_at).getTime()<3600000).length>=20)return json(res,429,{error:"Reply limit reached. Try again later."});
    const reply={id:guestForumNextId++,username,body:content,created_at:new Date(now).toISOString()};thread.replies.push(reply);thread.updated_at=reply.created_at;return json(res,201,{ok:true,id:reply.id,createdAt:reply.created_at});
  }
  const reportMatch=route.match(/^\/api\/forum\/(threads|replies)\/(\d+)\/report$/);
  if(req.method==="POST"&&reportMatch){
    const body=await readJsonBody(req,2000),reason=cleanForumText(body.reason,300);if(reason.length<3)return json(res,400,{error:"Please describe the issue briefly."});
    guestForumReports.push({kind:reportMatch[1],id:Number(reportMatch[2]),reason,username:displayName(body.username),created_at:new Date().toISOString()});
    return json(res,201,{ok:true,message:"Report sent to the moderation queue."});
  }
  return json(res,404,{error:"Forum endpoint not found."});
}



async function handleDailyStreakApi(req,res,clean){
  const user=await authenticatedUser(req);if(!user)return json(res,401,{error:"Sign in to collect daily rewards."});
  const uid=user.id;const today=new Date().toISOString().slice(0,10);
  const rewards=[100,150,200,250,300,400,500];
  const rows=await supabaseAdmin(`player_daily_streaks?user_id=eq.${uid}&select=user_id,current_streak,best_streak,last_claim_date`);
  const current=rows?.[0]||{current_streak:0,best_streak:0,last_claim_date:null};
  const claimed=current.last_claim_date===today;
  const nextStreak=current.last_claim_date===today?Math.max(1,Number(current.current_streak)||1):(current.last_claim_date===new Date(Date.now()-86400000).toISOString().slice(0,10)?(Number(current.current_streak)||0)+1:1);
  if(req.method==="GET"&&clean==="/api/daily-streak"){const active=claimed||current.last_claim_date===new Date(Date.now()-86400000).toISOString().slice(0,10);const displayStreak=active?nextStreak:0;return json(res,200,{streak:displayStreak,best:Math.max(Number(current.best_streak)||0,displayStreak),claimedToday:claimed,reward:rewards[(Math.max(1,displayStreak+1)-1)%7],nextReward:rewards[(displayStreak+1)%7]});}
  if(req.method==="POST"&&clean==="/api/daily-streak/claim"){
    if(claimed)return json(res,409,{error:"Today's reward has already been collected.",streak:nextStreak});
    const streak=nextStreak,reward=rewards[(streak-1)%7];
    await supabaseAdmin(`player_daily_streaks?on_conflict=user_id`,{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({user_id:uid,current_streak:streak,best_streak:Math.max(Number(current.best_streak)||0,streak),last_claim_date:today})});
    const saves=await supabaseAdmin(`player_saves?user_id=eq.${uid}&select=coins,total_xp,career_profile`);const save=saves?.[0]||{coins:0,total_xp:0,career_profile:{}};const coins=Math.min(1000000000,Math.max(0,Number(save.coins)||0)+reward);
    await supabaseAdmin(`player_saves?on_conflict=user_id`,{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({user_id:uid,coins,total_xp:Math.max(0,Number(save.total_xp)||0),career_profile:save.career_profile||{}})});
    return json(res,200,{ok:true,streak,best:Math.max(Number(current.best_streak)||0,streak),claimedToday:true,reward,coins});
  }
  return json(res,404,{error:"Daily streak endpoint not found."});
}

async function handleFriendsApi(req,res,clean,url){
  const user=await authenticatedUser(req);if(!user)return json(res,401,{error:"Sign in to use Friends."});
  const uid=user.id;
  const profile=async id=>(await supabaseAdmin(`player_profiles?user_id=eq.${id}&select=user_id,username`))?.[0]||{user_id:id,username:"PLAYER"};
  if(req.method==="GET"&&clean==="/api/friends"){
    const rows=await supabaseAdmin(`player_friendships?or=(requester_id.eq.${uid},addressee_id.eq.${uid})&select=*`);
    const friends=[],incoming=[],outgoing=[];
    for(const row of rows||[]){const other=row.requester_id===uid?row.addressee_id:row.requester_id;const p=await profile(other);const item={id:other,username:p.username||"PLAYER",status:row.status,online:activeAccountSockets.has(other)};if(row.status==="accepted")friends.push(item);else if(row.addressee_id===uid)incoming.push(item);else outgoing.push(item);}
    return json(res,200,{friends,incoming,outgoing});
  }
  if(req.method==="GET"&&clean==="/api/friends/search"){
    const q=String(url.searchParams.get("q")||"").trim().replace(/[%,()]/g,"").slice(0,16);if(q.length<2)return json(res,200,{players:[]});
    const rows=await supabaseAdmin(`player_profiles?username=ilike.*${encodeURIComponent(q)}*&user_id=neq.${uid}&select=user_id,username&limit=12`);
    const links=await supabaseAdmin(`player_friendships?or=(requester_id.eq.${uid},addressee_id.eq.${uid})&select=requester_id,addressee_id,status`);
    const map=new Map((links||[]).map(x=>[x.requester_id===uid?x.addressee_id:x.requester_id,x.status]));
    return json(res,200,{players:(rows||[]).map(x=>({id:x.user_id,username:x.username,status:map.get(x.user_id)||"none"}))});
  }
  if(req.method==="POST"&&clean==="/api/friends/request"){
    const b=await readJsonBody(req,2000),target=String(b.userId||"");if(!/^[0-9a-f-]{36}$/i.test(target)||target===uid)return json(res,400,{error:"Choose a valid player."});
    const exists=await supabaseAdmin(`player_friendships?or=(and(requester_id.eq.${uid},addressee_id.eq.${target}),and(requester_id.eq.${target},addressee_id.eq.${uid}))&select=id,status`);
    if(exists?.length)return json(res,409,{error:"A friend request or friendship already exists."});
    await supabaseAdmin("player_friendships",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({requester_id:uid,addressee_id:target,status:"pending"})});return json(res,201,{ok:true});
  }
  const accept=clean.match(/^\/api\/friends\/([^/]+)\/accept$/);
  if(req.method==="POST"&&accept){const target=accept[1];await supabaseAdmin(`player_friendships?requester_id=eq.${target}&addressee_id=eq.${uid}&status=eq.pending`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"accepted"})});return json(res,200,{ok:true});}
  const remove=clean.match(/^\/api\/friends\/([^/]+)$/);
  if(req.method==="DELETE"&&remove){const target=remove[1];await supabaseAdmin(`player_friendships?or=(and(requester_id.eq.${uid},addressee_id.eq.${target}),and(requester_id.eq.${target},addressee_id.eq.${uid}))`,{method:"DELETE"});return json(res,200,{ok:true});}
  const messages=clean.match(/^\/api\/friends\/([^/]+)\/messages$/);
  if(messages){const other=messages[1];const linked=await supabaseAdmin(`player_friendships?or=(and(requester_id.eq.${uid},addressee_id.eq.${other}),and(requester_id.eq.${other},addressee_id.eq.${uid}))&status=eq.accepted&select=id`);if(!linked?.length)return json(res,403,{error:"You can only message accepted friends."});
    if(req.method==="GET"){const rows=await supabaseAdmin(`player_messages?or=(and(sender_id.eq.${uid},recipient_id.eq.${other}),and(sender_id.eq.${other},recipient_id.eq.${uid}))&select=id,sender_id,recipient_id,body,created_at&order=created_at.asc&limit=100`);return json(res,200,{messages:rows||[]});}
    if(req.method==="POST"){const b=await readJsonBody(req,2000),body=String(b.body||"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,500);if(!body)return json(res,400,{error:"Type a message first."});await supabaseAdmin("player_messages",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({sender_id:uid,recipient_id:other,body})});return json(res,201,{ok:true});}
  }
  return json(res,404,{error:"Friends endpoint not found."});
}

const server = http.createServer((req, res) => {
  let clean;
  try { clean = decodeURIComponent((req.url || "/").split("?")[0]); }
  catch { res.writeHead(400); return res.end("Bad request"); }

  if (req.method === "GET" && clean === "/health") return json(res, 200, { ok: true, service: "neon-arena", supabaseConfigured });
  if (clean.startsWith("/api/auth/") || clean.startsWith("/api/player/") || clean.startsWith("/api/admin/")) return void handleAuthApi(req, res, clean);
  if (clean.startsWith("/api/daily-streak")) return void handleDailyStreakApi(req,res,clean).catch(error=>{console.error("Daily streak API error:",error.message);if(!res.headersSent)json(res,500,{error:"Daily reward service is temporarily unavailable."});});
  if (clean.startsWith("/api/friends")) return void handleFriendsApi(req,res,clean,new URL(req.url,`http://${req.headers.host||"localhost"}`)).catch(error=>{console.error("Friends API error:",error.message);if(!res.headersSent)json(res,500,{error:"Friends service is temporarily unavailable."});});
  if (clean.startsWith("/api/forum/")) return void handleForum(req,res,clean,new URL(req.url,`http://${req.headers.host||"localhost"}`)).catch(error=>{
    console.error("Forum API error:",error.message);
    if(!res.headersSent)json(res,500,{error:"Community forum error. Please try again shortly."});
  });

  if (req.method === "GET" && clean === "/api/archive/search") return void searchArchive(new URL(req.url, `http://${req.headers.host || "localhost"}`), res);
  if (req.method === "GET" && clean === "/api/archive/file") return void downloadArchiveFile(new URL(req.url, `http://${req.headers.host || "localhost"}`), res);
  if (req.method === "GET" && clean === "/api/search/web") return void searchWeb(new URL(req.url, `http://${req.headers.host || "localhost"}`), res);
  if (req.method === "GET" && clean === "/api/archive/general-search") return void searchGeneralArchive(new URL(req.url, `http://${req.headers.host || "localhost"}`), res);
  if (req.method === "GET" && clean === "/api/archive/general-item") return void listGeneralArchiveFiles(new URL(req.url, `http://${req.headers.host || "localhost"}`), res);
  if (req.method === "GET" && clean === "/api/archive/general-file") return void downloadGeneralArchiveFile(new URL(req.url, `http://${req.headers.host || "localhost"}`), res);


  if (req.method === "GET" && clean === "/api/homes") {
    const homes = sharedHomes.map(home => { const days=Math.max(0,(Date.now()-(home.lastMaintainedAt||home.updatedAt||Date.now()))/86400000); if(days>7&&!home.destroyed){const defenses=home.defenses||[];const reduction=(defenses.includes("cameras")?1:0)+(defenses.includes("laserFence")?2:0)+(defenses.includes("shield")?3:0)+(defenses.includes("reinforcedDoor")?1:0);home.health=Math.max(0,(home.health??100)-Math.floor((days-7)*Math.max(2,8-reduction)));if(home.health<=0)home.destroyed=true;} return ({ id: home.id, ownerKey: home.ownerKey, accountId: home.accountId||null, name: home.name, frags: home.frags, upgrades: home.upgrades, rank: home.rank, decor: home.decor, interior: home.interior || [], defenses:home.defenses||[], buildMaterials:home.buildMaterials||{wood:0,stone:0,dirt:0}, health:home.health??100,destroyed:!!home.destroyed, updatedAt: home.updatedAt, rating: home.ratings?.length ? Math.round(home.ratings.reduce((a,b)=>a+b,0)/home.ratings.length*10)/10 : 0, ratingCount: home.ratings?.length || 0, visits: home.visits || 0, raidAlerts:home.raidAlerts||0 }); });
    persistHomes();
    homes.sort((a,b) => (b.ratingCount ? b.rating : 0) - (a.ratingCount ? a.rating : 0) || (b.visits||0)-(a.visits||0) || b.updatedAt-a.updatedAt);
    return json(res, 200, { homes: homes.slice(0, 60) });
  }
  if (req.method === "POST" && clean === "/api/homes/publish") {
    return void (async()=>{
      const body=await readJsonBody(req);
      const home=cleanHome(body);if(!home)return json(res,400,{error:"Invalid home data. Refresh and try again."});
      // Browser-generated owner key allows homes without registration.
      home.accountId=null;
      let existing=sharedHomes.find(h=>String(h.ownerKey||"")===String(home.ownerKey));
      if(existing){const keep={health:existing.health??100,lastMaintainedAt:existing.lastMaintainedAt||Date.now(),destroyed:!!existing.destroyed,raidCooldowns:existing.raidCooldowns||{},ratings:existing.ratings||[],voters:existing.voters||[],visits:existing.visits||0};Object.assign(existing,home,keep);if(existing.destroyed){existing.destroyed=false;existing.health=100;existing.lastMaintainedAt=Date.now();existing.decor=[];existing.interior=[];existing.upgrades=0;}}
      else{existing={id:crypto.randomUUID(),...home,health:100,lastMaintainedAt:Date.now(),destroyed:false,raidCooldowns:{},ratings:[],voters:[],visits:0};sharedHomes.push(existing);}
      existing.updatedAt=Date.now();persistHomes();return json(res,200,{ok:true,id:existing.id,accountId:null});
    })().catch(err=>{if(!res.headersSent)json(res,err.message==="Request too large"?413:400,{error:err.message});});
  }
  const homeAction = clean.match(/^\/api\/homes\/([a-f0-9-]+)\/(visit|rate|raid|maintain)$/i);
  if (req.method === "POST" && homeAction) {
    return void (async()=>{
      const body=await readJsonBody(req,4000);
      const home=sharedHomes.find(h=>h.id===homeAction[1]);if(!home)return json(res,404,{error:"Home not found."});
      if(homeAction[2]==="maintain"&&String(home.ownerKey||"")!==String(body?.ownerKey||""))return json(res,403,{error:"Only the browser that created this home can maintain it."});
      const voter=String(body?.voter||"").replace(/[^a-z0-9_-]/gi,"").slice(0,64);
      if(homeAction[2]==="raid"){
        const raider=String(body?.raiderKey||"").replace(/[^a-z0-9_-]/gi,"").slice(0,64);
        if(raider.length<16||raider===home.ownerKey)return json(res,403,{error:"You cannot raid your own home."});
        if(home.destroyed)return json(res,409,{error:"This home is already destroyed."});
        home.raidCooldowns||={};const last=home.raidCooldowns[raider]||0;
        if(Date.now()-last<12*3600000)return json(res,429,{error:"You can raid this home once every 12 hours."});
        home.raidCooldowns[raider]=Date.now();home.raidAlerts=(home.raidAlerts||0)+1;
        const defenses=home.defenses||[],turretBlocks=defenses.includes("turret")&&Math.random()<0.35;
        if(turretBlocks){persistHomes();return json(res,200,{ok:true,blocked:true,damage:0,health:home.health??100,destroyed:false});}
        const reduction=(defenses.includes("cameras")?3:0)+(defenses.includes("laserFence")?5:0)+(defenses.includes("shield")?9:0)+(defenses.includes("reinforcedDoor")?4:0);
        const damage=Math.max(5,25-reduction);home.health=Math.max(0,(home.health??100)-damage);if(home.health===0)home.destroyed=true;
        persistHomes();return json(res,200,{ok:true,blocked:false,damage,health:home.health,destroyed:home.destroyed});
      }
      if(homeAction[2]==="maintain"){home.health=100;home.destroyed=false;home.lastMaintainedAt=Date.now();persistHomes();return json(res,200,{ok:true,health:100});}
      if(homeAction[2]==="visit"){if(home.destroyed)return json(res,410,{error:"This home has been destroyed."});home.visits=Math.min(10000000,(home.visits||0)+1);persistHomes();return json(res,200,{ok:true,visits:home.visits});}
      const score=Math.max(1,Math.min(5,Math.floor(Number(body?.score)||0)));
      if(voter.length<16||voter===home.ownerKey)return json(res,403,{error:"You cannot rate your own home."});
      home.voters||=[];home.ratings||=[];if(home.voters.includes(voter))return json(res,409,{error:"You already rated this home."});
      home.voters.push(voter);home.ratings.push(score);persistHomes();
      return json(res,200,{ok:true,rating:Math.round(home.ratings.reduce((a,b)=>a+b,0)/home.ratings.length*10)/10,ratingCount:home.ratings.length});
    })().catch(err=>{if(!res.headersSent)json(res,400,{error:err.message});});
  }


  if (req.method === "GET" && clean === "/api/files") {
    return json(res, 200, { files: [...sharedFiles].sort((a, b) => b.createdAt - a.createdAt).map(publicFile) });
  }

  if (req.method === "POST" && clean === "/api/files") {
    if (!FILE_UPLOADS_ENABLED) { json(res, 403, { error: "File uploads are disabled on this public multiplayer server." }); req.resume(); return; }
    const declaredLength = Number(req.headers["content-length"]);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_UPLOAD) {
      json(res, 413, { error: "Files must be 2 GB or smaller." });
      req.resume();
      return;
    }
    const id = crypto.randomUUID();
    const name = safeFileName(decodeHeader(req.headers["x-file-name"]) || "shared-file");
    const ext = path.extname(name).toLowerCase();
    const kind = String(req.headers["x-file-kind"] || "").toLowerCase() === "music" && audioExtensions.has(ext) ? "music" : "file";
    const typeHeader = safeMime(req.headers["x-file-type"]);
    const type = typeHeader === "application/octet-stream" ? (mime[ext] || typeHeader) : typeHeader;
    const owner = safeName(decodeHeader(req.headers["x-owner"]) || "LAN USER");
    const diskPath = path.join(DATA_DIR, id);
    let total = 0;
    let responded = false;
    const limiter = new Transform({
      transform(chunk, encoding, callback) {
        total += chunk.length;
        if (total > MAX_UPLOAD) callback(new Error("UPLOAD_LIMIT"));
        else callback(null, chunk);
      }
    });
    const output = fs.createWriteStream(diskPath, { flags: "wx" });
    const fail = error => {
      if (responded) return;
      responded = true;
      limiter.destroy();
      output.destroy();
      fs.rm(diskPath, { force: true }, () => {});
      if (error && error.message === "UPLOAD_LIMIT") json(res, 413, { error: "Files must be 2 GB or smaller." });
      else json(res, 500, { error: "The file could not be saved." });
    };
    limiter.on("error", fail);
    output.on("error", fail);
    req.on("error", fail);
    output.on("finish", () => {
      if (responded) return;
      responded = true;
      const entry = { id, name, type, size: total, createdAt: Date.now(), owner, kind };
      sharedFiles.push(entry);
      try { persistFiles(); }
      catch {
        sharedFiles = sharedFiles.filter(f => f.id !== id);
        fs.rm(diskPath, { force: true }, () => {});
        return json(res, 500, { error: "The shared-file index could not be saved." });
      }
      const payload = { type: "file-added", file: publicFile(entry) };
      const encoded = JSON.stringify(payload);
      for (const client of wss.clients) if (client.readyState === 1) client.send(encoded);
      json(res, 201, { file: publicFile(entry) });
    });
    req.pipe(limiter).pipe(output);
    return;
  }

  const fileMatch = clean.match(/^\/api\/files\/([a-f0-9-]{36})$/i);
  if ((req.method === "GET" || req.method === "HEAD") && fileMatch) {
    const entry = sharedFiles.find(f => f.id === fileMatch[1]);
    if (!entry) { res.writeHead(404); return res.end("File not found"); }
    if (path.extname(entry.name).toLowerCase() === ".zip" && Number(entry.size) > MAX_DOWNLOAD_ZIP)
      return json(res, 413, { error: "ZIP downloads are limited to 1 GB." });
    const diskPath = path.join(DATA_DIR, entry.id);
    fs.stat(diskPath, (statErr, stat) => {
      if (statErr || !stat.isFile()) { res.writeHead(404); return res.end("File not found"); }
      const inline = new URL(req.url, `http://${req.headers.host || "localhost"}`).searchParams.get("inline") === "1" && entry.kind === "music" && String(entry.type).startsWith("audio/");
      const range = req.headers.range;
      const headers = {
        "Content-Type": inline ? safeMime(entry.type) : "application/octet-stream",
        "Content-Disposition": contentDisposition(entry.name, inline ? "inline" : "attachment"),
        "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      };
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (!match || (!match[1] && !match[2])) { res.writeHead(416, { "Content-Range": `bytes */${stat.size}` }); return res.end(); }
        let start = match[1] ? Number(match[1]) : Math.max(0, stat.size - Number(match[2]));
        let end = match[2] && match[1] ? Number(match[2]) : stat.size - 1;
        if (!match[1] && match[2]) end = stat.size - 1;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= stat.size || end < start) {
          res.writeHead(416, { "Content-Range": `bytes */${stat.size}` }); return res.end();
        }
        end = Math.min(end, stat.size - 1);
        headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
        headers["Content-Length"] = end - start + 1;
        res.writeHead(206, headers);
        if (req.method === "HEAD") return res.end();
        fs.createReadStream(diskPath, { start, end }).pipe(res);
        return;
      }
      headers["Content-Length"] = stat.size;
      res.writeHead(200, headers);
      if (req.method === "HEAD") return res.end();
      fs.createReadStream(diskPath).pipe(res);
    });
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD, POST" });
    return res.end("Method not allowed");
  }

  let requested = clean === "/" ? "/index.html" : clean;
  const file = path.resolve(PUBLIC, "." + requested);
  if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end("Forbidden"); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": mime[path.extname(file).toLowerCase()] || "application/octet-stream", "X-Content-Type-Options": "nosniff" });
    if (req.method === "HEAD") return res.end();
    res.end(data);
  });
});

function decodeHeader(value) {
  if (Array.isArray(value)) value = value[0];
  try { return decodeURIComponent(String(value || "")); } catch { return ""; }
}

const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
const players = new Map();
const currentMusic = new Map();

const names = ["PIXEL", "NOVA", "ECHO", "BYTE", "ORBIT", "VEX"];
const MAX_PLAYERS_PER_ROOM = 12;
const MAX_TOTAL_PLAYERS = 120;
function normalizeRoomCode(value) {
  return String(value || "LOBBY").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12) || "LOBBY";
}
function publicPlayer(player) {
  return { id: player.id, name: player.name, x: player.x, y: player.y, z: player.z, rot: player.rot, color: player.color, sliding: !!player.sliding, voiceEnabled: !!player.voiceEnabled };
}
function refreshRoomDisplayNames(roomCode) {
  const roomPlayers=[...players.values()].filter(p=>p.roomCode===roomCode);
  const groups=new Map();
  for(const player of roomPlayers){const key=(player.requestedName||player.name).toLowerCase();if(!groups.has(key))groups.set(key,[]);groups.get(key).push(player);}
  const assigned={};
  for(const group of groups.values()){
    group.sort((a,b)=>a.joinedAt-b.joinedAt||a.id.localeCompare(b.id));
    group.forEach((player,index)=>{player.name=group.length>1?`${player.requestedName}${index+1}`:player.requestedName;assigned[player.id]=player.name;});
  }
  broadcast({type:"name-update",names:assigned},null,roomCode);
}
function broadcast(payload, except = null, roomCode = null) {
  const data = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client !== except && client.readyState === 1 && (!roomCode || client.roomCode === roomCode)) {
      try { client.send(data); } catch { /* A closing peer is ignored. */ }
    }
  }
}
wss.on("connection", async (ws, req) => {
  let authTicket = "";
  try { authTicket = new URL(req.url || "/", "http://localhost").searchParams.get("ticket") || ""; } catch {}
  const ticketData = wsTickets.get(authTicket);
  wsTickets.delete(authTicket);
  if (!ticketData || ticketData.expiresAt < Date.now() || !supabaseConfigured) {
    ws.close(1008, "Sign in to your NEONARENA account before joining online.");
    return;
  }
  const userId = ticketData.userId;
  if (activeAccountSockets.has(userId)) {
    ws.close(1008, "This account is already connected in another game session.");
    return;
  }
  try {
    const bans = await supabaseAdmin(`player_bans?user_id=eq.${userId}&select=reason,expires_at&order=created_at.desc&limit=5`);
    const activeBan = (bans || []).find(b => !b.expires_at || new Date(b.expires_at).getTime() > Date.now());
    if (activeBan) { ws.close(1008, `Account suspended: ${String(activeBan.reason || "Policy violation").slice(0, 100)}`); return; }
  } catch (error) {
    console.error("Account security check failed:", error.message);
    ws.close(1011, "Account security check is temporarily unavailable. Try again shortly.");
    return;
  }
  let requestedRoom = "LOBBY";
  try { requestedRoom = normalizeRoomCode(new URL(req.url || "/", "http://localhost").searchParams.get("room")); } catch { /* Keep the default room. */ }
  const roomSize = [...players.values()].filter(player => player.roomCode === requestedRoom).length;

  if (roomSize >= MAX_PLAYERS_PER_ROOM || players.size >= MAX_TOTAL_PLAYERS) {
    ws.close(1013, roomSize >= MAX_PLAYERS_PER_ROOM ? `Room is full (maximum ${MAX_PLAYERS_PER_ROOM} players).` : "The server is at capacity. Try again later.");
    return;
  }
  activeAccountSockets.set(userId, ws);

  const id = crypto.randomBytes(5).toString("hex");
  const initialName = names[Math.floor(Math.random() * names.length)];
  const player = {
    id,
    userId,
    roomCode: requestedRoom,
    name: initialName,
    requestedName: initialName,
    joinedAt: Date.now(),
    x: 0, y: 0, z: 0, rot: 0,
    color: Math.floor(Math.random() * 0xffffff),
    voiceEnabled: false
  };
  players.set(id, player);
  ws.playerId = id;
  ws.roomCode = requestedRoom;
  ws.lastStateAt = 0;
  ws.lastTagAt = 0;
  ws.lastChatAt = 0;
  ws.cheatStrikes = 0;
  ws.accountUserId = userId;

  ws.send(JSON.stringify({
    type: "welcome",
    id,
    userId,
    roomCode: requestedRoom,
    players: [...players.values()].filter(p => p.id !== id && p.roomCode === requestedRoom).map(publicPlayer),
    music: [...currentMusic.values()].filter(item => item.roomCode === requestedRoom).map(({ roomCode, ...item }) => item),
    arena: activeArenas.get(requestedRoom) || null,
    worldSeed: activeWorldSeeds.get(requestedRoom) || null,
    files: [...sharedFiles].sort((a, b) => b.createdAt - a.createdAt).slice(0, 40).map(publicFile)
  }));
  broadcast({ type: "join", player: publicPlayer(player) }, ws, requestedRoom);

  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    const current = players.get(id);
    if (!current || !msg || typeof msg !== "object") return;

    if (msg.type === "voice-status") {
      current.voiceEnabled = msg.enabled === true;
      broadcast({ type: "voice-status", id, name: current.name, enabled: current.voiceEnabled }, ws, requestedRoom);
    } else if (msg.type === "voice-signal") {
      const targetId = String(msg.target || "").slice(0, 32);
      const signal = msg.signal;
      if (!targetId || targetId === id || !signal || typeof signal !== "object") return;
      const signalType = String(signal.type || "");
      if (!["offer", "answer", "ice"].includes(signalType)) return;
      let encoded;
      try { encoded = JSON.stringify(signal); } catch { return; }
      if (encoded.length > 12000) return;
      const targetSocket = [...wss.clients].find(client => client.playerId === targetId && client.roomCode === requestedRoom && client.readyState === 1);
      if (targetSocket) targetSocket.send(JSON.stringify({ type: "voice-signal", from: id, signal }));
    } else if (msg.type === "chat" && typeof msg.text === "string") {
      const text = msg.text.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 240);
      const now = Date.now();
      if (!text || now - ws.lastChatAt < 650) return;
      ws.lastChatAt = now;
      broadcast({ type: "chat", id, name: current.name, text }, null, requestedRoom);
    } else if (msg.type === "emote" && typeof msg.emote === "string") {
      const allowed = new Set(["wave","gg","dance","taunt"]);
      if (!allowed.has(msg.emote)) return;
      broadcast({ type: "emote", id, name: current.name, emote: msg.emote }, null, requestedRoom);
    } else if (msg.type === "world-config") {
      const seed = String(msg.seed || "NEON-001").replace(/[^a-z0-9 _-]/gi, "").trim().slice(0, 28) || "NEON-001";
      activeWorldSeeds.set(requestedRoom, seed);
      broadcast({ type: "world-config", seed }, ws, requestedRoom);
    } else if (msg.type === "arena-config") {
      const arena = sanitizeArena(msg.arena);
      if (!arena) return;
      activeArenas.set(requestedRoom, arena);
      broadcast({ type: "arena-config", arena }, ws, requestedRoom);
    } else if (msg.type === "state") {
      const now = Date.now();
      if (now - ws.lastStateAt < 40) return; // cap client state updates to 25 Hz
      const elapsed = Math.max(0.04, Math.min(0.5, (now - (ws.lastAcceptedStateAt || now - 100)) / 1000));
      ws.lastStateAt = now;
      const nextRequestedName=safeName(msg.name||current.requestedName||current.name);
      if(nextRequestedName!==current.requestedName){current.requestedName=nextRequestedName;refreshRoomDisplayNames(requestedRoom);}
      if (Number.isFinite(msg.color)) current.color = Math.max(0, Math.min(0xffffff, Math.floor(msg.color)));
      if (typeof msg.skin === "string" && /^[a-z-]{1,16}$/.test(msg.skin)) current.skin = msg.skin;
      const rawX = Number.isFinite(msg.x) ? msg.x : current.x;
      const rawY = Number.isFinite(msg.y) ? msg.y : current.y;
      const rawZ = Number.isFinite(msg.z) ? msg.z : current.z;
      const dx = rawX - current.x, dz = rawZ - current.z;
      const horizontal = Math.hypot(dx, dz);
      const maxStep = 25 * elapsed + 1.1; // generous for slide jumps, latency and respawns
      if (horizontal > maxStep) {
        ws.cheatStrikes = (ws.cheatStrikes || 0) + 1;
        const scale = maxStep / Math.max(horizontal, 0.001);
        current.x += dx * scale; current.z += dz * scale;
      } else {
        current.x = Math.max(-56, Math.min(56, rawX));
        current.z = Math.max(-56, Math.min(56, rawZ));
      }
      // Reject implausible vertical snaps instead of relaying teleport-like state.
      const verticalStep = rawY - current.y;
      const maxVertical = 18 * elapsed + 1.6;
      if (Math.abs(verticalStep) <= maxVertical) current.y = Math.max(0, Math.min(20, rawY));
      else ws.cheatStrikes = (ws.cheatStrikes || 0) + 1;
      current.rot = Number.isFinite(msg.rot) ? Math.max(-Math.PI * 32, Math.min(Math.PI * 32, msg.rot)) : current.rot;
      current.sliding = msg.sliding === true;
      ws.lastAcceptedStateAt = now;
      if (ws.cheatStrikes >= 12) { ws.close(1008, "Movement validation failed. Reconnect and play fairly."); return; }
      broadcast({ type: "state", player: publicPlayer(current) }, ws, requestedRoom);
    } else if (msg.type === "shot" && msg.origin && msg.direction) {
      const now = Date.now();
      if (now - ws.lastTagAt < 110) return;
      const o = msg.origin, d = msg.direction;
      if (![o.x,o.y,o.z,d.x,d.y,d.z].every(Number.isFinite)) return;
      const length = Math.hypot(d.x,d.y,d.z);
      if (length < 0.9 || length > 1.1) return;
      if (Math.hypot(o.x-current.x,o.z-current.z) > 3.5 || Math.abs(o.y-(current.y+1.5)) > 3.5) return;
      ws.lastTagAt = now;
      const dx=d.x/length, dy=d.y/length, dz=d.z/length;
      // Relay a visual projectile to every other player in this room. Hit
      // validation remains server-authoritative below; this event is cosmetic.
      broadcast({ type:"shot-visual", from:id, origin:{x:o.x,y:o.y,z:o.z}, direction:{x:dx,y:dy,z:dz}, color:Number.isFinite(msg.color)?Math.max(0,Math.min(0xffffff,Math.floor(msg.color))):0x8cffff }, ws, requestedRoom);
      let best=null, bestAlong=60;
      for (const target of players.values()) {
        if (target.id === id || target.roomCode !== requestedRoom) continue;
        const cx=target.x, cy=target.y+1.2, cz=target.z;
        const along=(cx-o.x)*dx+(cy-o.y)*dy+(cz-o.z)*dz;
        if (along <= 0 || along >= bestAlong || along > 60) continue;
        const miss=Math.hypot((o.x+dx*along)-cx,(o.y+dy*along)-cy,(o.z+dz*along)-cz);
        if (miss <= 1.15) { best=target; bestAlong=along; }
      }
      if (best) {
        const damage = Number.isFinite(msg.damage) ? Math.max(1, Math.min(5, Math.round(msg.damage * 100) / 100)) : 1;
        broadcast({ type:"tag", from:id, fromName:current.name, target:best.id, damage }, null, requestedRoom);
        ws.send(JSON.stringify({type:"tag-confirm",target:best.id,targetName:best.name,damage}));
      } else {
        ws.send(JSON.stringify({type:"shot-miss"}));
      }
    } else if (msg.type === "grenade" && msg.position) {
      const now = Date.now();
      if (now - ws.lastGrenadeAt < 850) return;
      const p = msg.position;
      if (![p.x,p.y,p.z].every(Number.isFinite)) return;
      if (Math.hypot(p.x-current.x,p.z-current.z) > 20 || Math.abs(p.y-(current.y+1.5)) > 12) return;
      ws.lastGrenadeAt = now;
      const radius = Number.isFinite(msg.radius) ? Math.max(3,Math.min(7,msg.radius)) : 6;
      const damage = Number.isFinite(msg.damage) ? Math.max(1,Math.min(30,Math.round(msg.damage))) : 22;
      let hits = 0;
      broadcast({type:"grenade-explosion",from:id,position:{x:p.x,y:p.y,z:p.z}},null,requestedRoom);
      for (const target of players.values()) {
        if (target.id === id || target.roomCode !== requestedRoom) continue;
        const distance = Math.hypot(target.x-p.x, target.z-p.z, (target.y+1.1)-p.y);
        if (distance > radius) continue;
        const dealt = Math.max(1,Math.round(damage*(1-distance/(radius*1.35))));
        broadcast({type:"tag",from:id,fromName:current.name,target:target.id,damage:dealt},null,requestedRoom);
        hits++;
      }
      ws.send(JSON.stringify({type:"grenade-confirm",hits}));
    } else if (msg.type === "music-playing" && typeof msg.fileId === "string") {
      const file = sharedFiles.find(f => f.id === msg.fileId && f.kind === "music");
      if (!file) return;
      const state = { playerId: id, playerName: current.name, roomCode: requestedRoom, file: publicFile(file) };
      currentMusic.set(id, state);
      const { roomCode, ...publicState } = state;
      broadcast({ type: "music-playing", music: publicState }, ws, requestedRoom);
    } else if (msg.type === "music-stopped") {
      currentMusic.delete(id);
      broadcast({ type: "music-stopped", playerId: id }, ws, requestedRoom);
    }
  });

  ws.on("close", () => {
    if (activeAccountSockets.get(userId) === ws) activeAccountSockets.delete(userId);
    players.delete(id);
    currentMusic.delete(id);
    const roomStillOccupied = [...players.values()].some(player => player.roomCode === requestedRoom);
    if (!roomStillOccupied) { activeArenas.delete(requestedRoom); activeWorldSeeds.delete(requestedRoom); }
    broadcast({ type: "voice-status", id, name: player.name, enabled: false }, null, requestedRoom);
    broadcast({ type: "leave", id }, null, requestedRoom);
    broadcast({ type: "music-stopped", playerId: id }, null, requestedRoom);
  });
});
function heartbeat() {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}
wss.on("connection", ws => {
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });
});
const heartbeatTimer = setInterval(heartbeat, 30000);
wss.on("close", () => clearInterval(heartbeatTimer));

// Large uploads may take longer than Node's default five-minute request timeout.
server.requestTimeout = 0;
server.headersTimeout = 60_000;

server.listen(PORT,"0.0.0.0",()=>{
  console.log(`NEONARENA by GamerDAC is running at http://localhost:${PORT}`);
  console.log(`Other devices on your LAN can use http://YOUR-COMPUTER-IP:${PORT}`);
});
