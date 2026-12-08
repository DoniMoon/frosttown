// Rooms: lobby, authoritative game state, the town playing seats (AI neighbors and handed-over humans), and what each client sees.
// The engine module (`eng`) is the same web/js/engine code the browser runs, imported from the served web dir.
import { randomBytes, randomInt } from "node:crypto";

export const LIMITS = {
  rooms: 300, players: 5000, streamsPerPlayer: 3, streamsTotal: 1000,
  joinPerMin: 10, createPerMin: 10, helloPerMin: 30,   // per rate key: the signed-in person, or the client IP
  roomIdleMs: 2 * 3600e3, overIdleMs: 30 * 60e3, lobbyIdleMs: 2 * 3600e3,
  hostAwayMs: 60e3, nameLen: 16,
};
export const ARCHS = ["white", "blue", "student", "elder"];
export const GAME_LENGTHS = ["short", "standard", "long"];   // rules.js LENGTHS
export const DEFAULT_GAME_LENGTH = "short";
// High Score boards are kept apart per (version, length, humans): `games.length` column (db.mjs migrates older databases).
const DEFAULT_ARCHS = ["white", "blue", "student", "elder"];

export class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const bad = (status, code, message) => { throw new ApiError(status, code, message); };

export function cleanName(v) {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, LIMITS.nameLen);
}

// Rebuild a client action from known fields only (type/to/amounts/card/choices/kind/sink/option/hostPays),
// with types and sizes capped.
export function cleanAction(a) {
  if (!a || typeof a !== "object" || Array.isArray(a)) bad(400, "bad_action", "No action.");
  if (typeof a.type !== "string" || !/^[a-z_]{1,24}$/.test(a.type)) bad(400, "bad_action", "Bad action type.");
  const out = { type: a.type };
  if (a.to !== undefined) { if (!Number.isInteger(a.to) || a.to < 0 || a.to > 3) bad(400, "bad_action", "Bad target."); out.to = a.to; }
  if (a.card !== undefined) { if (typeof a.card !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(a.card)) bad(400, "bad_action", "Bad card."); out.card = a.card; }
  if (a.amounts !== undefined) {
    if (!a.amounts || typeof a.amounts !== "object" || Array.isArray(a.amounts)) bad(400, "bad_action", "Bad amounts.");
    const keys = Object.keys(a.amounts); if (keys.length > 6) bad(400, "bad_action", "Bad amounts.");
    out.amounts = {};
    for (const k of keys) {
      const v = a.amounts[k];
      if (!/^[a-z]{1,12}$/.test(k) || !Number.isInteger(v) || v < 0 || v > 999) bad(400, "bad_action", "Bad amounts.");
      out.amounts[k] = v;
    }
  }
  if (a.kind !== undefined) { if (typeof a.kind !== "string" || !/^[a-z]{1,16}$/.test(a.kind)) bad(400, "bad_action", "Bad kind."); out.kind = a.kind; }
  if (a.sink !== undefined) { if (typeof a.sink !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(a.sink)) bad(400, "bad_action", "Bad sink."); out.sink = a.sink; }
  if (a.option !== undefined) { if (!Number.isInteger(a.option) || a.option < 0 || a.option > 9) bad(400, "bad_action", "Bad option."); out.option = a.option; }
  if (a.hostPays !== undefined) { if (typeof a.hostPays !== "boolean") bad(400, "bad_action", "Bad hostPays."); out.hostPays = a.hostPays; }
  if (a.choices !== undefined) {
    if (!Array.isArray(a.choices) || a.choices.length > 6 || !a.choices.every((c) => Number.isInteger(c) && c >= 0 && c < 10)) bad(400, "bad_action", "Bad choices.");
    out.choices = a.choices.slice();
  }
  return out;
}

const isEngineError = (e) => e && (e.name === "EngineError" || typeof e.code === "string") && !(e instanceof ApiError);

export class Rooms {
  constructor({ eng, ai, score, board, version, ach = null, log = () => {} }) {
    this.eng = eng; this.ai = ai; this.score = score; this.board = board; this.version = version; this.ach = ach; this.log = log;
    this.rooms = new Map();     // code -> room
    this.players = new Map();   // token -> player
    this.rate = new Map();      // key -> [timestamps]
    this.streams = 0;
  }

