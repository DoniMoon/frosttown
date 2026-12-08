#!/usr/bin/env node
// FrostTown online server: rooms (authoritative engine) + High Scores, and optionally the static game files.
//   node server/server.mjs [--port 8080] [--web ../web] [--data server/data] [--version v5] [--host 127.0.0.1]
//        [--no-static] [--cors-origins https://a,https://b] [--trust-identity-header] [--trust-proxy] [--ip-header cf-connecting-ip]
// Transport: JSON POSTs for intents, Server-Sent Events (GET api/rooms/<code>/stream) for pushes. No dependencies.
// Two deployments (see server/DEPLOY.md):
//  - behind an authenticating reverse proxy on the same origin as the game: --trust-identity-header. The proxy sets
//    X-Demo-User (its verified email, any client copy stripped); it is used only for the High Score owner key, a default
//    display name and rate limits, and is never sent to clients.
//  - on a VM behind Caddy, API only, for the static site on another origin: --no-static --cors-origins <site> --trust-proxy.
//    X-Demo-User is ignored; the owner key comes from the server-issued token, rate limits key on the client IP.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Rooms, ApiError, LIMITS, GAME_LENGTHS, DEFAULT_GAME_LENGTH } from "./rooms.mjs";
import { Board } from "./db.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
function args(argv) {
  const o = { port: 8080, web: path.resolve(here, "../web"), data: path.resolve(here, "data"), version: "dev", host: "127.0.0.1", quiet: false,
    static: true, corsOrigins: [], trustIdentity: false, trustProxy: false, ipHeader: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]; const v = () => { if (i + 1 >= argv.length) throw new Error("missing value for " + k); return argv[++i]; };
    if (k === "--port") o.port = parseInt(v(), 10);
    else if (k === "--web") o.web = path.resolve(v());
    else if (k === "--data") o.data = path.resolve(v());
    else if (k === "--version") o.version = v();
    else if (k === "--host") o.host = v();
    else if (k === "--quiet") o.quiet = true;
    else if (k === "--no-static") o.static = false;
    else if (k === "--cors-origins") o.corsOrigins = v().split(",").map((x) => x.trim()).filter(Boolean);
    else if (k === "--trust-identity-header") o.trustIdentity = true;
    else if (k === "--trust-proxy") o.trustProxy = true;
    else if (k === "--ip-header") o.ipHeader = v().toLowerCase();
    else throw new Error("unknown argument " + k);
  }
  if (!["127.0.0.1", "::1", "localhost"].includes(o.host)) throw new Error("bind 127.0.0.1 only (the router / reverse proxy is the public entry)");
  if (!/^[A-Za-z0-9._-]{1,32}$/.test(o.version) || /\.(short|standard|long)$/.test(o.version)) throw new Error("bad --version");
  for (const c of o.corsOrigins) {
    let u; try { u = new URL(c); } catch { throw new Error("bad --cors-origins entry " + c); }
    if (u.origin !== c || !/^https?:$/.test(u.protocol)) throw new Error(`--cors-origins takes exact origins like https://game.example.com (got ${c})`);
  }
  if (o.ipHeader && (!o.trustProxy || !/^[a-z0-9-]{1,40}$/.test(o.ipHeader))) throw new Error("--ip-header needs --trust-proxy and a header name");
  return o;
}

// IPv6 clients are keyed by their /64 (one home or phone usually holds a whole /64).
function ipKey(ip) {
  ip = String(ip || "").trim().replace(/^\[|\]$/g, "");
  if (ip.startsWith("::ffff:") && net.isIPv4(ip.slice(7))) ip = ip.slice(7);
  if (net.isIPv4(ip)) return ip;
  if (net.isIPv6(ip)) {
    let [head, tail = ""] = ip.split("::");
    const h = head ? head.split(":") : []; const t = tail ? tail.split(":") : [];
    const full = [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
    return full.slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(":") + "::/64";
  }
  return "unknown";
}

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".webm": "video/webm", ".txt": "text/plain; charset=utf-8",
};
const SEC = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "SAMEORIGIN" };

