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


// Persistent player accounts. Production uses Render Postgres; never store passwords in plaintext.
const { Pool } = require("pg");
const authPool = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
}) : null;
const AUTH_IP_HASH_SECRET = process.env.AUTH_IP_HASH_SECRET || (process.env.NODE_ENV === "production" ? "" : "neonarena-local-development-ip-secret");
const AUTH_SESSION_COOKIE = "neonarena_session";
const AUTH_SESSION_DAYS = 30;
const scryptAsync = (password, salt) => new Promise((resolve,reject) => crypto.scrypt(password,salt,64,(err,key)=>err?reject(err):resolve(key)));
let authDbReady = false;

async function initAuthDatabase(){
  if(!authPool) return;
  await authPool.query(`
    CREATE TABLE IF NOT EXISTS neonarena_accounts (
      id BIGSERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      username_key TEXT NOT NULL UNIQUE,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      registration_ip_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS neonarena_accounts_ip_idx ON neonarena_accounts(registration_ip_hash);
    CREATE TABLE IF NOT EXISTS neonarena_sessions (
      token_hash TEXT PRIMARY KEY,
      account_id BIGINT NOT NULL REFERENCES neonarena_accounts(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS neonarena_sessions_expiry_idx ON neonarena_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS neonarena_login_attempts (
      ip_hash TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL DEFAULT 0,
      window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS neonarena_ip_reputation (
      ip_hash TEXT PRIMARY KEY,
      is_vpn BOOLEAN NOT NULL DEFAULT FALSE,
      is_proxy BOOLEAN NOT NULL DEFAULT FALSE,
      provider_type TEXT NOT NULL DEFAULT '',
      checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS neonarena_forum_threads (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT NOT NULL REFERENCES neonarena_accounts(id) ON DELETE CASCADE,
      username TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS neonarena_forum_threads_created_idx ON neonarena_forum_threads(created_at DESC);
    CREATE TABLE IF NOT EXISTS neonarena_forum_replies (
      id BIGSERIAL PRIMARY KEY,
      thread_id BIGINT NOT NULL REFERENCES neonarena_forum_threads(id) ON DELETE CASCADE,
      account_id BIGINT NOT NULL REFERENCES neonarena_accounts(id) ON DELETE CASCADE,
      username TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS neonarena_forum_replies_thread_idx ON neonarena_forum_replies(thread_id,created_at);
    CREATE TABLE IF NOT EXISTS neonarena_forum_reports (
      id BIGSERIAL PRIMARY KEY,
      reporter_account_id BIGINT NOT NULL REFERENCES neonarena_accounts(id) ON DELETE CASCADE,
      thread_id BIGINT REFERENCES neonarena_forum_threads(id) ON DELETE CASCADE,
      reply_id BIGINT REFERENCES neonarena_forum_replies(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await authPool.query("DELETE FROM neonarena_sessions WHERE expires_at < NOW()");
  authDbReady = true;
}

function requestClientIp(req){
  const cf = String(req.headers["cf-connecting-ip"] || "").trim();
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const candidate = cf || forwarded || req.socket?.remoteAddress || "";
  // Normalize IPv4-mapped IPv6 and reject malformed header content.
  const ip = candidate.replace(/^::ffff:/i,"");
  if (!net.isIP(ip)) return "";
  return ip;
}
function hashRegistrationIp(ip){
  return crypto.createHmac("sha256",AUTH_IP_HASH_SECRET).update(ip).digest("hex");
}
function parseCookies(req){
  const out={};
  for(const part of String(req.headers.cookie||"").split(";")){
    const i=part.indexOf("=");if(i<0)continue;
    const key=part.slice(0,i).trim();
    try{out[key]=decodeURIComponent(part.slice(i+1).trim());}catch{}
  }
  return out;
}
function setSessionCookie(res,token,req){
  const secure = process.env.NODE_ENV==="production" || req.headers["x-forwarded-proto"]==="https";
  res.setHeader("Set-Cookie",`${AUTH_SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${AUTH_SESSION_DAYS*86400}${secure?"; Secure":""}`);
}
function clearSessionCookie(res,req){
  const secure = process.env.NODE_ENV==="production" || req.headers["x-forwarded-proto"]==="https";
  res.setHeader("Set-Cookie",`${AUTH_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure?"; Secure":""}`);
}
function authUnavailable(res){
  return json(res,503,{error:"Account services are not configured yet. Add the Render Postgres database and deploy again."});
}
async function currentAccount(req){
  const token=parseCookies(req)[AUTH_SESSION_COOKIE];
  if(!token||!authPool)return null;
  const tokenHash=crypto.createHash("sha256").update(token).digest("hex");
  const result=await authPool.query(
    `SELECT a.id,a.username,a.created_at FROM neonarena_sessions s
     JOIN neonarena_accounts a ON a.id=s.account_id
     WHERE s.token_hash=$1 AND s.expires_at>NOW()`,[tokenHash]);
  return result.rows[0]||null;
}
async function createAuthSession(client,accountId){
  const token=crypto.randomBytes(32).toString("base64url");
  const tokenHash=crypto.createHash("sha256").update(token).digest("hex");
  await client.query(
    "INSERT INTO neonarena_sessions(token_hash,account_id,expires_at) VALUES($1,$2,NOW()+INTERVAL '30 days')",
    [tokenHash,accountId]);
  return token;
}

const vpnLookupCache = new Map();
async function checkVpnOrProxy(ip,ipHash){
  // Cache in Postgres for seven days to conserve provider lookups.
  const cached=await authPool.query(
    "SELECT is_vpn,is_proxy,provider_type FROM neonarena_ip_reputation WHERE ip_hash=$1 AND checked_at>NOW()-INTERVAL '7 days'",
    [ipHash]);
  if(cached.rows[0])return cached.rows[0];
  const apiKey=String(process.env.PROXYCHECK_API_KEY||"").trim();
  const endpoint=new URL(`https://proxycheck.io/v2/${encodeURIComponent(ip)}`);
  endpoint.searchParams.set("vpn","1");
  endpoint.searchParams.set("risk","1");
  endpoint.searchParams.set("days","7");
  if(apiKey)endpoint.searchParams.set("key",apiKey);
  const response=await fetch(endpoint,{headers:{"User-Agent":"NEONARENA-by-GamerDAC/1.9.65"},signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw new Error("VPN reputation service is temporarily unavailable.");
  const data=await response.json();
  if(data.status!=="ok"||!data[ip])throw new Error("VPN reputation could not be verified. Please try again later.");
  const record=data[ip];
  const type=String(record.type||"").toUpperCase();
  const isVpn=type==="VPN"||type==="TOR";
  const isProxy=String(record.proxy||"").toLowerCase()==="yes" && !isVpn;
  await authPool.query(
    `INSERT INTO neonarena_ip_reputation(ip_hash,is_vpn,is_proxy,provider_type,checked_at)
     VALUES($1,$2,$3,$4,NOW())
     ON CONFLICT(ip_hash) DO UPDATE SET is_vpn=EXCLUDED.is_vpn,is_proxy=EXCLUDED.is_proxy,provider_type=EXCLUDED.provider_type,checked_at=NOW()`,
    [ipHash,isVpn,isProxy,type]);
  return {is_vpn:isVpn,is_proxy:isProxy,provider_type:type};
}
function cleanForumText(value,max){
  return String(value||"").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"").trim().slice(0,max);
}
async function requireForumAccount(req,res){
  const account=await currentAccount(req);
  if(!account){json(res,401,{error:"Please log in to post in the community forum."});return null;}
  return account;
}
async function handleForum(req,res,route,url){
  if(!authPool||!authDbReady)return authUnavailable(res);
  const signedInAccount=await currentAccount(req);
  if(!signedInAccount)return json(res,401,{error:"A GamerDAC account is required to view and use the community forum. Please log in."});
  if(req.method==="GET"&&route==="/api/forum/threads"){
    const category=cleanForumText(url.searchParams.get("category"),24);
    const values=[];let where="";
    if(category&&category!=="ALL"){values.push(category);where="WHERE t.category=$1";}
    const result=await authPool.query(
      `SELECT t.id,t.username,t.category,t.title,t.body,t.created_at,
       COUNT(r.id)::int AS reply_count
       FROM neonarena_forum_threads t LEFT JOIN neonarena_forum_replies r ON r.thread_id=t.id
       ${where} GROUP BY t.id ORDER BY t.created_at DESC LIMIT 60`,values);
    return json(res,200,{threads:result.rows});
  }
  if(req.method==="GET"&&route==="/api/forum/thread"){
    const id=Number(url.searchParams.get("id"));
    if(!Number.isSafeInteger(id)||id<1)return json(res,400,{error:"Invalid discussion."});
    const thread=await authPool.query("SELECT id,username,category,title,body,created_at FROM neonarena_forum_threads WHERE id=$1",[id]);
    if(!thread.rows[0])return json(res,404,{error:"Discussion not found."});
    const replies=await authPool.query("SELECT id,username,body,created_at FROM neonarena_forum_replies WHERE thread_id=$1 ORDER BY created_at ASC LIMIT 200",[id]);
    return json(res,200,{thread:thread.rows[0],replies:replies.rows});
  }
  if(req.method==="POST"&&route==="/api/forum/threads"){
    const account=await requireForumAccount(req,res);if(!account)return;
    const body=await readJsonBody(req,8000);
    const title=cleanForumText(body.title,90),content=cleanForumText(body.body,3000);
    const categories=new Set(["GENERAL","LOOKING FOR PLAYERS","BUG REPORTS","IDEAS & FEEDBACK","SHOWCASE"]);
    const category=categories.has(String(body.category||"").toUpperCase())?String(body.category).toUpperCase():"GENERAL";
    if(title.length<4||content.length<10)return json(res,400,{error:"Add a title (at least 4 characters) and a message (at least 10 characters)."});
    const recent=await authPool.query("SELECT COUNT(*)::int AS n FROM neonarena_forum_threads WHERE account_id=$1 AND created_at>NOW()-INTERVAL '1 hour'",[account.id]);
    if(recent.rows[0].n>=5)return json(res,429,{error:"You can start up to 5 discussions per hour."});
    const result=await authPool.query(
      "INSERT INTO neonarena_forum_threads(account_id,username,category,title,body) VALUES($1,$2,$3,$4,$5) RETURNING id,created_at",
      [account.id,account.username,category,title,content]);
    return json(res,201,{ok:true,id:result.rows[0].id,createdAt:result.rows[0].created_at});
  }
  const replyMatch=route.match(/^\/api\/forum\/threads\/(\d+)\/replies$/);
  if(req.method==="POST"&&replyMatch){
    const account=await requireForumAccount(req,res);if(!account)return;
    const threadId=Number(replyMatch[1]);
    const content=cleanForumText((await readJsonBody(req,5000)).body,1500);
    if(content.length<2)return json(res,400,{error:"Write a little more before posting."});
    const thread=await authPool.query("SELECT id FROM neonarena_forum_threads WHERE id=$1",[threadId]);
    if(!thread.rows[0])return json(res,404,{error:"Discussion not found."});
    const recent=await authPool.query("SELECT COUNT(*)::int AS n FROM neonarena_forum_replies WHERE account_id=$1 AND created_at>NOW()-INTERVAL '1 hour'",[account.id]);
    if(recent.rows[0].n>=20)return json(res,429,{error:"You can post up to 20 replies per hour."});
    const result=await authPool.query(
      "INSERT INTO neonarena_forum_replies(thread_id,account_id,username,body) VALUES($1,$2,$3,$4) RETURNING id,created_at",
      [threadId,account.id,account.username,content]);
    await authPool.query("UPDATE neonarena_forum_threads SET updated_at=NOW() WHERE id=$1",[threadId]);
    return json(res,201,{ok:true,id:result.rows[0].id,createdAt:result.rows[0].created_at});
  }
  const reportMatch=route.match(/^\/api\/forum\/(?:threads|replies)\/(\d+)\/report$/);
  if(req.method==="POST"&&reportMatch){
    const account=await requireForumAccount(req,res);if(!account)return;
    const targetId=Number(reportMatch[1]);
    const isReply=route.includes("/replies/");
    const body=await readJsonBody(req,2000);
    const reason=cleanForumText(body.reason,300);
    if(reason.length<3)return json(res,400,{error:"Please describe the issue briefly."});
    if(isReply){
      const target=await authPool.query("SELECT id FROM neonarena_forum_replies WHERE id=$1",[targetId]);
      if(!target.rows[0])return json(res,404,{error:"Reply not found."});
    }else{
      const target=await authPool.query("SELECT id FROM neonarena_forum_threads WHERE id=$1",[targetId]);
      if(!target.rows[0])return json(res,404,{error:"Discussion not found."});
    }
    await authPool.query(
      "INSERT INTO neonarena_forum_reports(reporter_account_id,thread_id,reply_id,reason) VALUES($1,$2,$3,$4)",
      [account.id,isReply?null:targetId,isReply?targetId:null,reason]);
    return json(res,201,{ok:true,message:"Report sent to the moderation queue."});
  }
  return json(res,404,{error:"Forum endpoint not found."});
}

async function handleAuth(req,res,route){
  if(!authPool||!authDbReady||!AUTH_IP_HASH_SECRET)return authUnavailable(res);
  if(route==="/api/auth/me"&&req.method==="GET"){
    const account=await currentAccount(req);
    return json(res,200,{authenticated:!!account,account:account?{id:String(account.id),username:account.username,createdAt:account.created_at}:null});
  }
  if(route==="/api/auth/logout"&&req.method==="POST"){
    const token=parseCookies(req)[AUTH_SESSION_COOKIE];
    if(token)await authPool.query("DELETE FROM neonarena_sessions WHERE token_hash=$1",[crypto.createHash("sha256").update(token).digest("hex")]);
    clearSessionCookie(res,req);
    return json(res,200,{ok:true});
  }
  if((route==="/api/auth/register"||route==="/api/auth/login")&&req.method==="POST"){
    const body=await readJsonBody(req,5000);
    const username=String(body.username||"").trim();
    const usernameKey=username.toLowerCase();
    const password=String(body.password||"");
    if(!/^[a-zA-Z0-9_]{3,16}$/.test(username))return json(res,400,{error:"Username must be 3–16 characters using letters, numbers, or underscores."});
    if(password.length<10||password.length>128)return json(res,400,{error:"Password must be between 10 and 128 characters."});
    const ip=requestClientIp(req);
    if(!ip)return json(res,400,{error:"Could not verify your network address. Please try again."});
    const ipHash=hashRegistrationIp(ip);
    if(route==="/api/auth/register"||route==="/api/auth/login"){
      let reputation;
      try{reputation=await checkVpnOrProxy(ip,ipHash);}
      catch(error){return json(res,503,{error:"We couldn't verify this network right now. Please try again in a few minutes."});}
      if(reputation.is_vpn||reputation.is_proxy||reputation.provider_type==="TOR")return json(res,403,{error:"VPN, proxy, and Tor connections can't be used for NEONARENA accounts. Turn off your privacy relay or VPN and try again."});
    }
    if(route==="/api/auth/register"){
      const client=await authPool.connect();
      try{
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[ipHash]);
        const count=await client.query("SELECT COUNT(*)::int AS total FROM neonarena_accounts WHERE registration_ip_hash=$1",[ipHash]);
        if(count.rows[0].total>=2){await client.query("ROLLBACK");return json(res,429,{error:"This network has reached its limit of 2 registered accounts."});}
        const salt=crypto.randomBytes(16).toString("hex");
        const derived=await scryptAsync(password,salt);
        const inserted=await client.query(
          "INSERT INTO neonarena_accounts(username,username_key,password_salt,password_hash,registration_ip_hash) VALUES($1,$2,$3,$4,$5) RETURNING id,username,created_at",
          [username,usernameKey,salt,derived.toString("hex"),ipHash]);
        const token=await createAuthSession(client,inserted.rows[0].id);
        await client.query("COMMIT");
        setSessionCookie(res,token,req);
        return json(res,201,{ok:true,authenticated:true,account:{id:String(inserted.rows[0].id),username:inserted.rows[0].username,createdAt:inserted.rows[0].created_at}});
      }catch(error){
        await client.query("ROLLBACK").catch(()=>{});
        if(error.code==="23505")return json(res,409,{error:"That username is already taken. Choose another."});
        throw error;
      }finally{client.release();}
    }
    // Persistent per-IP login throttling: 10 attempts per 15-minute window.
    const attempt=await authPool.query(`
      INSERT INTO neonarena_login_attempts(ip_hash,attempts,window_started_at) VALUES($1,1,NOW())
      ON CONFLICT(ip_hash) DO UPDATE SET
        attempts=CASE WHEN neonarena_login_attempts.window_started_at<NOW()-INTERVAL '15 minutes' THEN 1 ELSE neonarena_login_attempts.attempts+1 END,
        window_started_at=CASE WHEN neonarena_login_attempts.window_started_at<NOW()-INTERVAL '15 minutes' THEN NOW() ELSE neonarena_login_attempts.window_started_at END
      RETURNING attempts`,[ipHash]);
    if(attempt.rows[0].attempts>10)return json(res,429,{error:"Too many login attempts. Please wait 15 minutes and try again."});
    const found=await authPool.query("SELECT id,username,password_salt,password_hash,created_at FROM neonarena_accounts WHERE username_key=$1",[usernameKey]);
    const account=found.rows[0];
    const candidate=account?await scryptAsync(password,account.password_salt):await scryptAsync(password,"neonarena-invalid-user-salt");
    const expected=account?Buffer.from(account.password_hash,"hex"):Buffer.alloc(64);
    const valid=account&&expected.length===candidate.length&&crypto.timingSafeEqual(candidate,expected);
    if(!valid)return json(res,401,{error:"Incorrect username or password."});
    await authPool.query("DELETE FROM neonarena_login_attempts WHERE ip_hash=$1",[ipHash]);
    const client=await authPool.connect();
    try{
      await client.query("BEGIN");
      const token=await createAuthSession(client,account.id);
      await client.query("COMMIT");
      setSessionCookie(res,token,req);
    }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
    finally{client.release();}
    return json(res,200,{ok:true,authenticated:true,account:{id:String(account.id),username:account.username,createdAt:account.created_at}});
  }
  return json(res,404,{error:"Account endpoint not found."});
}

const server = http.createServer((req, res) => {
  let clean;
  try { clean = decodeURIComponent((req.url || "/").split("?")[0]); }
  catch { res.writeHead(400); return res.end("Bad request"); }

  if (req.method === "GET" && clean === "/health") return json(res, 200, { ok: true, service: "neon-arena" });
  if (clean.startsWith("/api/auth/")) return void handleAuth(req,res,clean).catch(error=>{
    console.error("Account API error:",error.message);
    if(!res.headersSent)json(res,500,{error:"Account service error. Please try again shortly."});
  });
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
      const account=await currentAccount(req);
      if(!account)return json(res,401,{error:"A GamerDAC account is required to create and publish a home. Please log in."});
      const body=await readJsonBody(req);
      const home=cleanHome(body);if(!home)return json(res,400,{error:"Invalid home data."});
      // The server, not the browser, assigns ownership. One persistent home per account.
      home.accountId=String(account.id);
      home.ownerKey="gdac_"+crypto.createHash("sha256").update(String(account.id)).digest("hex").slice(0,40);
      let existing=sharedHomes.find(h=>String(h.accountId||"")===String(account.id));
      if(existing){const keep={health:existing.health??100,lastMaintainedAt:existing.lastMaintainedAt||Date.now(),destroyed:!!existing.destroyed,raidCooldowns:existing.raidCooldowns||{},ratings:existing.ratings||[],voters:existing.voters||[],visits:existing.visits||0};Object.assign(existing,home,keep);if(existing.destroyed){existing.destroyed=false;existing.health=100;existing.lastMaintainedAt=Date.now();existing.decor=[];existing.interior=[];existing.upgrades=0;}}
      else{existing={id:crypto.randomUUID(),...home,health:100,lastMaintainedAt:Date.now(),destroyed:false,raidCooldowns:{},ratings:[],voters:[],visits:0};sharedHomes.push(existing);}
      existing.updatedAt=Date.now();persistHomes();return json(res,200,{ok:true,id:existing.id,accountId:String(account.id)});
    })().catch(err=>{if(!res.headersSent)json(res,err.message==="Request too large"?413:400,{error:err.message});});
  }
  const homeAction = clean.match(/^\/api\/homes\/([a-f0-9-]+)\/(visit|rate|raid|maintain)$/i);
  if (req.method === "POST" && homeAction) {
    return void (async()=>{
      const account=homeAction[2]==="maintain"?await currentAccount(req):null;
      if(homeAction[2]==="maintain"&&!account)return json(res,401,{error:"A GamerDAC account is required to maintain your home. Please log in."});
      const body=await readJsonBody(req,4000);
      const home=sharedHomes.find(h=>h.id===homeAction[1]);if(!home)return json(res,404,{error:"Home not found."});
      if(homeAction[2]==="maintain"&&String(home.accountId||"")!==String(account.id))return json(res,403,{error:"Only the GamerDAC account that created this home can maintain it."});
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
  return { id: player.id, name: player.name, x: player.x, y: player.y, z: player.z, rot: player.rot, color: player.color };
}
function broadcast(payload, except = null, roomCode = null) {
  const data = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client !== except && client.readyState === 1 && (!roomCode || client.roomCode === roomCode)) {
      try { client.send(data); } catch { /* A closing peer is ignored. */ }
    }
  }
}
wss.on("connection", (ws, req) => {
  let requestedRoom = "LOBBY";
  try { requestedRoom = normalizeRoomCode(new URL(req.url || "/", "http://localhost").searchParams.get("room")); } catch { /* Keep the default room. */ }
  const roomSize = [...players.values()].filter(player => player.roomCode === requestedRoom).length;

  if (roomSize >= MAX_PLAYERS_PER_ROOM || players.size >= MAX_TOTAL_PLAYERS) {
    ws.close(1013, roomSize >= MAX_PLAYERS_PER_ROOM ? `Room is full (maximum ${MAX_PLAYERS_PER_ROOM} players).` : "The server is at capacity. Try again later.");
    return;
  }

  const id = crypto.randomBytes(5).toString("hex");
  const player = {
    id,
    roomCode: requestedRoom,
    name: names[Math.floor(Math.random() * names.length)],
    x: 0, y: 0, z: 0, rot: 0,
    color: Math.floor(Math.random() * 0xffffff)
  };
  players.set(id, player);
  ws.playerId = id;
  ws.roomCode = requestedRoom;
  ws.lastStateAt = 0;
  ws.lastTagAt = 0;
  ws.lastChatAt = 0;
  ws.cheatStrikes = 0;

  ws.send(JSON.stringify({
    type: "welcome",
    id,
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

    if (msg.type === "chat" && typeof msg.text === "string") {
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
      current.name = safeName(msg.name || current.name);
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
        const damage = Number.isFinite(msg.damage) ? Math.max(1, Math.min(5, Math.round(msg.damage))) : 1;
        broadcast({ type:"tag", from:id, fromName:current.name, target:best.id, damage }, null, requestedRoom);
        ws.send(JSON.stringify({type:"tag-confirm",target:best.id,targetName:best.name,damage}));
      } else {
        ws.send(JSON.stringify({type:"shot-miss"}));
      }
    } else if (msg.type === "tag" && typeof msg.target === "string") {
      const now = Date.now();
      // Basic server-side rate limit and room membership validation for combat events.
      if (now - ws.lastTagAt < 110) return;
      const target = players.get(msg.target);
      if (!target || target.id === id || target.roomCode !== requestedRoom) return;
      ws.lastTagAt = now;
      const damage = Number.isFinite(msg.damage) ? Math.max(1, Math.min(5, Math.round(msg.damage))) : 1;
      broadcast({ type: "tag", from: id, fromName: current.name, target: msg.target, damage }, null, requestedRoom);
      ws.send(JSON.stringify({ type: "tag-confirm", target: msg.target, targetName: target.name, damage }));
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
    players.delete(id);
    currentMusic.delete(id);
    const roomStillOccupied = [...players.values()].some(player => player.roomCode === requestedRoom);
    if (!roomStillOccupied) { activeArenas.delete(requestedRoom); activeWorldSeeds.delete(requestedRoom); }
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

(async()=>{
  if(authPool){
    try{await initAuthDatabase();console.log("NEONARENA account database is ready.");}
    catch(error){console.error("Account database initialization failed:",error.message);}
  }else{
    console.warn("Account system disabled: DATABASE_URL is not configured.");
  }
  server.listen(PORT,"0.0.0.0",()=>{
    console.log(`NEONARENA by GamerDAC is running at http://localhost:${PORT}`);
    console.log(`Other devices on your LAN can use http://YOUR-COMPUTER-IP:${PORT}`);
  });
})();