  // ---------- players ----------
  // `email`: router-verified identity (only when the server trusts the header), else null.
  // `rk`: rate-limit key (the person when signed in, otherwise the client IP).
  hello(token, email, rk) {
    let p = token && this.players.get(token);
    if (!p && token && this.board.validToken(token)) p = this.addPlayer(token);   // a token we issued before a restart
    if (!p) {
      if (this.limited("hello:" + rk, LIMITS.helloPerMin)) bad(429, "rate", "Too many new players from here. Wait a minute.");
      p = this.addPlayer(this.board.makeToken());
    }
    this.touchPlayer(p, email, rk);
    const r = p.room && this.rooms.get(p.room);
    if (p.room && !r) p.room = null;
    return { token: p.token, name: p.name || defaultName(email), room: r ? { code: r.code, status: r.status, mode: r.mode } : null, version: this.version };
  }
  addPlayer(token) {
    if (this.players.size >= LIMITS.players) this.evictPlayers();
    if (this.players.size >= LIMITS.players) bad(503, "busy", "Too many players right now.");
    const p = { token, id: randomBytes(6).toString("hex"), name: "", room: null, streams: new Set(), lastSeen: Date.now(), owner: this.board.tokenOwner(token), rk: null, away: 0, intents: [] };
    this.players.set(token, p);
    return p;
  }
  touchPlayer(p, email, rk) {
    p.lastSeen = Date.now();
    if (email) p.owner = this.board.ownerKey(email);
    if (rk) p.rk = rk;
    if (!p.name) p.name = defaultName(email);
  }
  player(token, email, rk) {
    let p = typeof token === "string" ? this.players.get(token) : null;
    if (!p && this.board.validToken(token)) p = this.addPlayer(token);
    if (!p) bad(401, "token", "Unknown player. Reload the page.");
    this.touchPlayer(p, email, rk);
    return p;
  }
  evictPlayers() {
    const idle = [...this.players.values()].filter((p) => !p.room && !p.streams.size).sort((a, b) => a.lastSeen - b.lastSeen);
    for (const p of idle.slice(0, Math.ceil(LIMITS.players / 10))) this.players.delete(p.token);
  }
  limited(key, perMin) {
    const now = Date.now(); const arr = (this.rate.get(key) || []).filter((t) => now - t < 60e3);
    if (arr.length >= perMin) { this.rate.set(key, arr); return true; }
    arr.push(now); this.rate.set(key, arr); return false;
  }

  // ---------- rooms ----------
  newCode() {
    for (let i = 0; i < 200; i++) { const c = String(randomInt(1000, 10000)); if (!this.rooms.has(c)) return c; }
    bad(503, "busy", "No free room codes right now.");
  }
  create(p, { name, solo = false, archetypes = null, length = DEFAULT_GAME_LENGTH }) {
    if (length === null || length === undefined) length = DEFAULT_GAME_LENGTH;
    if (!GAME_LENGTHS.includes(length)) bad(400, "bad_length", "Bad game length.");
    if (this.limited("create:" + (p.rk || p.owner), LIMITS.createPerMin)) bad(429, "rate", "Too many new rooms. Wait a minute.");
    if (this.rooms.size >= LIMITS.rooms) { this.sweep(); if (this.rooms.size >= LIMITS.rooms) bad(503, "busy", "The server is full right now."); }
    const nm = cleanName(name); if (nm) p.name = nm;
    this.leaveCurrent(p);
    let archs = DEFAULT_ARCHS.slice();
    if (archetypes !== null) {
      if (!Array.isArray(archetypes) || archetypes.length !== 4 || !archetypes.every((a) => ARCHS.includes(a))) bad(400, "bad_seats", "Bad seats.");
      archs = archetypes.slice();
      if (!solo && new Set(archs).size !== archs.length) bad(400, "bad_seats", "Each neighbor can be picked once.");
    }
    const now = Date.now();
    const room = {
      code: this.newCode(), mode: solo ? "solo" : "online", status: "lobby", host: p.token, hostAwaySince: 0,
      slots: archs.map((a) => ({ archetype: a, player: null, auto: false, everAuto: false })),
      members: new Set(), state: null, rev: 0, createdAt: now, lastActive: now, seed: randomInt(1, 1e9), final: null, turnSince: {}, length,
    };
    this.rooms.set(room.code, room);
    this.seatPlayer(room, p, 0);
    if (solo) this.start(room, p);
    this.log(`room ${room.code} created (${room.mode})`);
    return room;
  }
  join(p, code, name) {
    if (this.limited("join:" + (p.rk || p.owner), LIMITS.joinPerMin)) bad(429, "rate", "Too many tries. Wait a minute.");
    if (typeof code !== "string" || !/^[1-9][0-9]{3}$/.test(code)) bad(404, "no_room", "No room with that code.");
    const room = this.rooms.get(code);
    if (!room || room.mode === "solo" && !room.members.has(p.token)) bad(404, "no_room", "No room with that code.");
    const nm = cleanName(name); if (nm) p.name = nm;
    if (room.members.has(p.token)) { p.room = room.code; this.touch(room); this.push(room); return room; }   // rejoin
    if (room.status !== "lobby") bad(409, "started", "That winter has already started.");
    const free = room.slots.findIndex((s) => !s.player);
    if (free < 0) bad(409, "full", "That room is full.");
    this.leaveCurrent(p);
    this.seatPlayer(room, p, free);
    this.push(room);
    return room;
  }
  seatPlayer(room, p, idx) {
    for (const s of room.slots) if (s.player === p.token) s.player = null;
    room.slots[idx].player = p.token; room.members.add(p.token); p.room = room.code; this.touch(room);
  }
  roomOf(p, code) {
    const room = this.rooms.get(String(code));
    if (!room || !room.members.has(p.token)) bad(404, "no_room", "You are not in that room.");
    this.touch(room);
    return room;
  }
  slotOf(room, p) { return room.slots.findIndex((s) => s.player === p.token); }
  canManage(room, p) {
    if (room.host === p.token) return true;
    const host = this.players.get(room.host);
    return !host || (!host.streams.size && room.hostAwaySince && Date.now() - room.hostAwaySince > LIMITS.hostAwayMs);
  }
  touch(room) { room.lastActive = Date.now(); }

