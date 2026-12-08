// Talking to the FrostTown server. JSON POSTs for everything a player does; a Server-Sent Events stream per room for what everyone sees.
// Where the server is (`net.base`, set by probe()):
//  - same origin: the page is served by server/server.mjs (e.g. under /frosttown/ behind the router), which answers
//    data/online.json itself with {ok:true}; base = "" so every URL stays relative.
//  - another origin: a static copy whose web/data/online.json says {"ok": true, "api": "https://api.example/"}; the client checks
//    <api>api/health and then talks to that base (the server allows this page's origin with --cors-origins).
// The client only plays online with a server of its own major version (a deployed data/online.json may still point at an
// older API). A server version is "v<major>" optionally followed by ".", "-" or "_" and anything (v5, v5-test, v5.1).
export const CLIENT_VERSION = "v5";
export const versionMajor = (v) => { const m = /^v(\d+)(?:$|[._-])/.exec(String(v ?? "")); return m ? Number(m[1]) : null; };
export const compatible = (serverVersion, client = CLIENT_VERSION) => versionMajor(serverVersion) !== null && versionMajor(serverVersion) === versionMajor(client);
export const GAME_LENGTHS = ["short", "standard", "long"];

const TOKEN_KEY = "frosttown:mp:token";
const tokenGet = () => { try { return localStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; } };
const tokenSet = (t) => { try { localStorage.setItem(TOKEN_KEY, t); } catch {} };

export class NetError extends Error {
  constructor(code, message, status = 0) { super(message); this.name = "NetError"; this.code = code; this.status = status; }
}

export const net = {
  available: false, version: null, token: "", name: "", room: null, base: "", link: null, mismatch: null,

  // Is our server reachable? The JSON body must say so (a static copy without `api` serves web/data/online.json with ok:false).
  async probe(ms = 2500) {
    const getJson = async (url) => {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
      try { const r = await fetch(url, { signal: ctl.signal, cache: "no-store" }); return r.ok ? await r.json() : null; }
      catch { return null; }
      finally { clearTimeout(t); }
    };
    // decide into locals, assign once: the title keeps its buttons while a re-probe is in flight
    let available = false, version = null, base = "", mismatch = null;
    const j = await getJson("data/online.json");   // exists on static hosts too: no 404
    if (j && typeof j.online === "string") this.link = j.online;
    if (j && typeof j.api === "string" && j.api) {
      let b = null;
      try { b = new URL(j.api, location.href).href; if (!b.endsWith("/")) b += "/"; } catch {}
      const h = b ? await getJson(b + "api/health") : null;
      if (h && h.ok === true && h.app === "frosttown") { base = b; available = true; version = h.version || null; }
    } else if (j && j.ok === true && j.app === "frosttown") {
      available = true; version = j.version || null;   // served by our server: same origin
    }
    // a server of another major version (e.g. the v4 API for a v5 page) is not used: no online play, no High Scores
    if (available && !compatible(version)) { mismatch = version; available = false; base = ""; }
    this.available = available; this.version = version; this.base = base; this.mismatch = mismatch;
    return this.available;
  },
  url(path) { return this.base + path; },

  async hello() {
    const j = await this.post("api/hello", { token: tokenGet() || undefined }, { noToken: true });
    this.token = j.token; tokenSet(j.token); this.name = j.name || ""; this.room = j.room;
    return j;
  },

  async post(path, body = {}, { noToken = false, retry = 1 } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (!noToken && this.token) headers["X-FT-Token"] = this.token;
    let r;
    for (let i = 0; ; i++) {
      try { r = await fetch(this.url(path), { method: "POST", headers, body: JSON.stringify(body), cache: "no-store" }); break; }
      catch (e) { if (i >= retry) throw new NetError("network", "Can't reach the server. Check your connection."); await new Promise((res) => setTimeout(res, 600)); }
    }
    return this.parse(r);
  },
  async get(path) {
    let r;
    try { r = await fetch(this.url(path), { headers: this.token ? { "X-FT-Token": this.token } : {}, cache: "no-store" }); }
    catch { throw new NetError("network", "Can't reach the server. Check your connection."); }
    return this.parse(r);
  },
  async parse(r) {
    let j = null; try { j = await r.json(); } catch {}
    if (!r.ok || !j || j.ok === false) {
      if (r.status === 401 && j?.code === "token") { this.token = ""; tokenSet(""); }
      throw new NetError(j?.code || "http", j?.error || `The server said ${r.status}.`, r.status);
    }
    return j;
  },

  // length: short | standard | long (the server's default is short)
  createRoom(name, length) { return this.post("api/rooms", length ? { name, length } : { name }); },
  createSolo(name, archetypes, length) { return this.post("api/rooms", length ? { name, solo: true, archetypes, length } : { name, solo: true, archetypes }); },
  setLength(code, length) { return this.post(`api/rooms/${code}/length`, { length }); },
  join(code, name) { return this.post(`api/rooms/${code}/join`, { name }); },
  room_(code) { return this.get(`api/rooms/${code}`); },
  seat(code, slot, archetype) { return this.post(`api/rooms/${code}/seat`, archetype === undefined ? { slot } : { slot, archetype }); },
  rename(code, name) { return this.post(`api/rooms/${code}/name`, { name }); },
  start(code) { return this.post(`api/rooms/${code}/start`, {}); },
  act(code, action) { return this.post(`api/rooms/${code}/act`, { id: intentId(), action }, { retry: 2 }); },
  auto(code, slot, on) { return this.post(`api/rooms/${code}/auto`, { slot, on }); },
  leave(code) { return this.post(`api/rooms/${code}/leave`, {}); },
  // the token (when we have one) marks your own rows and your best
  leaderboard(mode, humans, length = "short") { return this.get(`api/leaderboard?mode=${encodeURIComponent(mode)}&humans=${humans}&length=${encodeURIComponent(length)}`); },
  // every board at a glance: { version, lengths, boards: [{ length, humans, mode, total, rows (top n), best }] }
  leaderboardSummary(n = 3) { return this.get(`api/leaderboard/summary?n=${n}`); },
  // achievements earned online with this token / sign-in: { achievements: [{ id, at, length, gameId }], known }
  achievements() { return this.get("api/achievements"); },

  // Room stream: onMsg(kind, data) with kind = sync | update | presence | closed. EventSource reconnects by itself;
  // every (re)connect starts with a full `sync`.
  stream(code, onMsg, onState = () => {}) {
    let es = null; let stopped = false; let retryT = null;
    const open = () => {
      if (stopped) return;
      es = new EventSource(this.url(`api/rooms/${code}/stream?token=${encodeURIComponent(this.token)}`));
      for (const k of ["sync", "update", "presence", "closed"]) es.addEventListener(k, (e) => { let d; try { d = JSON.parse(e.data); } catch { return; } onMsg(k, d); });
      es.onopen = () => onState("open");
      es.onerror = () => {
        onState("error");
        // the browser retries by itself unless the server refused the stream (room gone / unknown player)
        if (es.readyState === EventSource.CLOSED) { es.close(); onState("refused"); clearTimeout(retryT); retryT = setTimeout(open, 3000); }
      };
    };
    open();
    return { close() { stopped = true; clearTimeout(retryT); if (es) es.close(); } };
  },
};

