const SESSION_KEY = "neonArenaSupabaseSessionV1";
const $ = id => document.getElementById(id);
let accessToken = "";
let snapshot = { players: [], activePlayers: [], bans: [], events: [] };
function notice(message, error = false) { const el = $("notice"); el.textContent = message; el.classList.toggle("error", error); }
function esc(value) { return String(value ?? ""); }
async function api(path, body) {
  const response = await fetch(path, { method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
function cell(text) { const td = document.createElement("td"); td.textContent = esc(text); return td; }
function actionButton(label, action, cls = "") { const b = document.createElement("button"); b.textContent = label; if (cls) b.className = cls; b.addEventListener("click", action); return b; }
function shortId(id) { return id ? `${id.slice(0, 8)}…${id.slice(-6)}` : "—"; }
function fmt(date) { return date ? new Date(date).toLocaleString() : "—"; }
async function moderate(userId, action) {
  const name = snapshot.players.find(p => p.user_id === userId)?.username || shortId(userId);
  let reason = "Rule violation"; let durationHours = 0;
  if (action === "suspend") { reason = prompt(`Reason for suspending ${name}:`, "Cheating / disruptive behavior"); if (reason === null) return; const duration = prompt("Suspension duration in hours. Enter 0 for permanent:", "24"); if (duration === null) return; durationHours = Math.max(0, Math.min(87600, Number(duration) || 0)); }
  if (action === "contain") { reason = prompt(`Reason for temporary security containment of ${name}:`, "Suspicious gameplay activity"); if (reason === null) return; }
  const labels = { disconnect: "disconnect this player", revoke_sessions: "revoke this player's active game session", suspend: "suspend this account", unsuspend: "remove all suspensions", contain: "temporarily isolate this account for 30 minutes" };
  if (!confirm(`Are you sure you want to ${labels[action]}?`)) return;
  try { const result = await api("/api/admin/player-action", { userId, action, reason, durationHours }); notice(result.message || `${action.replaceAll("_", " ")} completed.`); await refresh(); }
  catch (error) { notice(error.message, true); }
}
function renderActive() {
  const body = $("activeRows"); body.replaceChildren();
  if (!snapshot.activePlayers.length) { const tr = document.createElement("tr"); const td = cell("No active players right now."); td.colSpan = 5; tr.append(td); body.append(tr); return; }
  for (const player of snapshot.activePlayers) {
    const tr = document.createElement("tr"); tr.append(cell(player.name), cell(player.roomCode), cell(shortId(player.userId)), cell(fmt(player.joinedAt)));
    const td = document.createElement("td"); td.append(actionButton("Disconnect", () => moderate(player.userId, "disconnect"), "danger"), actionButton("Contain 30m", () => moderate(player.userId, "contain"), "danger")); tr.append(td); body.append(tr);
  }
}
function renderDirectory() {
  const q = $("playerSearch").value.trim().toLowerCase(); const body = $("playerRows"); body.replaceChildren();
  const rows = snapshot.players.filter(p => `${p.username || ""} ${p.user_id}`.toLowerCase().includes(q)).slice(0, 200);
  if (!rows.length) { const tr = document.createElement("tr"); const td = cell("No matching accounts."); td.colSpan = 4; tr.append(td); body.append(tr); return; }
  for (const player of rows) {
    const tr = document.createElement("tr"); tr.append(cell(player.username || "PLAYER"), cell(shortId(player.user_id)), cell(fmt(player.created_at)));
    const td = document.createElement("td"); td.append(actionButton("Disconnect", () => moderate(player.user_id, "disconnect"), "danger"), actionButton("Revoke session", () => moderate(player.user_id, "revoke_sessions"), "secondary"), actionButton("Suspend", () => moderate(player.user_id, "suspend"), "danger"), actionButton("Unsuspend", () => moderate(player.user_id, "unsuspend"), "safe")); tr.append(td); body.append(tr);
  }
}
function renderFeed(target, items, formatter) { const root = $(target); root.replaceChildren(); if (!items.length) { const empty = document.createElement("div"); empty.className = "empty"; empty.textContent = "Nothing to show yet."; root.append(empty); return; } for (const item of items.slice(0, 60)) { const box = document.createElement("div"); box.className = "feed-item"; const strong = document.createElement("strong"); strong.textContent = formatter(item); const small = document.createElement("small"); small.textContent = `${fmt(item.created_at)} · ${shortId(item.user_id)}`; box.append(strong, small); if (item.reason) { const detail = document.createElement("small"); detail.textContent = item.reason; box.append(detail); } root.append(box); } }
async function refresh() {
  try {
    const data = await api("/api/admin/overview"); snapshot = data;
    $("adminIdentity").textContent = `Signed in as ${data.admin.email || data.admin.id}`;
    $("onlineCount").textContent = data.totals.online; $("accountCount").textContent = data.totals.accounts; $("eventCount").textContent = data.events.length;
    renderActive(); renderDirectory();
    renderFeed("banList", data.bans, b => `${b.reason || "Suspended"}${b.expires_at ? ` · until ${fmt(b.expires_at)}` : " · permanent"}`);
    renderFeed("eventList", data.events, e => e.event_type || "Security event");
    notice("Admin session verified. Moderation controls are online.");
  } catch (error) { notice(error.message, true); }
}
(async function init() {
  try { const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); accessToken = saved?.access_token || ""; if (!accessToken) throw new Error("No signed-in GamerDAC session found. Sign in to the game first, then reopen this page."); await refresh(); }
  catch (error) { notice(error.message, true); }
})();
$("refreshBtn").addEventListener("click", refresh);
$("playerSearch").addEventListener("input", renderDirectory);
