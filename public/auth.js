const SESSION_KEY = "neonArenaSupabaseSessionV1";
const $auth = id => document.getElementById(id);
let session = null;
const authWaiters = [];
let playHeartbeatTimer = null;
let playtimeWarned = false;
let playSessionActive = false;
let shopTestAdmin = false;

function authMessage(message, isError = false) {
  const node = $auth("authMessage");
  if (!node) return;
  node.textContent = message || "";
  node.classList.toggle("error", !!isError);
}
function storeSession(value) {
  session = { ...value, expires_at: value.expires_at || (value.expires_in ? Math.floor(Date.now() / 1000) + Number(value.expires_in) : undefined) };
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(value)); } catch {}
  updateAccountBadge();
  syncAccountCallsign();
}
function resolveAuthWaiters(result) {
  while (authWaiters.length) {
    try { authWaiters.shift()(!!result); } catch {}
  }
}
function syncAccountCallsign(username = "") {
  const field = $auth("callsign");
  const label = $auth("callsignField") || field?.closest("label");
  if (!field || !label) return;
  const accountName = String(username || session?.user?.user_metadata?.username || "").trim();
  if (session?.access_token) {
    if (accountName) field.value = accountName.slice(0, 14);
    label.classList.add("hidden");
    field.readOnly = true;
  } else {
    label.classList.remove("hidden");
    field.readOnly = false;
  }
}
function clearSession() {
  session = null;
  shopTestAdmin = false;
  try { localStorage.removeItem(SESSION_KEY); } catch {}
  updateAccountBadge();
  syncAccountCallsign();
}
function updateAccountBadge() {
  const badge = $auth("neonAccountBadge");
  if (!badge) return;
  badge.classList.toggle("hidden", !session?.access_token);
  const label = $auth("neonAccountEmail");
  if (label) label.textContent = session?.user?.email || "SIGNED IN";
}
async function api(path, body, token) {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || result.message || `Request failed (${response.status}).`);
  return result;
}
async function refreshShopTestAdmin() {
  shopTestAdmin = false;
  if (!session?.access_token) return false;
  try {
    const result = await api("/api/admin/shop-test", undefined, session.access_token);
    shopTestAdmin = result?.enabled === true;
  } catch { shopTestAdmin = false; }
  return shopTestAdmin;
}
async function restoreSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw);
    if (!saved?.access_token) return false;
    if (saved.expires_at && saved.expires_at * 1000 < Date.now() + 30000) {
      if (!saved.refresh_token) return false;
      const refreshed = await api("/api/auth/refresh", { refresh_token: saved.refresh_token });
      storeSession(refreshed);
    } else storeSession(saved);
    await loadPlayerData();
    await refreshShopTestAdmin();
    return true;
  } catch (error) {
    clearSession();
    authMessage(error.message || "Please sign in again.", true);
    return false;
  }
}
async function loadPlayerData() {
  if (!session?.access_token) return;
  const data = await api("/api/player/load", undefined, session.access_token);
  if (data?.profile?.username) {
    localStorage.setItem("neonArenaAccountUsername", data.profile.username);
    syncAccountCallsign(data.profile.username);
  } else syncAccountCallsign();
  if (!data?.save) {
    localStorage.setItem("neonArenaCoins", "0");
    localStorage.setItem("neonArenaXP", "0");
    localStorage.setItem("neonArenaTokens", "0");
    localStorage.removeItem("neonArenaCareerProfileV1");
    return;
  }
  const save = data.save;
  const extra = save.career_profile && typeof save.career_profile === "object" ? save.career_profile : {};
  const set = (key, value) => { if (value !== undefined && value !== null) localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value)); };
  set("neonArenaCoins", save.coins ?? 0);
  set("neonArenaXP", save.total_xp ?? 0);
  set("neonArenaTokens", extra.tokens ?? 0);
  set("neonArenaWeapons", extra.unlockedWeapons ?? ["pulse"]);
  set("neonArenaEquippedWeapon", extra.equippedWeaponId ?? "pulse");
  set("neonArenaConsumables", extra.consumables ?? {});
  set("neonArenaQuickSlots", extra.quickSlots ?? []);
  if (extra.careerProfile) set("neonArenaCareerProfileV1", extra.careerProfile);
}
let saveTimer = null;
function savePlayerData(payload) {
  if (!session?.access_token || !payload) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try { await api("/api/player/save", payload, session.access_token); }
    catch (error) { console.warn("NEONARENA cloud save failed:", error.message); }
  }, 1200);
}
function showAuth() { $auth("neonAuthOverlay")?.classList.remove("hidden"); }
function hideAuth() { $auth("neonAuthOverlay")?.classList.add("hidden"); }
function setMode(mode) {
  const register = mode === "register";
  $auth("authTitle").textContent = register ? "CREATE YOUR ACCOUNT" : "WELCOME BACK, PLAYER";
  $auth("authSubmitBtn").textContent = register ? "CREATE ACCOUNT" : "SIGN IN";
  $auth("authUsernameField").classList.toggle("hidden", !register);
  $auth("authSwitchText").textContent = register ? "Already have an account?" : "New to NEONARENA?";
  $auth("authSwitchBtn").textContent = register ? "SIGN IN" : "CREATE ACCOUNT";
  $auth("authMode").value = mode;
  authMessage("");
}
async function submitAuth(event) {
  event.preventDefault();
  const button = $auth("authSubmitBtn");
  button.disabled = true;
  authMessage("Connecting securely…");
  const mode = $auth("authMode").value;
  const email = $auth("authEmail").value.trim();
  const password = $auth("authPassword").value;
  const username = $auth("authUsername").value.trim();
  try {
    if (mode === "register") {
      if (username.length < 3 || username.length > 16 || !/^[A-Za-z0-9 _-]+$/.test(username)) throw new Error("Choose a username of 3–16 letters, numbers, spaces, _ or -.");
      const result = await api("/api/auth/signup", { email, password, username });
      if (!result.access_token) {
        authMessage("Account created! Check your email for the confirmation link, then come back and sign in.");
        setMode("login");
        $auth("authEmail").value = email;
        return;
      }
      storeSession(result);
    } else {
      const result = await api("/api/auth/login", { email, password });
      storeSession(result);
    }
    await loadPlayerData();
    await refreshShopTestAdmin();
    authMessage("Signed in. Welcome to the arena!");
    hideAuth();
    window.dispatchEvent(new Event("neon-auth-ready"));
    resolveAuthWaiters(true);
  } catch (error) {
    authMessage(error.message || "Could not sign in.", true);
  } finally { button.disabled = false; }
}
export async function startNeonPlaySession() {
  if (!session?.access_token) return true;
  if (playSessionActive) return true;
  try {
    const result = await api("/api/player/session/start", {}, session.access_token);
    playSessionActive = true;
    playtimeWarned = !!result.warning;
    if (result.warning) window.dispatchEvent(new CustomEvent("neon-playtime-warning", { detail: { minutesUsed: result.minutesUsed } }));
    clearInterval(playHeartbeatTimer);
    playHeartbeatTimer = setInterval(async () => {
      if (!session?.access_token) return;
      try {
        const status = await api("/api/player/session/heartbeat", {}, session.access_token);
        if (status.warning && !playtimeWarned) {
          playtimeWarned = true;
          window.dispatchEvent(new CustomEvent("neon-playtime-warning", { detail: { minutesUsed: status.minutesUsed } }));
        }
      } catch (error) {
        clearInterval(playHeartbeatTimer);
        playHeartbeatTimer = null;
        window.dispatchEvent(new CustomEvent("neon-playtime-limit", { detail: { message: error.message } }));
      }
    }, 25000);
    return true;
  } catch (error) {
    window.dispatchEvent(new CustomEvent("neon-playtime-blocked", { detail: { message: error.message } }));
    return false;
  }
}
export async function endNeonPlaySession() {
  playSessionActive = false;
  clearInterval(playHeartbeatTimer);
  playHeartbeatTimer = null;
  playtimeWarned = false;
  if (!session?.access_token) return;
  try { await api("/api/player/session/end", {}, session.access_token); } catch {}
}
// Release the server-side play lock when the page is closed or refreshed.
// keepalive lets the request finish during page teardown.
window.addEventListener("pagehide", () => {
  if (!playSessionActive || !session?.access_token) return;
  const token = session.access_token;
  playSessionActive = false;
  clearInterval(playHeartbeatTimer);
  playHeartbeatTimer = null;
  fetch("/api/player/session/end", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: "{}",
    keepalive: true
  }).catch(() => {});
});
export async function initNeonAuth() {
  $auth("neonAuthForm")?.addEventListener("submit", submitAuth);
  $auth("neonAccountEntryBtn")?.addEventListener("click", () => {
    setMode("login");
    authMessage(session?.access_token ? "You're already signed in. Sign out first to use another account." : "");
    showAuth();
  });
  $auth("authSwitchBtn")?.addEventListener("click", () => setMode($auth("authMode").value === "login" ? "register" : "login"));
  $auth("authCancelBtn")?.addEventListener("click", () => { hideAuth(); resolveAuthWaiters(false); });
  $auth("neonSignOutBtn")?.addEventListener("click", async () => {
    await endNeonPlaySession();
    clearSession();
    window.dispatchEvent(new Event("neon-auth-signout"));
    hideAuth();
    setMode("login");
    resolveAuthWaiters(false);
    authMessage("You have signed out. You can continue playing offline.");
  });
  setMode("login");
  // Supabase email confirmation returns tokens in the URL fragment.
  try {
    const fragment = new URLSearchParams(location.hash.replace(/^#/, ""));
    const accessToken = fragment.get("access_token");
    const refreshToken = fragment.get("refresh_token");
    if (accessToken && refreshToken) {
      const identity = await api("/api/auth/me", undefined, accessToken);
      storeSession({ access_token: accessToken, refresh_token: refreshToken, expires_in: Number(fragment.get("expires_in") || 3600), user: identity.user });
      history.replaceState(null, "", location.pathname + location.search);
      await loadPlayerData();
      await refreshShopTestAdmin();
      hideAuth();
      resolveAuthWaiters(true);
      return true;
    }
  } catch (error) { authMessage(error.message || "Email confirmation could not be completed. Please sign in.", true); }
  if (await restoreSession()) {
    hideAuth();
    return true;
  }
  // Do not interrupt guests at startup. Only online matchmaking requests authentication.
  hideAuth();
  syncAccountCallsign();
  return false;
}
export function requireNeonAuth() {
  if (session?.access_token) return Promise.resolve(true);
  setMode("login");
  authMessage("Sign in or create a free account to play online.");
  showAuth();
  return new Promise(resolve => authWaiters.push(resolve));
}
export function getNeonAuthToken() { return session?.access_token || ""; }
export function isNeonShopTestAdmin() { return shopTestAdmin; }
export async function runNeonShopTestAction(payload) {
  if (!shopTestAdmin || !session?.access_token) throw new Error("Admin shop test access is not enabled.");
  return api("/api/admin/shop-test", payload, session.access_token);
}
export function getNeonAuthUser() { return session?.user || null; }
export function saveNeonPlayerData(payload) { savePlayerData(payload); }