export async function startServer(opts) {
  const o = { ...args([]), ...opts };
  const webDir = fs.realpathSync(o.web);
  const engUrl = (f) => pathToFileURL(path.join(webDir, "js/engine", f)).href;
  const eng = await import(engUrl("state.js"));
  const ai = await import(engUrl("ai.js"));
  const score = await import(engUrl("score.js"));
  const ach = await import(engUrl("achievements.js")).catch(() => null);
  const board = new Board(o.data);
  const log = (m) => { if (!o.quiet) console.log(new Date().toISOString(), m); };
  const rooms = new Rooms({ eng, ai, score, board, version: o.version, ach, log });
  const sweeper = setInterval(() => rooms.sweep(), 60e3); sweeper.unref();

  const cors = new Set(o.corsOrigins);
  const clientIp = (req) => {
    if (o.trustProxy) {
      if (o.ipHeader) { const h = req.headers[o.ipHeader]; if (typeof h === "string" && h.trim()) return ipKey(h.split(",")[0]); }
      // the proxy right in front of us appends the address it saw: the last entry is the only one we can trust
      const xff = req.headers["x-forwarded-for"];
      if (typeof xff === "string" && xff.trim()) { const hops = xff.split(",").map((x) => x.trim()).filter(Boolean); if (hops.length) return ipKey(hops[hops.length - 1]); }
    }
    return ipKey(req.socket.remoteAddress);
  };

  const json = (res, status, body, extra = {}) => {
    const s = JSON.stringify(body);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SEC, ...extra });
    res.end(s);
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    const ct = String(req.headers["content-type"] || "");
    if (!ct.startsWith("application/json")) return reject(new ApiError(415, "json", "Send JSON."));
    if (Number(req.headers["content-length"] || 0) > 16384) { req.resume(); return reject(new ApiError(413, "too_big", "Request too big.")); }
    let n = 0; let over = false; const chunks = [];
    req.on("data", (c) => { if (over) return; n += c.length; if (n > 16384) { over = true; chunks.length = 0; reject(new ApiError(413, "too_big", "Request too big.")); } else chunks.push(c); });
    req.on("end", () => { if (over) return; try { const v = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); if (!v || typeof v !== "object" || Array.isArray(v)) throw 0; resolve(v); } catch { reject(new ApiError(400, "json", "Bad JSON.")); } });
    req.on("error", reject);
  });
  // X-Demo-User is only believed when a trusted router in front of us sets it (and strips any client copy)
  const emailOf = (req) => { if (!o.trustIdentity) return null; const v = req.headers["x-demo-user"]; return typeof v === "string" && v.length < 320 && v.includes("@") ? v : null; };
  const rateKey = (req, email) => (email ? "u:" + board.ownerKey(email) : "ip:" + clientIp(req));
  const tokenOf = (req, url) => req.headers["x-ft-token"] || url.searchParams.get("token") || "";

  async function api(req, res, url, parts) {
    const email = emailOf(req);
    const rk = rateKey(req, email);
    const m = req.method;
    // GET api/health
    if (parts[0] === "health" && parts.length === 1 && m === "GET") return json(res, 200, { ok: true, app: "frosttown", version: o.version, rooms: rooms.rooms.size });
    // "mine" / "your best" / your achievements: the signed-in person, else the token; none without either
    const ownerOf = () => (email ? board.ownerKey(email) : board.tokenOwner(tokenOf(req, url)));
    const versionQ = () => {
      const version = url.searchParams.get("version") || o.version;
      if (!/^[A-Za-z0-9._-]{1,32}$/.test(version)) throw new ApiError(400, "bad_query", "Bad version.");
      return version;
    };
    // GET api/leaderboard?humans=1..4&length=short|standard|long[&mode=solo|online][&version=]: one board (mode follows humans)
    if (parts[0] === "leaderboard" && parts.length === 1 && m === "GET") {
      const mq = url.searchParams.get("mode");
      const humans = parseInt(url.searchParams.get("humans") || (mq === "online" ? "2" : "1"), 10);
      if (!(humans >= 1 && humans <= 4)) throw new ApiError(400, "bad_query", "Bad board.");
      const mode = humans === 1 ? "solo" : "online";
      if (mq !== null && mq !== mode) throw new ApiError(400, "bad_query", "Bad board.");
      const version = versionQ();
      const length = url.searchParams.get("length") || DEFAULT_GAME_LENGTH;   // one board per game length
      if (!GAME_LENGTHS.includes(length)) throw new ApiError(400, "bad_query", "Bad length.");
      return json(res, 200, { mode, humans, version, length, ...board.top({ version, length, mode, humans, owner: ownerOf() }) });
    }
    // GET api/leaderboard/summary[?version=&n=3]: every (length, humans) board, top n each, for the title screen
    if (parts[0] === "leaderboard" && parts[1] === "summary" && parts.length === 2 && m === "GET") {
      const n = Math.max(1, Math.min(5, parseInt(url.searchParams.get("n") || "3", 10) || 3));
      const version = versionQ();
      return json(res, 200, { version, lengths: GAME_LENGTHS, boards: board.summary({ version, lengths: GAME_LENGTHS, owner: ownerOf(), n }) });
    }
    // GET api/achievements: the ones you have earned online (first time each), for the gallery (the client adds its local ones)
    if (parts[0] === "achievements" && parts.length === 1 && m === "GET") {
      const owner = ownerOf();
      // ids the engine does not know (retired achievements) are left out
      const known = (a) => !ach || !ach.isAchievement || ach.isAchievement(a.id);
      return json(res, 200, { achievements: owner ? board.achievementsOf(owner).filter(known) : [], known: !!owner });
    }
    if (parts[0] === "hello" && parts.length === 1 && m === "POST") {
      const b = await readBody(req);
      return json(res, 200, rooms.hello(typeof b.token === "string" ? b.token : null, email, rk));
    }
    if (parts[0] !== "rooms") throw new ApiError(404, "not_found", "Not found.");
    const p = rooms.player(tokenOf(req, url), email, rk);
    if (parts.length === 1 && m === "POST") {
      const b = await readBody(req);
      const r = rooms.create(p, { name: b.name, solo: b.solo === true, archetypes: b.archetypes ?? null, length: b.length ?? null });
      return json(res, 200, { code: r.code, view: rooms.view(r, p) });
    }
    const code = parts[1];
    if (typeof code !== "string" || !/^[0-9]{4}$/.test(code)) throw new ApiError(404, "no_room", "No such room.");
    const verb = parts[2] || "";
    if (verb === "join" && m === "POST") {
      const b = await readBody(req);
      const r = rooms.join(p, code, b.name);
      return json(res, 200, { code: r.code, view: rooms.view(r, p) });
    }
    const room = rooms.roomOf(p, code);
    if (verb === "" && m === "GET") return json(res, 200, { view: rooms.view(room, p) });
    if (verb === "stream" && m === "GET") {
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no", ...SEC });
      res.write("retry: 2000\n\n");
      const stream = {
        code: room.code,
        send(type, data) { if (!res.writableEnded) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`); },
        end() { if (!res.writableEnded) res.end(); },
      };
      const ping = setInterval(() => { if (!res.writableEnded) res.write(": ping\n\n"); }, 20e3);
      const done = () => { clearInterval(ping); rooms.detach(p, rooms.rooms.get(room.code), stream); };
      req.on("close", done); res.on("close", done);
      rooms.attach(p, room, stream);
      return;
    }
    if (m !== "POST") throw new ApiError(405, "method", "Method not allowed.");
    const b = await readBody(req);
    switch (verb) {
      case "seat": rooms.seat(p, room, { slot: b.slot, archetype: b.archetype }); return json(res, 200, { ok: true });
      case "name": rooms.rename(p, room, b.name); return json(res, 200, { ok: true, name: p.name });
      case "length": rooms.setLength(p, room, b.length); return json(res, 200, { ok: true });
      case "start": rooms.start(room, p); return json(res, 200, { ok: true, rev: room.rev });
      case "act": return json(res, 200, { ok: true, ...rooms.act(p, room, { id: b.id, action: b.action }) });
      case "auto": return json(res, 200, { ok: true, ...rooms.auto(p, room, { slot: b.slot, on: b.on }) });
      case "leave": rooms.leave(p, room); return json(res, 200, { ok: true });
      default: throw new ApiError(404, "not_found", "Not found.");
    }
  }

  function serveStatic(req, res, url) {
    if (!o.static) { res.writeHead(404, { "Content-Type": "text/plain", ...SEC }); return res.end("FrostTown API server. The game is on its own site."); }
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, SEC); return res.end(); }
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400, SEC); return res.end(); }
    if (rel.includes("\0") || rel.split("/").some((s) => s === ".." || s.startsWith("."))) { res.writeHead(404, SEC); return res.end("Not found"); }
    let file = path.resolve(webDir, "." + rel);
    if (file !== webDir && !file.startsWith(webDir + path.sep)) { res.writeHead(404, SEC); return res.end("Not found"); }
    let st;
    try { st = fs.statSync(file); } catch { res.writeHead(404, { "Content-Type": "text/plain", ...SEC }); return res.end("Not found"); }
    if (st.isDirectory()) {
      if (!rel.endsWith("/")) { res.writeHead(301, { Location: path.posix.basename(rel) + "/" + url.search, ...SEC }); return res.end(); }
      file = path.join(file, "index.html");
      try { st = fs.statSync(file); } catch { res.writeHead(404, SEC); return res.end("Not found"); }
    }
    // never follow a symlink out of the web dir
    let real; try { real = fs.realpathSync(file); } catch { res.writeHead(404, SEC); return res.end(); }
    if (!real.startsWith(webDir + path.sep)) { res.writeHead(404, SEC); return res.end("Not found"); }
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || "application/octet-stream";
    const cache = [".html", ".js", ".mjs", ".css", ".json"].includes(ext) ? "no-cache" : "public, max-age=3600";
    const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, { ETag: etag, "Cache-Control": cache, ...SEC }); return res.end(); }
    res.writeHead(200, { "Content-Type": type, "Content-Length": st.size, "Cache-Control": cache, ETag: etag, ...SEC });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(real).on("error", () => res.destroy()).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url, "http://x"); } catch { res.writeHead(400); return res.end(); }
    const isApi = url.pathname.startsWith("/api/") || url.pathname === "/data/online.json";
    // CORS for the static site on another origin: exact origins only, no credentials (the token is a header / query value)
    if (isApi && cors.size) {
      res.setHeader("Vary", "Origin");
      const origin = req.headers.origin;
      const allowed = typeof origin === "string" && cors.has(origin);
      if (allowed) res.setHeader("Access-Control-Allow-Origin", origin);
      if (req.method === "OPTIONS") {
        if (!allowed) { res.writeHead(403, { "Content-Type": "text/plain", ...SEC }); return res.end("Origin not allowed"); }
        res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "content-type, x-ft-token", "Access-Control-Max-Age": "600", ...SEC });
        return res.end();
      }
    }
    if (isApi && req.method === "OPTIONS") { res.writeHead(403, SEC); return res.end(); }
    // the client's probe: a static copy of the game serves web/data/online.json ({ok:false}); this server answers instead
    if (url.pathname === "/data/online.json" && (req.method === "GET" || req.method === "HEAD")) return json(res, 200, { ok: true, app: "frosttown", version: o.version });
    if (url.pathname.startsWith("/api/")) {
      const parts = url.pathname.slice(5).split("/").filter(Boolean);
      try { await api(req, res, url, parts); }
      catch (e) {
        if (e instanceof ApiError) { if (!res.headersSent) json(res, e.status, { ok: false, code: e.code, error: e.message }); }
        else { log("error: " + (e && e.stack || e)); if (!res.headersSent) json(res, 500, { ok: false, code: "server", error: "Something went wrong on the server." }); }
      }
      return;
    }
    serveStatic(req, res, url);
  });
  server.headersTimeout = 20e3; server.requestTimeout = 0;   // SSE streams stay open
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(o.port, o.host, resolve); });
  log(`FrostTown server ${o.version} on http://${o.host}:${server.address().port}/ web=${webDir}${o.static ? "" : " (engine only, no static files)"} data=${o.data}` +
    ` identity=${o.trustIdentity ? "X-Demo-User" : "token"} ip=${o.trustProxy ? (o.ipHeader || "x-forwarded-for") : "socket"}${cors.size ? " cors=" + [...cors].join(",") : ""}`);
  return {
    server, rooms, board, port: server.address().port,
    async close() { clearInterval(sweeper); for (const r of [...rooms.rooms.values()]) rooms.close(r, "Server stopping."); await new Promise((r) => server.close(r)); server.closeAllConnections?.(); board.close(); },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  let o;
  try { o = args(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  const s = await startServer(o);
  const stop = async () => { await s.close(); process.exit(0); };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
}