// Achievements: the union of this browser's (localStorage `frosttown:ach`, written by the game screens) and the server's.
// Local entries may be an array of ids, an array of {id, at?, length?}, or an object {id: {t|at, length} | true | time} (achv.js
// writes { id: { t, length, archetype } }); the result is
// [{ id, at, length, where: "local" | "online" | "both" }] with the earliest time kept.
export function mergeAchievements(local, remote) {
  const out = new Map();
  const add = (id, info, where) => {
    if (typeof id !== "string" || !id) return;
    const at = info && typeof info === "object" ? info.at ?? info.t ?? info.first_at ?? info.time ?? null : typeof info === "string" || typeof info === "number" ? info : null;
    const length = info && typeof info === "object" ? info.length ?? null : null;
    const o = out.get(id);
    if (!o) { out.set(id, { id, at, length, where }); return; }
    if (o.where !== where) o.where = "both";
    if (at !== null && (o.at === null || new Date(at) < new Date(o.at))) { o.at = at; if (length) o.length = length; }
    if (!o.length && length) o.length = length;
  };
  const each = (src, where) => {
    if (!src) return;
    if (Array.isArray(src)) for (const x of src) typeof x === "string" ? add(x, null, where) : x && add(x.id, x, where);
    else if (typeof src === "object") for (const [id, v] of Object.entries(src.ids && typeof src.ids === "object" ? src.ids : src)) add(id, v, where);
  };
  each(local, "local"); each(remote, "online");
  return [...out.values()];
}
export function localAchievements() {
  try { const t = localStorage.getItem("frosttown:ach"); return t ? JSON.parse(t) : null; } catch { return null; }
}

// The same intent sent twice (a retried request) is applied once by the server.
function intentId() {
  const a = new Uint8Array(12); crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