  // lobby: take a free seat, or set an archetype (your own seat; the host also sets the town's seats)
  seat(p, room, { slot, archetype }) {
    if (room.status !== "lobby") bad(409, "started", "The winter has started.");
    if (!Number.isInteger(slot) || slot < 0 || slot > 3) bad(400, "bad_slot", "No such seat.");
    const s = room.slots[slot];
    if (archetype !== undefined && !ARCHS.includes(archetype)) bad(400, "bad_archetype", "No such neighbor.");
    if (s.player && s.player !== p.token) bad(409, "taken", "Someone is sitting there.");
    if (!s.player && archetype === undefined) this.seatPlayer(room, p, slot);
    else if (!s.player && !this.canManage(room, p)) bad(403, "host", "Only the host picks the town's neighbors.");
    if (archetype !== undefined && room.mode === "online") {
      // online: each neighbor once. A town seat holding it swaps with you; another player's pick is theirs.
      const other = room.slots.findIndex((o, j) => j !== slot && o.archetype === archetype);
      if (other >= 0) {
        if (room.slots[other].player) bad(409, "arch_taken", "Someone else already plays that neighbor.");
        room.slots[other].archetype = s.archetype;
      }
    }
    if (archetype !== undefined) s.archetype = archetype;
    this.push(room);
  }
  // lobby: the host picks the game length
  setLength(p, room, length) {
    if (room.status !== "lobby") bad(409, "started", "The winter has started.");
    if (!this.canManage(room, p)) bad(403, "host", "Only the host picks the length.");
    if (!GAME_LENGTHS.includes(length)) bad(400, "bad_length", "Bad game length.");
    room.length = length;
    this.push(room);
  }
  rename(p, room, name) {
    const nm = cleanName(name); if (!nm) bad(400, "bad_name", "Type a name.");
    p.name = nm;
    if (room.status === "lobby") this.push(room);
  }
  leave(p, room) {
    const idx = this.slotOf(room, p);
    if (room.status === "lobby") {
      if (idx >= 0) room.slots[idx].player = null;
      room.members.delete(p.token); p.room = null;
      if (room.host === p.token) {
        const next = room.slots.find((s) => s.player);
        if (next) room.host = next.player; else { this.close(room, "The room closed."); return; }
      }
      this.push(room);
    } else {
      // in a game you keep the seat (you can come back); the town plays it meanwhile
      // a ranked solo winter you walk away from is closed, not played out by the town
      if (room.mode === "solo" && room.status === "play") { p.room = null; this.close(room, "You left this winter."); return; }
      const events = [];
      if (idx >= 0 && room.status === "play") { room.slots[idx].auto = true; room.slots[idx].everAuto = true; this.runTown(room, events); }
      p.room = null;
      this.push(room, events);
    }
  }
  leaveCurrent(p) { const r = p.room && this.rooms.get(p.room); if (r) this.leave(p, r); p.room = null; }

  start(room, p) {
    if (room.status !== "lobby") bad(409, "started", "Already started.");
    if (!this.canManage(room, p)) bad(403, "host", "Only the host starts the winter.");
    const seats = room.slots.map((s) => ({ archetype: s.archetype, human: !!s.player, name: s.player ? (this.players.get(s.player)?.name || undefined) : undefined }));
    if (!seats.some((s) => s.human)) bad(409, "empty", "Nobody is sitting down.");
    const st = this.eng.createGame({ seed: room.seed, seats, length: room.length || DEFAULT_GAME_LENGTH });
    st.wantSnaps = true;
    room.state = st; room.status = "play";
    room.names = room.slots.map((s, i) => (s.player ? st.seats[i].name : null));
    const events = [];
    this.runTown(room, events);
    room.lastEvents = events;
    this.push(room, events);
  }

  // A person's move. `id` is a client-made intent id: a retried request with the same id is answered without applying it twice.
  act(p, room, { id, action }) {
    if (room.status !== "play") bad(409, "over", "The game is not running.");
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{6,40}$/.test(id)) bad(400, "bad_id", "Bad intent id.");
    const dup = p.intents.find((x) => x.id === id);
    if (dup) return { rev: dup.rev, dup: true, events: dup.events || [], townFrom: dup.townFrom ?? 0 };
    const idx = this.slotOf(room, p);
    if (idx < 0) bad(403, "seat", "You have no seat in this game.");
    if (room.slots[idx].auto) bad(409, "auto", "The town is playing your seat. Take it back first.");
    const a = cleanAction(action);
    const st = room.state;
    if (!this.eng.awaitingSeats(st).includes(idx)) bad(409, "not_your_turn", "It is not your turn.");
    let events;
    try { events = this.eng.act(st, idx, a); }
    catch (e) { if (isEngineError(e)) bad(409, e.code || "illegal", e.message); throw e; }
    // the town plays on from here; `townFrom` tells clients where that part starts
    const townFrom = events.length;
    this.runTown(room, events);
    // the answer carries what happened, as this seat sees it (no snapshots), so a talk pick gets its reply right away;
    // a retried intent gets the same answer
    const mine = this.eventsFor(events, idx).map(stripSnap);
    p.intents.push({ id, rev: room.rev + 1, events: mine, townFrom }); if (p.intents.length > 20) p.intents.shift();
    this.push(room, events, { by: idx, townFrom });
    return { rev: room.rev, events: mine, townFrom };
  }
  eventsFor(events, seat) { return this.eng.publicEvents ? this.eng.publicEvents(events, seat) : redactEvents(events); }

  // host: the town plays a seat (stalled / gone), or gives it back. A player may also hand over or take back their own seat.
  auto(p, room, { slot, on }) {
    if (room.status !== "play") bad(409, "over", "The game is not running.");
    if (!Number.isInteger(slot) || slot < 0 || slot > 3 || typeof on !== "boolean") bad(400, "bad_slot", "No such seat.");
    const s = room.slots[slot];
    if (!s.player) bad(409, "not_human", "The town already plays that seat.");
    if (s.player !== p.token && !this.canManage(room, p)) bad(403, "host", "Only the host can do that.");
    s.auto = on; if (on) s.everAuto = true;
    const events = [];
    if (on) this.runTown(room, events);
    this.push(room, events);
    return { rev: room.rev };
  }

  // Run the town until a person has to decide: AI neighbors, round ends, and human seats the town is playing.
  runTown(room, events) {
    const { eng, ai } = this; const st = room.state;
    for (let guard = 0; guard < 2000 && st.phase === "play"; guard++) {
      events.push(...eng.advance(st, ai.aiDecide));
      const autos = eng.awaitingSeats(st).filter((i) => room.slots[i].auto);
      if (!autos.length) break;
      for (const idx of autos) {
        for (let g = 0; g < 12 && eng.awaitingSeats(st).includes(idx); g++) {
          const a = ai.aiDecide(st, idx);
          if (!a || a.type === "end") { events.push(...eng.endTurn(st, idx)); break; }
          try { events.push(...eng.act(st, idx, a)); }
          catch (e) {
            if (!isEngineError(e)) throw e;
            events.push({ type: "pass", seat: idx, action: a.type, why: e.message });
            if (eng.awaitingSeats(st).includes(idx)) events.push(...eng.endTurn(st, idx));
          }
        }
        if (st.phase !== "play") break;
      }
    }
    const now = Date.now();
    for (const i of eng.awaitingSeats(st)) if (!room.turnSince[i] || room.turnSince[i].round !== st.round) room.turnSince[i] = { round: st.round, at: now };
    if (st.phase !== "play") this.finish(room);
  }

  finish(room) {
    if (room.final) return;
    const st = room.state; room.status = "over";
    const breakdown = this.score.scoreBreakdown(st);
    const score = this.score.scoreOf(st);
    const humanSeats = room.slots.map((s, i) => (s.player ? i : -1)).filter((i) => i >= 0);
    const mode = humanSeats.length === 1 ? "solo" : "online";
    const length = st.length || "long";
    const rec = {
      version: this.version, length, mode, humans: humanSeats.length, archetypes: st.seats.map((s) => s.archetype), humanSeats, seed: room.seed,
      score, breakdown, win: !!st.result?.win, round: st.round, names: humanSeats.map((i) => st.seats[i].name),
      assisted: room.slots.filter((s) => s.player && s.everAuto).length, room: room.code,
      players: humanSeats.map((i) => ({ seat: i, owner: this.players.get(room.slots[i].player)?.owner || "local", name: st.seats[i].name, archetype: st.seats[i].archetype })),
    };
    // a winter the town finished with nobody at any human seat is not a High Score
    const played = room.slots.some((s) => s.player && !s.auto);
    let saved = { id: null, rank: null };
    if (!played) this.log(`room ${room.code} over with every human seat played by the town: not recorded`);
    else try { saved = this.board.record(rec); } catch (e) { this.log("leaderboard write failed: " + e.message); }
    // each human seat's achievements, for the end screen
    const achievements = this.ach ? Object.fromEntries(humanSeats.map((i) => [i, this.ach.evaluateAchievements(st, i)])) : null;
    // stored per owner (player token / signed-in person): only for seats a person was playing at the end of a recorded winter
    room.newAch = {};
    if (achievements && played) for (const i of humanSeats) {
      const s = room.slots[i]; if (s.auto) continue;
      const owner = this.players.get(s.player)?.owner;
      try { room.newAch[i] = this.board.award(owner, achievements[i], { length, gameId: saved.id }); } catch (e) { this.log("achievement write failed: " + e.message); }
    }
    room.final = { recorded: played, score, breakdown, win: rec.win, round: rec.round, mode, humans: rec.humans, rank: saved.rank, gameId: saved.id, assisted: rec.assisted,
      version: this.version, length, board: { version: this.version, length, mode, humans: rec.humans }, achievements };
    this.log(`room ${room.code} over: score ${score} (${mode}, ${rec.humans} human) rank ${saved.rank}`);
  }

  close(room, why) {
    for (const t of room.members) { const p = this.players.get(t); if (p && p.room === room.code) p.room = null; }
    for (const t of room.members) { const p = this.players.get(t); if (p) for (const s of p.streams) if (s.code === room.code) { s.send("closed", { why }); s.end(); } }
    this.rooms.delete(room.code);
    this.log(`room ${room.code} closed: ${why}`);
  }
  sweep() {
    const now = Date.now();
    for (const r of [...this.rooms.values()]) {
      const idle = now - r.lastActive;
      const anyone = [...r.members].some((t) => this.players.get(t)?.streams.size);
      if (idle > LIMITS.roomIdleMs || (r.status === "over" && idle > LIMITS.overIdleMs && !anyone) || (r.status === "lobby" && idle > LIMITS.lobbyIdleMs)) this.close(r, "The room expired.");
      else if (r.status === "over" && idle > LIMITS.overIdleMs * 2) this.close(r, "The room expired.");
    }
    for (const [k, v] of this.rate) { const f = v.filter((t) => now - t < 60e3); if (f.length) this.rate.set(k, f); else this.rate.delete(k); }
    for (const p of [...this.players.values()]) if (!p.room && !p.streams.size && now - p.lastSeen > 24 * 3600e3) this.players.delete(p.token);
  }

  // ---------- what a client sees ----------
  view(room, p) {
    const st = room.state; const you = this.slotOf(room, p);
    const awaiting = st && room.status === "play" ? this.eng.awaitingSeats(st) : [];
    const slots = room.slots.map((s, i) => {
      const q = s.player && this.players.get(s.player);
      return {
        archetype: s.archetype, human: !!s.player, you: i === you, host: s.player === room.host, auto: s.auto,
        name: st ? st.seats[i].name : q ? q.name : null,
        connected: !!(q && q.streams.size), waiting: awaiting.includes(i),
        waitingSince: awaiting.includes(i) && room.turnSince[i] ? room.turnSince[i].at : null,
      };
    });
    return {
      code: room.code, mode: room.mode, status: room.status, rev: room.rev, version: this.version, length: room.length || DEFAULT_GAME_LENGTH,
      you, youName: p.name, isHost: room.host === p.token, canManage: this.canManage(room, p),
      slots, waiting: awaiting.filter((i) => !room.slots[i].auto).map((i) => slots[i].name),
      state: st ? (this.eng.publicView ? this.eng.publicView(st, you) : redact(st)) : null, now: Date.now(),
      // final: the same for everyone, plus your own achievements (all earned this game, and the ones that are new for you)
      final: room.final ? { ...room.final, myAchievements: (room.final.achievements && room.final.achievements[you]) || [], newAchievements: (room.newAch && room.newAch[you]) || [],
        achievementsSaved: !!(room.newAch && you >= 0 && Object.prototype.hasOwnProperty.call(room.newAch, you)) } : null,
    };
  }
  // meta: { by: the seat whose move this was, townFrom: index in events where the town's part starts }
  push(room, events = null, meta = {}) {
    room.rev += 1;
    // events are viewed per seat: snapshots inside them hold the whole state (deck order, RNG state)
    for (const t of room.members) {
      const p = this.players.get(t); if (!p) continue;
      if (!p.streams.size) continue;
      const seat = this.slotOf(room, p);
      const ev = !events ? [] : this.eventsFor(events, seat);
      const by = Number.isInteger(meta.by) ? meta.by : null;
      for (const s of p.streams) if (s.code === room.code) s.send("update", { rev: room.rev, events: ev, view: this.view(room, p), by, townFrom: by === null ? 0 : meta.townFrom ?? ev.length });
    }
  }
  attach(p, room, stream) {
    if (p.streams.size >= LIMITS.streamsPerPlayer) { const old = [...p.streams][0]; old.end(); p.streams.delete(old); this.streams--; }
    if (this.streams >= LIMITS.streamsTotal) bad(503, "busy", "Too many connections.");
    p.streams.add(stream); this.streams++;
    if (room.host === p.token) room.hostAwaySince = 0;
    stream.send("sync", { rev: room.rev, view: this.view(room, p) });
    this.pushPresence(room, p);
  }
  detach(p, room, stream) {
    if (!p.streams.delete(stream)) return;
    this.streams--;
    if (room && this.rooms.get(room.code) === room) {
      if (room.host === p.token && !p.streams.size) room.hostAwaySince = Date.now();
      this.pushPresence(room, p);
    }
  }
  // connection changes: a light update (no rev change, no events) so the seat list shows who is here
  pushPresence(room) {
    for (const t of room.members) {
      const q = this.players.get(t); if (!q) continue;
      for (const s of q.streams) if (s.code === room.code) s.send("presence", { rev: room.rev, view: this.view(room, q) });
    }
  }
}

function defaultName(email) {
  if (!email) return "";
  return cleanName(String(email).split("@")[0].replace(/[._+-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())) || "";
}

// fallback for an engine without publicView: hide the order of the Event card decks from clients.
function redactSeat(s) { return { ...s, deck: s.deck.map(() => null) }; }
export function redact(st) {
  const o = { ...st, seats: st.seats.map(redactSeat) };
  delete o.rngState;
  return o;
}
const stripSnap = (e) => { if (!e.snap) return e; const { snap, ...rest } = e; void snap; return rest; };
function redactEvents(events) {
  return events.map((e) => (e.snap ? { ...e, snap: redact(e.snap) } : e));
}
