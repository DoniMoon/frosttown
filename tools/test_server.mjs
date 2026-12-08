// FrostTown online server tests: node tools/test_server.mjs
// Spawns server/server.mjs on a free port with a temp data dir (web = this repo's web/), then plays through the HTTP API.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { scoreOf } from "../web/js/engine/score.js";
import { legalActions } from "../web/js/engine/state.js";
import { LIMITS } from "../server/rooms.mjs";
import { compatible, versionMajor, CLIENT_VERSION, mergeAchievements } from "../web/js/net/api.js";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const data = fs.mkdtempSync(path.join(os.tmpdir(), "frosttown-test-"));
const temps = [data];
// start server/server.mjs on a free port; resolves { proc, port }
async function spawnServer(extra, dataDir) {
  const proc = spawn(process.execPath, [path.join(root, "server/server.mjs"), "--port", "0", "--web", path.join(root, "web"), "--data", dataDir, "--version", "test", ...extra], { stdio: ["ignore", "pipe", "pipe"] });
  let out = ""; proc.stderr.on("data", (d) => (out += d));
  const port = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("server did not start: " + out)), 8000);
    proc.stdout.on("data", (d) => { out += d; const m = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(out); if (m) { clearTimeout(t); resolve(+m[1]); } });
    proc.on("exit", (c) => reject(new Error("server exited " + c + ": " + out)));
  });
  return { proc, port, stop: () => { proc.kill("SIGTERM"); return new Promise((r) => (proc.exitCode !== null ? r() : proc.on("exit", r))); } };
}
// a database without the `length` column plus a row that keeps the length in the version ("<version>.<length>"): the server
// migrates it on open
{
  const db = new DatabaseSync(path.join(data, "leaderboard.db"));
  db.exec(`CREATE TABLE games (id INTEGER PRIMARY KEY AUTOINCREMENT, ended_at TEXT NOT NULL, version TEXT NOT NULL, mode TEXT NOT NULL, humans INTEGER NOT NULL,
      archetypes TEXT NOT NULL, human_seats TEXT NOT NULL, seed INTEGER NOT NULL, score INTEGER NOT NULL, breakdown TEXT NOT NULL, win INTEGER NOT NULL,
      round INTEGER NOT NULL, names TEXT NOT NULL, assisted INTEGER NOT NULL DEFAULT 0, room TEXT);
    CREATE INDEX games_board ON games (version, mode, humans, score DESC);
    CREATE TABLE game_players (game_id INTEGER NOT NULL REFERENCES games(id), seat INTEGER NOT NULL, owner TEXT NOT NULL, name TEXT NOT NULL, archetype TEXT NOT NULL);`);
  const ins = db.prepare("INSERT INTO games (ended_at, version, mode, humans, archetypes, human_seats, seed, score, breakdown, win, round, names, assisted, room) VALUES (?, ?, ?, ?, '[]', '[0]', 1, ?, '{\"parts\":[]}', 1, 18, ?, 0, '1234')");
  ins.run("2026-11-01T00:00:00Z", "v4", "solo", 1, 777, '["Old Timer"]');
  ins.run("2026-11-02T00:00:00Z", "test", "solo", 1, 555, '["Legacy"]');            // no length: read as Long
  ins.run("2026-11-26T00:00:00Z", "test.standard", "online", 2, 444, '["Wip","Row"]');   // length kept in the version: split back
  db.close();
}
// the same-origin deployment behind an authenticating proxy: it sets a verified X-Demo-User, the server serves the game too
const main = await spawnServer(["--trust-identity-header"], data);
const proc = main.proc; const port = main.port;
const B = `http://127.0.0.1:${port}/`;
let passed = 0; const ok = (name) => { passed++; console.log("ok", name); };
const allText = [];   // every response body, to check that no email ever reaches a client

async function req(method, p, { body, token, email, raw = false } = {}) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers["x-ft-token"] = token;
  if (email) headers["x-demo-user"] = email;
  const r = await fetch(B + p, { method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const text = await r.text(); allText.push(text);
  let j = null; try { j = JSON.parse(text); } catch {}
  return raw ? { status: r.status, text, headers: r.headers } : { status: r.status, ...j };
}
const rawGet = (p) => new Promise((resolve) => { http.get({ host: "127.0.0.1", port, path: p }, (r) => { let t = ""; r.on("data", (d) => (t += d)); r.on("end", () => resolve({ status: r.statusCode, text: t })); }); });

// a minimal SSE reader
function sse(code, token, sink = null) {
  const ctl = new AbortController(); const msgs = []; let wake = null;
  const done = (async () => {
    try {
      const r = await fetch(`${B}api/rooms/${code}/stream?token=${token}`, { signal: ctl.signal });
      if (r.status !== 200) { msgs.push({ kind: "http", status: r.status }); wake && wake(); return; }
      const dec = new TextDecoder(); let buf = "";
      for await (const chunk of r.body) {
        buf += dec.decode(chunk, { stream: true });
        let i; while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = /^event: (.*)$/m.exec(block); const da = /^data: (.*)$/m.exec(block);
          if (ev && da) { allText.push(da[1]); const mo = { kind: ev[1], ...JSON.parse(da[1]) }; if (sink) sink.push(mo); msgs.push(mo); wake && wake(); }
        }
      }
    } catch (e) { if (e.name !== "AbortError") throw e; }
  })();
  return {
    msgs, close() { ctl.abort(); return done; },
    async next(pred = () => true, ms = 4000) {
      const t0 = Date.now();
      for (;;) {
        const i = msgs.findIndex(pred); if (i >= 0) return msgs.splice(0, i + 1).pop();
        if (Date.now() - t0 > ms) throw new Error("sse timeout; have " + msgs.map((m) => m.kind).join(","));
        await new Promise((r) => { wake = r; setTimeout(r, 100); });
      }
    },
  };
}
const hello = async (email) => (await req("POST", "api/hello", { body: {}, email })).token;
const view = async (code, token, email) => (await req("GET", `api/rooms/${code}`, { token, email })).view;
const act = (code, token, action, email, id = "i" + Math.random().toString(36).slice(2, 12)) => req("POST", `api/rooms/${code}/act`, { body: { id, action }, token, email });

const EA = "alice.liddell@example.com", EB = "bob@example.com", EC = "carol@example.com", ED = "dave@example.com";
try {
  // ---- health, static files, traversal
  let r = await req("GET", "api/health");
  assert.equal(r.status, 200); assert.equal(r.ok, true); assert.equal(r.app, "frosttown"); assert.equal(r.version, "test");
  r = await req("GET", "", { raw: true }); assert.equal(r.status, 200); assert.match(r.text, /<title>FrostTown<\/title>/);
  r = await req("GET", "js/engine/state.js", { raw: true }); assert.equal(r.status, 200); assert.match(r.headers.get("content-type"), /javascript/);
  for (const p of ["/../server/server.mjs", "/%2e%2e/server/server.mjs", "/js/%2e%2e/%2e%2e/server/db.mjs", "/..%2fserver%2fserver.mjs", "/.gitignore", "/%00", "/js/../../tools/test_server.mjs"]) {
    const x = await rawGet(p); assert.ok(x.status === 404 || x.status === 400, p + " -> " + x.status); assert.doesNotMatch(x.text, /import /, p);
  }
  r = await req("GET", "api/nope"); assert.equal(r.status, 404);
  r = await req("GET", "data/online.json"); assert.equal(r.ok, true, "the probe path is answered by the server, not the static file");
  ok("health, static files, no path traversal");

  // ---- existing boards survive the migration (rows without a length = Long; "<version>.<length>" rows split back)
  r = await req("GET", "api/leaderboard?humans=1&length=long&version=v4"); assert.equal(r.rows.length, 1); assert.equal(r.rows[0].score, 777); assert.equal(r.rows[0].length, "long");
  r = await req("GET", "api/leaderboard?humans=1&length=long"); assert.deepEqual(r.rows.map((x) => x.score), [555], "old rows of this version are on its Long board");
  r = await req("GET", "api/leaderboard?humans=2&length=standard"); assert.deepEqual(r.rows.map((x) => x.score), [444], "work-in-progress row moved to version test, Standard");
  r = await req("GET", "api/leaderboard?humans=1&length=short"); assert.equal(r.rows.length, 0);
  r = await req("GET", "api/leaderboard?mode=online&humans=1"); assert.equal(r.status, 400, "mode must match humans");
  {
    const db = new DatabaseSync(path.join(data, "leaderboard.db"), { readOnly: true });
    const cols = db.prepare("PRAGMA table_info(games)").all().map((c) => c.name); assert.ok(cols.includes("length"));
    const idx = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'games'").all().map((x) => x.name);
    assert.ok(idx.includes("games_board_len") && !idx.includes("games_board"), "board index includes length: " + idx);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM games WHERE version LIKE '%.standard'").get().n, 0);
    db.close();
  }
  ok("v5: leaderboard migration (length column, old rows Long, wip rows split, new index)");

  // ---- the client's version check (online play only with a server of the same major version)
  assert.equal(CLIENT_VERSION, "v5");
  assert.equal(compatible("v5"), true); assert.equal(compatible("v5-test"), true); assert.equal(compatible("v5.2"), true);
  assert.equal(compatible("v4"), false); assert.equal(compatible("v3"), false); assert.equal(compatible("v50"), false);
  assert.equal(compatible("dev"), false); assert.equal(compatible("test"), false); assert.equal(compatible(null), false);
  assert.equal(versionMajor("v12-x"), 12);
  r = await req("POST", "api/hello", { body: {} }); assert.equal(r.version, "test", "hello says the server version");
  const merged = mergeAchievements(["read_proud", { id: "no_freeze", at: "2026-11-20T00:00:00Z" }], [{ id: "no_freeze", at: "2026-11-10T00:00:00Z", length: "short" }, { id: "fit_meal", at: "2026-11-11T00:00:00Z" }]);
  assert.deepEqual(merged.map((x) => [x.id, x.where]).sort(), [["fit_meal", "online"], ["no_freeze", "both"], ["read_proud", "local"]]);
  assert.equal(merged.find((x) => x.id === "no_freeze").at, "2026-11-10T00:00:00Z", "earliest time kept");
  assert.deepEqual(mergeAchievements({ read_stoic: true }, null).map((x) => x.id), ["read_stoic"]);
  ok("v5: client version check (major match), achievement merge");

  // ---- players, input checks
  const A = await hello(EA), Bt = await hello(EB), C = await hello(EC), D = await hello(ED);
  assert.match(A, /^[0-9a-f]{32}$/); assert.notEqual(A, Bt);
  r = await req("POST", "api/hello", { body: { token: A }, email: EA }); assert.equal(r.token, A); assert.equal(r.name, "Alice Liddell", "default name = local part");
  r = await req("POST", "api/hello", { body: { token: "f".repeat(32) } }); assert.notEqual(r.token, "f".repeat(32), "client-chosen tokens are not accepted");
  r = await req("POST", "api/rooms", { body: {}, token: "bad" }); assert.equal(r.status, 401);
  r = await req("POST", "api/rooms", { body: "not json", token: A, email: EA }); assert.equal(r.status, 400);
  r = await fetch(B + "api/rooms", { method: "POST", headers: { "x-ft-token": A, "content-type": "text/plain" }, body: "{}" }); assert.equal(r.status, 415);
  r = await req("POST", "api/rooms", { body: { name: "x".repeat(20000) }, token: A, email: EA }); assert.equal(r.status, 413);
  ok("tokens and input checks");

  // ---- create / join / wrong code / lobby
  r = await req("POST", "api/rooms", { body: { name: "Ann<b>" }, token: A, email: EA });
  assert.equal(r.status, 200); const code = r.code; assert.match(code, /^[1-9]\d{3}$/);
  assert.equal(r.view.status, "lobby"); assert.equal(r.view.you, 0); assert.equal(r.view.isHost, true); assert.equal(r.view.slots[0].name, "Annb", "names are cleaned");
  const wrong = code === "1000" ? "1001" : "1000";
  r = await req("POST", `api/rooms/${wrong}/join`, { body: {}, token: Bt, email: EB }); assert.equal(r.status, 404); assert.equal(r.code, "no_room");
  r = await req("POST", `api/rooms/abcd/join`, { body: {}, token: Bt, email: EB }); assert.equal(r.status, 404);
  r = await req("POST", `api/rooms/${code}/join`, { body: { name: "Ben" }, token: Bt, email: EB });
  assert.equal(r.status, 200); assert.equal(r.view.you, 1); assert.equal(r.view.isHost, false);
  r = await req("POST", `api/rooms/${code}/seat`, { body: { slot: 1, archetype: "elder" }, token: Bt, email: EB }); assert.equal(r.status, 200);
  r = await req("POST", `api/rooms/${code}/seat`, { body: { slot: 0, archetype: "blue" }, token: Bt, email: EB }); assert.equal(r.status, 409, "someone else's seat");
  r = await req("POST", `api/rooms/${code}/seat`, { body: { slot: 3, archetype: "white" }, token: Bt, email: EB }); assert.equal(r.status, 403, "only the host picks the town's seats");
  r = await req("POST", `api/rooms/${code}/seat`, { body: { slot: 3, archetype: "white" }, token: A, email: EA }); assert.equal(r.status, 409, "the host already plays white");
  r = await req("POST", `api/rooms/${code}/seat`, { body: { slot: 3, archetype: "elder" }, token: A, email: EA }); assert.equal(r.status, 409, "Ben plays elder");
  r = await req("POST", `api/rooms/${code}/seat`, { body: { slot: 3, archetype: "student" }, token: A, email: EA }); assert.equal(r.status, 200, "a town seat swaps");
  r = await req("GET", `api/rooms/${code}`, { token: A, email: EA });
  assert.equal(new Set(r.view.slots.map((s) => s.archetype)).size, 4, "every neighbor once: " + r.view.slots.map((s) => s.archetype));
  assert.equal(r.view.slots[1].archetype, "elder"); assert.equal(r.view.slots[3].archetype, "student");
  r = await req("POST", `api/rooms/${code}/seat`, { body: { slot: 1, archetype: "wizard" }, token: Bt, email: EB }); assert.equal(r.status, 400);
  r = await req("GET", `api/rooms/${code}`, { token: C, email: EC }); assert.equal(r.status, 404, "not a member");
  r = await req("POST", `api/rooms/${code}/start`, { body: {}, token: Bt, email: EB }); assert.equal(r.status, 403, "only the host starts");
  ok("create, join, wrong code, lobby seats");

  // ---- join rate limit (per signed-in person, not per token)
  let limited = 0;
  for (let i = 0; i < 12; i++) {
    const tok = await hello(EC);   // a fresh token each time does not help
    r = await req("POST", `api/rooms/${String(1000 + ((+code + 1 + i) % 9000))}/join`, { body: {}, token: tok, email: EC });
    if (r.status === 429) limited++;
  }
  assert.ok(limited >= 2, "join attempts are rate limited: " + limited);
  ok("join rate limit");

  // ---- start; both humans must end
  const sa = sse(code, A), sb = sse(code, Bt);
  let m = await sa.next((x) => x.kind === "sync"); assert.equal(m.view.status, "lobby");
  r = await req("POST", `api/rooms/${code}/start`, { body: {}, token: A, email: EA }); assert.equal(r.status, 200);
  m = await sb.next((x) => x.kind === "update" && x.view.status === "play");
  let v = m.view; assert.equal(v.you, 1); assert.deepEqual(v.slots.map((s) => s.human), [true, true, false, false]);
  assert.deepEqual(v.slots.map((s) => s.archetype), ["white", "elder", "blue", "student"]);
  assert.equal(v.state.turnPhase, "humans"); assert.deepEqual(v.waiting.sort(), ["Annb", "Ben"]);
  assert.ok(v.state.seats.every((s) => s.deck.every((c) => c === null)), "decks are hidden"); assert.equal(v.state.rngState, undefined);
  const round0 = v.state.round;
  r = await req("POST", `api/rooms/${code}/join`, { body: {}, token: D, email: ED }); assert.equal(r.status, 409, "can't join a started game");
  ok("start, view, hidden decks");

  // ---- illegal / wrong seat / bad input
  r = await act(code, A, { type: "give", to: 0, amounts: { money: 1 } }, EA); assert.equal(r.status, 409); assert.equal(r.code, "illegal");
  r = await act(code, A, { type: "fly" }, EA); assert.equal(r.status, 409); assert.equal(r.code, "bad_action");
  r = await act(code, A, { type: "give", to: 9 }, EA); assert.equal(r.status, 400);
  r = await act(code, A, { type: "listen", to: 1, choices: [0, 0, 0, 0, 0, 0, 0, 0] }, EA); assert.equal(r.status, 400);
  r = await act(code, A, "draw", EA); assert.equal(r.status, 400);
  r = await req("POST", `api/rooms/${code}/act`, { body: { id: "x", action: { type: "draw" } }, token: A, email: EA }); assert.equal(r.status, 400, "intent id required");
  r = await act(code, C, { type: "draw" }, EC); assert.equal(r.status, 404, "outsider");
  v = await view(code, A, EA); assert.equal(v.state.turnCount, 0, "nothing applied");
  // A takes one action (dup id applied once), then ends; B has not ended -> still the human phase
  const id1 = "dup-" + Date.now();
  v = await view(code, A, EA); assert.equal(v.state.seats[0].stats.drew, 1, "the Event card was dealt when the turn opened");
  r = await act(code, A, { type: "draw" }, EA); assert.equal(r.status, 409, "draw is not a chosen action"); assert.equal(r.code, "illegal");
  r = await act(code, A, { type: "meditate" }, EA, id1); assert.equal(r.status, 200);
  const rev1 = r.rev;
  r = await act(code, A, { type: "meditate" }, EA, id1); assert.equal(r.status, 200); assert.equal(r.dup, true); assert.equal(r.rev, rev1);
  v = await view(code, A, EA); assert.equal(v.state.seats[0].actionsLeft, 1, "retried intent applied once");
  r = await act(code, A, { type: "end" }, EA); assert.equal(r.status, 200);
  r = await act(code, A, { type: "meditate" }, EA); assert.equal(r.status, 409); assert.equal(r.code, "not_your_turn", "ended seat can't act");
  v = await view(code, A, EA);
  assert.equal(v.state.turnPhase, "humans"); assert.equal(v.state.round, round0); assert.deepEqual(v.waiting, ["Ben"]);
  assert.equal(v.slots[1].waiting, true); assert.ok(v.slots[1].waitingSince > 0);
  m = await sb.next((x) => x.kind === "update" && x.rev === rev1); assert.ok(m.events.some((e) => e.type === "meditate" && e.seat === 0), "B sees A's action");
  r = await act(code, Bt, { type: "end" }, EB); assert.equal(r.status, 200);
  v = await view(code, A, EA);
  assert.equal(v.state.round, round0 + 1); assert.equal(v.state.turnPhase, "humans"); assert.deepEqual(v.waiting.sort(), ["Annb", "Ben"]);
  m = await sa.next((x) => x.kind === "update" && x.rev === r.rev);
  assert.ok(m.events.some((e) => e.type === "phase" && e.phase === "neighbors")); assert.ok(m.events.some((e) => e.type === "round_end"));
  assert.ok(m.events.some((e) => e.type === "turn_start" && e.seat === 2), "neighbors played");
  ok("illegal act, wrong seat, duplicate intent, both humans must end");

  // ---- reconnect: a new stream starts with a full sync of the current state
  await sb.close();
  const sb2 = sse(code, Bt);
  m = await sb2.next((x) => x.kind === "sync");
  const cur = await view(code, Bt, EB);
  assert.equal(m.rev, cur.rev); assert.equal(JSON.stringify(m.view.state), JSON.stringify(cur.state)); assert.equal(m.view.you, 1);
  r = await req("POST", `api/rooms/${code}/join`, { body: {}, token: Bt, email: EB }); assert.equal(r.status, 200, "rejoin the same seat after a refresh"); assert.equal(r.view.you, 1);
  r = await req("POST", "api/hello", { body: { token: Bt }, email: EB }); assert.equal(r.room.code, code);
  ok("reconnect resync and rejoin");

  // ---- hand a stalled seat to the town and back
  r = await req("POST", `api/rooms/${code}/auto`, { body: { slot: 0, on: true }, token: Bt, email: EB }); assert.equal(r.status, 403, "only the host hands over someone else's seat");
  r = await req("POST", `api/rooms/${code}/auto`, { body: { slot: 2, on: true }, token: A, email: EA }); assert.equal(r.status, 409, "town seat");
  r = await act(code, A, { type: "end" }, EA); assert.equal(r.status, 200);   // A done; waiting for B
  r = await req("POST", `api/rooms/${code}/auto`, { body: { slot: 1, on: true }, token: A, email: EA }); assert.equal(r.status, 200);
  v = await view(code, A, EA);
  assert.equal(v.state.round, round0 + 2, "the town played B's turn, the round went on"); assert.equal(v.slots[1].auto, true);
  assert.deepEqual(v.waiting, ["Annb"], "B's seat is not waited for");
  r = await act(code, Bt, { type: "end" }, EB); assert.equal(r.status, 409); assert.equal(r.code, "auto");
  r = await req("POST", `api/rooms/${code}/auto`, { body: { slot: 1, on: false }, token: Bt, email: EB }); assert.equal(r.status, 200, "a player can take their own seat back");
  v = await view(code, Bt, EB); assert.equal(v.slots[1].auto, false); assert.deepEqual(v.waiting, ["Annb"], "the town already played B's turn this round");
  r = await act(code, A, { type: "end" }, EA); assert.equal(r.status, 200);
  v = await view(code, Bt, EB); assert.equal(v.state.round, round0 + 3); assert.deepEqual(v.waiting.sort(), ["Annb", "Ben"], "B is waited for again");
  ok("hand to the town and back");

  // ---- play to the end: A plays, B goes to the town; the game over writes one leaderboard row
  r = await req("POST", `api/rooms/${code}/auto`, { body: { slot: 1, on: true }, token: A, email: EA }); assert.equal(r.status, 200);
  for (let guard = 0; guard < 200; guard++) {
    v = await view(code, A, EA);
    if (v.status === "over") break;
    const legal = legalActions({ ...v.state, seats: v.state.seats }, 0);
    const pick = legal.find((l) => l.type === "rest" && l.ok) ? { type: "rest" } : { type: "end" };
    r = await act(code, A, pick, EA); assert.equal(r.status, 200, JSON.stringify(r));
  }
  assert.equal(v.status, "over"); assert.equal(v.state.phase, "over");
  const final = v.final; assert.ok(final && Number.isInteger(final.score));
  assert.equal(final.score, scoreOf(v.state), "score = scoreOf(server state)");
  assert.equal(final.mode, "online"); assert.equal(final.humans, 2); assert.equal(final.rank, 1); assert.equal(final.assisted, 1);
  r = await act(code, A, { type: "end" }, EA); assert.equal(r.status, 409, "no moves after game over");
  m = await sa.next((x) => x.kind === "update" && x.view.status === "over", 8000); assert.equal(m.view.final.score, final.score);
  r = await req("GET", "api/leaderboard?mode=online&humans=2", { email: EB });
  assert.equal(r.rows.length, 1); assert.equal(r.rows[0].score, final.score); assert.deepEqual(r.rows[0].names, ["Annb", "Ben"]);
  assert.equal(r.rows[0].mine, true); assert.equal(r.best.score, final.score); assert.equal(r.best.rank, 1); assert.equal(r.total, 1);
  r = await req("GET", "api/leaderboard?mode=online&humans=2", { email: EC }); assert.equal(r.rows[0].mine, false); assert.equal(r.best, null);
  r = await req("GET", "api/leaderboard?mode=solo&humans=1"); assert.equal(r.rows.length, 0);
  r = await req("GET", "api/leaderboard?mode=x&humans=9"); assert.equal(r.status, 400);
  ok(`full game to game over (round ${v.state.round}, score ${final.score}), leaderboard row`);
  sa.close(); sb2.close();

  // ---- solo: a 1-human room on the server; nobody else can join it; its row lands on the solo board
  r = await req("POST", "api/rooms", { body: { solo: true, name: "Dee", archetypes: ["student", "blue", "white", "elder"] }, token: D, email: ED });
  assert.equal(r.status, 200); assert.equal(r.view.status, "play"); assert.equal(r.view.mode, "solo"); assert.equal(r.view.state.seats[0].archetype, "student");
  const scode = r.code;
  r = await req("POST", `api/rooms/${scode}/join`, { body: {}, token: Bt, email: EB }); assert.equal(r.status, 404, "solo rooms are private");
  r = await req("POST", "api/rooms", { body: { solo: true, archetypes: ["student"] }, token: D, email: ED }); assert.equal(r.status, 400);
  // walking away from a ranked solo winter (starting another one) closes it: the town does not finish it for you
  r = await req("POST", "api/rooms", { body: { solo: true, name: "Dee" }, token: D, email: ED }); assert.equal(r.status, 200);
  r = await req("GET", `api/rooms/${scode}`, { token: D, email: ED }); assert.equal(r.status, 404, "the abandoned solo room is closed");
  const scode2 = (await req("POST", "api/hello", { body: { token: D }, email: ED })).room.code;
  // a winter where the town plays every human seat at the end is not recorded
  r = await req("POST", `api/rooms/${scode2}/auto`, { body: { slot: 0, on: true }, token: D, email: ED });
  v = await view(scode2, D, ED); assert.equal(v.status, "over"); assert.equal(v.final.recorded, false); assert.equal(v.final.rank, null);
  r = await req("GET", "api/leaderboard?mode=solo&humans=1", { email: ED }); assert.equal(r.rows.length, 0, "abandoned / all-AI winters are not High Scores");
  // a solo winter played by hand lands on the solo board
  r = await req("POST", "api/rooms", { body: { solo: true, name: "Dee" }, token: D, email: ED }); const scode3 = r.code;
  for (let guard = 0; guard < 200; guard++) {
    v = await view(scode3, D, ED); if (v.status === "over") break;
    const legal = legalActions(v.state, 0);
    r = await act(scode3, D, legal.find((l) => l.type === "meditate" && l.ok) ? { type: "meditate" } : { type: "end" }, ED); assert.equal(r.status, 200);
  }
  assert.equal(v.status, "over"); assert.equal(v.final.recorded, true);
  r = await req("GET", "api/leaderboard?mode=solo&humans=1", { email: ED });
  assert.equal(r.rows.length, 1); assert.equal(r.rows[0].score, scoreOf(v.state)); assert.equal(r.best.score, r.rows[0].score); assert.deepEqual(r.rows[0].names, ["Dee"]);
  ok("solo room: server-run, private, abandoned/all-AI winters not recorded, played winter on the solo board");

  // ---- game length, talks pick by pick, support, one board per length
  {
    const EE = "erin@example.com", EF = "frank@example.com";
    const E1 = await hello(EE), F1 = await hello(EF);
    r = await req("POST", "api/rooms", { body: { name: "Erin", length: "epic" }, token: E1, email: EE }); assert.equal(r.status, 400, "bad length");
    r = await req("POST", "api/rooms", { body: { name: "Erin", length: "short" }, token: E1, email: EE }); assert.equal(r.view.length, "short");
    const c5 = r.code;
    r = await req("POST", `api/rooms/${c5}/join`, { body: { name: "Fay" }, token: F1, email: EF }); assert.equal(r.status, 200);
    r = await req("POST", `api/rooms/${c5}/length`, { body: { length: "standard" }, token: F1, email: EF }); assert.equal(r.status, 403, "only the host");
    r = await req("POST", `api/rooms/${c5}/length`, { body: { length: "huge" }, token: E1, email: EE }); assert.equal(r.status, 400);
    r = await req("POST", `api/rooms/${c5}/length`, { body: { length: "standard" }, token: E1, email: EE }); assert.equal(r.status, 200);
    const se = sse(c5, E1), sf = sse(c5, F1);
    await se.next((x) => x.kind === "sync");
    r = await req("POST", `api/rooms/${c5}/start`, { body: {}, token: E1, email: EE }); assert.equal(r.status, 200);
    let mm = await sf.next((x) => x.kind === "update" && x.view.status === "play");
    let v5 = mm.view; assert.equal(v5.length, "standard"); assert.equal(v5.state.rounds, 12);
    assert.equal(v5.state.hidden, undefined, "no hidden personalities"); assert.equal(v5.state.guesses, undefined); assert.ok(v5.state.seats.every((x) => x.tells === undefined));
    // bad fields and an unknown action type
    r = await act(c5, E1, { type: "pick", option: 12 }, EE); assert.equal(r.status, 400);
    r = await act(c5, E1, { type: "support", kind: "Gift!", to: 2 }, EE); assert.equal(r.status, 400);
    r = await act(c5, E1, { type: "guess", to: 2, personality: "stoic" }, EE); assert.equal(r.status, 409, "no guesses any more"); assert.equal(r.code, "bad_action");
    // a support action
    r = await act(c5, E1, { type: "support", kind: "gift", to: 2 }, EE); assert.equal(r.status, 200);
    mm = await sf.next((x) => x.kind === "update" && x.events.some((e) => e.type === "support"));
    { const su = mm.events.find((e) => e.type === "support"); assert.equal(su.reaction, undefined); assert.ok(su.line); }
    // a talk, pick by pick: each reply comes back as an event
    r = await act(c5, E1, { type: "talk", to: 3 }, EE); assert.equal(r.status, 200);
    r = await act(c5, E1, { type: "meditate" }, EE); assert.equal(r.status, 409); assert.equal(r.code, "talking");
    for (let i = 0; i < 3; i++) {
      r = await act(c5, E1, { type: "pick", option: 0 }, EE); assert.equal(r.status, 200);
      mm = await se.next((x) => x.kind === "update" && x.events.some((e) => e.type === "talk_pick" && e.step === i));
      const pk = mm.events.find((e) => e.type === "talk_pick"); assert.equal(pk.good, true, "option 0 fits"); assert.equal(pk.reaction, undefined); assert.ok(pk.reply);
    }
    assert.ok(mm.events.some((e) => e.type === "listen"), "the third pick finishes the talk");
    v5 = await view(c5, E1, EE); assert.deepEqual(v5.waiting, ["Fay"], "Erin's two actions are spent");
    // snapshots inside Fay's events: no RNG state, no hidden fields
    r = await act(c5, F1, { type: "meditate" }, EF); assert.equal(r.status, 200);
    r = await act(c5, F1, { type: "end" }, EF); assert.equal(r.status, 200);
    mm = await sf.next((x) => x.kind === "update" && x.events.some((e) => e.snap));
    for (const e of mm.events.filter((x) => x.snap)) { assert.equal(e.snap.hidden, undefined); assert.equal(e.snap.rngState, undefined); }
    // play to the end
    r = await req("POST", `api/rooms/${c5}/auto`, { body: { slot: 1, on: true }, token: E1, email: EE }); assert.equal(r.status, 200);
    for (let guard = 0; guard < 200; guard++) {
      v5 = await view(c5, E1, EE); if (v5.status === "over") break;
      r = await act(c5, E1, { type: "end" }, EE); assert.equal(r.status, 200);
    }
    assert.equal(v5.status, "over"); assert.equal(v5.state.hidden, undefined);
    assert.equal(v5.final.length, "standard"); assert.equal(v5.final.debrief, undefined, "no personality reveal"); assert.ok(Array.isArray(v5.final.achievements[0]));
    assert.deepEqual(v5.final.breakdown.parts.map((x) => x.key).filter((k) => k === "read" || k === "fit"), [], "no personality score terms");
    assert.equal(v5.final.score, scoreOf(v5.state));
    r = await req("GET", "api/leaderboard?mode=online&humans=2&length=standard", { email: EE }); assert.equal(r.rows.filter((x) => x.names[0] === "Erin").length, 1); assert.equal(r.length, "standard");
    r = await req("GET", "api/leaderboard?mode=online&humans=2&length=short", { email: EE }); assert.ok(r.rows.every((x) => x.score !== v5.final.score || x.names[0] !== "Erin"), "boards kept apart by length");
    r = await req("GET", "api/leaderboard?mode=online&humans=2&length=x"); assert.equal(r.status, 400);
    se.close(); sf.close();
    ok("v5: length, no hidden fields, support, talk picks, guesses refused, achievements, per-length board");
  }

  // ---- four people, Short. Everything each person receives is kept and scanned: no RNG state, no deck order, no
  // hidden / guesses / tells fields, no personality words.
  {
    const EM = ["gil@example.com", "hal@example.com", "ivy@example.com", "jo@example.com"];
    const T = []; for (const e of EM) T.push(await hello(e));
    const got = [[], [], [], []];   // payloads per seat (views, SSE messages, act answers)
    const as = async (i, method, p, body) => { const x = await req(method, p, { body, token: T[i], email: EM[i] }); got[i].push({ src: method + " " + p, x }); return x; };
    r = await as(0, "POST", "api/rooms", { name: "Gil", length: "short" }); const c4 = r.code; assert.equal(r.view.length, "short");
    for (let i = 1; i < 4; i++) { r = await as(i, "POST", `api/rooms/${c4}/join`, { name: ["Gil", "Hal", "Ivy", "Jo"][i] }); assert.equal(r.view.you, i); }
    r = await as(0, "GET", `api/rooms/${c4}`); assert.deepEqual(r.view.slots.map((x) => x.human), [true, true, true, true]);
    assert.equal(new Set(r.view.slots.map((x) => x.archetype)).size, 4, "each seat's neighbor unique");
    const ss = T.map((t, i) => sse(c4, t, got[i]));
    for (const x of ss) await x.next((m) => m.kind === "sync");
    r = await as(0, "POST", `api/rooms/${c4}/start`, {}); assert.equal(r.status, 200);
    const V = async (i) => (await as(i, "GET", `api/rooms/${c4}`)).view;
    const A = (i, action, id) => as(i, "POST", `api/rooms/${c4}/act`, { id: id || "q" + Math.random().toString(36).slice(2, 12), action });
    let v4 = await V(0); assert.equal(v4.state.rounds, 8); assert.equal(v4.final, null);
    // Gil talks to Hal pick by pick: each answer carries the reply; Hal (listened to) receives the conversation
    r = await A(0, { type: "talk", to: 1 }); assert.equal(r.status, 200);
    assert.ok(r.events.some((e) => e.type === "talk_start" && e.to === 1), "talk_start in the answer"); assert.equal(r.townFrom, r.events.length);
    let m4 = await ss[1].next((m) => m.kind === "update" && m.events.some((e) => e.type === "talk_start"));
    assert.equal(m4.by, 0, "the update says whose move it was"); assert.equal(m4.townFrom, m4.events.length);
    for (let k = 0; k < 3; k++) {
      const id = "pick-" + k + "-" + Date.now();
      r = await A(0, { type: "pick", option: k % 3 }, id); assert.equal(r.status, 200);
      const pk = r.events.find((e) => e.type === "talk_pick"); assert.ok(pk && pk.good === (k % 3 === 0) && pk.reply, "fit and reply in the answer");
      assert.ok(r.events.every((e) => !e.snap), "no snapshots in an act answer");
      const again = await A(0, { type: "pick", option: 2 }, id); assert.equal(again.dup, true); assert.deepEqual(again.events, r.events, "a retried pick gets the same answer");
      m4 = await ss[1].next((m) => m.kind === "update" && m.events.some((e) => e.type === "talk_pick" && e.step === k));
      const hp = m4.events.find((e) => e.type === "talk_pick"); assert.equal(hp.to, 1); assert.equal(hp.reply, pk.reply, "Hal sees the same reply");
    }
    assert.ok(m4.events.some((e) => e.type === "listen" && e.to === 1), "Hal sees the talk end");
    // play to the end: support when there is one, otherwise end; one person hands over and takes the seat back
    let handed = false;
    for (let guard = 0; guard < 400; guard++) {
      v4 = await V(0); if (v4.status === "over") break;
      if (v4.state.round >= 3 && !handed) { r = await as(3, "POST", `api/rooms/${c4}/auto`, { slot: 3, on: true }); assert.equal(r.status, 200); handed = true; continue; }
      if (handed === true && v4.state.round >= 5) { r = await as(3, "POST", `api/rooms/${c4}/auto`, { slot: 3, on: false }); assert.equal(r.status, 200); handed = "back"; continue; }
      let moved = false;
      for (let i = 0; i < 4; i++) {
        const vi = await V(i); if (vi.status !== "play" || !vi.slots[i].waiting || vi.slots[i].auto) continue;
        const L = legalActions(vi.state, i);
        const sup = L.find((l) => l.type === "support" && l.ok && l.to.some((t) => t !== i));
        const act1 = vi.state.seats[i].actionsLeft > 0 && sup ? { type: "support", kind: sup.kind, to: sup.to.find((t) => t !== i) } : { type: "end" };
        r = await A(i, act1); assert.equal(r.status, 200, JSON.stringify(r)); moved = true;
      }
      if (!moved) await new Promise((res) => setTimeout(res, 30));
    }
    assert.equal(v4.status, "over"); assert.equal(v4.final.debrief, undefined);
    await new Promise((res) => setTimeout(res, 300));
    for (const x of ss) await x.close();
    // the structural scan, over everything received while the game ran
    const leaks = [];
    const walk = (o, pth, you, over) => {
      if (o === null || o === undefined) return;
      if (typeof o === "string") return;
      if (Array.isArray(o)) { o.forEach((x, i) => walk(x, `${pth}.${i}`, you, over)); return; }
      if (typeof o === "object") for (const [k, x] of Object.entries(o)) {
        if (k === "rngState" || k === "hiddenSeed") leaks.push(`${you}: ${pth}.${k}`);
        if (k === "hidden" || k === "guesses" || k === "tells" || k === "debrief" || k === "reaction") leaks.push(`${you}: ${pth}.${k} (personality field)`);
        if (k === "deck" && Array.isArray(x) && x.some((c) => c !== null)) leaks.push(`${you}: ${pth}.deck shows cards`);
        walk(x, pth ? `${pth}.${k}` : k, you, over);
      }
    };
    // the scan itself catches a leak
    { const before = leaks.length; walk({ view: { state: { hidden: { personality: ["proud"] }, seats: [{ tells: [] }] } } }, "", 0, false);
      assert.equal(leaks.splice(before).length, 2, "scan self-check"); }
    let scanned = 0;
    for (let i = 0; i < 4; i++) for (const g of got[i]) {
      const o = g.x ?? g; const over = !!(o.view && (o.view.status === "over" || (o.view.state && o.view.state.phase === "over")));
      if (!over && o.view) assert.equal(o.view.final, null, "no final before the end");
      walk(o, "", i, over); scanned++;
    }
    assert.ok(scanned > 100, "scanned " + scanned);
    assert.deepEqual(leaks.slice(0, 5), [], "hidden information leaked");
    { const all4 = JSON.stringify(got); for (const w of ["personality", "notebook", "selfcritical", "avoidant", "bristle"]) assert.ok(!all4.includes(w), "personality word in a payload: " + w); }
    // at the end: the payload says what you earned
    for (let i = 0; i < 4; i++) {
      const vi = await V(i);
      assert.ok(Array.isArray(vi.final.myAchievements) && Array.isArray(vi.final.newAchievements));
      assert.deepEqual(vi.final.myAchievements, vi.final.achievements[i] || []);
      assert.deepEqual(vi.final.board, { version: "test", length: "short", mode: "online", humans: 4 });
      const ach = await as(i, "GET", "api/achievements"); assert.equal(ach.known, true);
      for (const id of vi.final.myAchievements) assert.ok(ach.achievements.some((a) => a.id === id), "stored on the server: " + id);
    }
    r = await req("GET", "api/achievements"); assert.equal(r.known, false); assert.deepEqual(r.achievements, []);
    // a retired achievement id in the store is not served
    { const db = new DatabaseSync(path.join(data, "leaderboard.db"));
      const row = db.prepare("SELECT owner FROM achievements LIMIT 1").get();
      if (row) {
        db.prepare("INSERT OR IGNORE INTO achievements (owner, id, first_at, length, game_id) VALUES (?, ?, ?, ?, ?)").run(row.owner, "read_all", new Date().toISOString(), "short", null);
        for (let i = 0; i < 4; i++) { const a = await as(i, "GET", "api/achievements"); assert.ok(!a.achievements.some((x) => x.id === "read_all"), "retired id filtered"); }
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM achievements WHERE id = 'read_all'").get().n, 1, "the old row is still in the database");
      }
      db.close(); }
    r = await req("GET", "api/leaderboard?humans=4&length=short", { email: EM[2] }); assert.equal(r.rows.length, 1); assert.equal(r.rows[0].mine, true);
    r = await req("GET", "api/leaderboard/summary", { email: EM[2] });
    assert.equal(r.boards.length, 12); assert.deepEqual(r.lengths, ["short", "standard", "long"]);
    const b4 = r.boards.find((b) => b.length === "short" && b.humans === 4); assert.equal(b4.rows.length, 1); assert.equal(b4.best.score, v4.final.score);
    assert.ok(r.boards.every((b) => b.rows.length <= 3));
    assert.ok(r.boards.find((b) => b.length === "standard" && b.humans === 2).total >= 1);
    ok(`v5: 4 people Short: talk picks answered + seen by the listened-to, hand-over, no hidden info in ${scanned} payloads, achievements stored, summary`);
  }

  // ---- no RNG state or hidden seed in any response (views, events, snapshots)
  assert.equal(allText.filter((t) => /"rngState"|"seed":\s*\d+,"rngState"/.test(t)).length, 0, "rngState leaked");
  ok("no RNG state in any response");

  // ---- no email ever reached a client
  const leaked = allText.filter((t) => /@example\.com|alice|liddell/i.test(t.replace(/Alice Liddell/g, "")));
  assert.equal(leaked.length, 0, "emails leaked: " + leaked[0]?.slice(0, 200));
  ok("no emails in any response");
} finally {
  await main.stop();
}

// ---- the VM deployment: API only, static site on another origin, no trusted identity header, client IP from the proxy
// a raw HTTP request (fetch would not let us set Origin / X-Forwarded-For freely)
function rawReq(port, method, p, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, path: "/" + p, method, headers: { ...headers, ...(body !== undefined ? { "content-type": "application/json" } : {}) } }, (res) => {
      if (/event-stream/.test(res.headers["content-type"] || "")) { resolve({ status: res.statusCode, headers: res.headers, text: "" }); res.destroy(); return; }
      let t = ""; res.on("data", (d) => (t += d)); res.on("end", () => { let j = null; try { j = JSON.parse(t); } catch {} resolve({ status: res.statusCode, headers: res.headers, text: t, j }); });
    });
    r.on("error", reject); if (body !== undefined) r.write(JSON.stringify(body)); r.end();
  });
}
{
  const SITE = "https://frosttown.example.test", EVIL = "https://evil.example.test";
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "frosttown-test-")); temps.push(d2);
  const vm = await spawnServer(["--no-static", "--cors-origins", `${SITE},http://127.0.0.1:9`, "--trust-proxy"], d2);
  try {
    const P = vm.port;
    // CORS preflight: allowed origin gets the headers, another origin does not
    let r = await rawReq(P, "OPTIONS", "api/rooms", { headers: { origin: SITE, "access-control-request-method": "POST", "access-control-request-headers": "content-type,x-ft-token" } });
    assert.equal(r.status, 204); assert.equal(r.headers["access-control-allow-origin"], SITE);
    assert.match(r.headers["access-control-allow-headers"], /x-ft-token/); assert.match(r.headers["access-control-allow-headers"], /content-type/);
    assert.match(r.headers["access-control-allow-methods"], /POST/); assert.match(r.headers.vary || "", /Origin/);
    assert.equal(r.headers["access-control-allow-credentials"], undefined, "no credentials");
    r = await rawReq(P, "OPTIONS", "api/rooms", { headers: { origin: EVIL, "access-control-request-method": "POST", "access-control-request-headers": "content-type,x-ft-token" } });
    assert.equal(r.status, 403); assert.equal(r.headers["access-control-allow-origin"], undefined);
    r = await rawReq(P, "OPTIONS", "api/rooms", { headers: { origin: SITE + ".evil.test", "access-control-request-method": "POST" } });
    assert.equal(r.status, 403, "exact match only");
    r = await rawReq(P, "GET", "api/health", { headers: { origin: SITE } });
    assert.equal(r.status, 200); assert.equal(r.headers["access-control-allow-origin"], SITE); assert.equal(r.j.app, "frosttown");
    r = await rawReq(P, "GET", "api/health", { headers: { origin: EVIL } }); assert.equal(r.headers["access-control-allow-origin"], undefined);
    r = await rawReq(P, "GET", "api/rooms/1234", { headers: { origin: SITE } });
    assert.equal(r.status, 401); assert.equal(r.headers["access-control-allow-origin"], SITE, "error bodies are readable cross-origin too");
    r = await rawReq(P, "GET", "data/online.json", { headers: { origin: SITE } }); assert.equal(r.j.ok, true); assert.equal(r.headers["access-control-allow-origin"], SITE);
    // API only: no static files
    r = await rawReq(P, "GET", ""); assert.equal(r.status, 404);
    r = await rawReq(P, "GET", "js/engine/state.js"); assert.equal(r.status, 404);
    ok("CORS preflight (allowed / other / look-alike origin), CORS on API + errors, API-only mode");

    // X-Demo-User is ignored without --trust-identity-header
    const ip = (n) => ({ "x-forwarded-for": `203.0.113.${n}` });
    r = await rawReq(P, "POST", "api/hello", { body: {}, headers: { "x-demo-user": EA, ...ip(1) } });
    assert.equal(r.status, 200); assert.equal(r.j.name, "", "no default name from a client-sent header");
    const T1 = r.j.token; assert.match(T1, /^[0-9a-f]{32}$/);
    r = await rawReq(P, "POST", "api/rooms", { body: { solo: true, name: "Tess" }, headers: { "x-ft-token": T1, "x-demo-user": EA, ...ip(1) } });
    assert.equal(r.status, 200); const sc = r.j.code;
    // the SSE stream answers cross-origin too
    r = await rawReq(P, "GET", `api/rooms/${sc}/stream?token=${T1}`, { headers: { origin: SITE, ...ip(1) } });
    assert.equal(r.status, 200); assert.equal(r.headers["access-control-allow-origin"], SITE);
    for (let guard = 0; guard < 200; guard++) {
      const v = (await rawReq(P, "GET", `api/rooms/${sc}`, { headers: { "x-ft-token": T1, ...ip(1) } })).j.view;
      if (v.status === "over") break;
      const legal = legalActions(v.state, 0);
      r = await rawReq(P, "POST", `api/rooms/${sc}/act`, { body: { id: "v" + guard + "-" + Date.now(), action: legal.find((l) => l.type === "meditate" && l.ok) ? { type: "meditate" } : { type: "end" } }, headers: { "x-ft-token": T1, ...ip(1) } });
      assert.equal(r.status, 200);
    }
    // "mine" follows the token, not the header
    r = await rawReq(P, "GET", "api/leaderboard?mode=solo&humans=1", { headers: { "x-ft-token": T1 } });
    assert.equal(r.j.rows.length, 1); assert.equal(r.j.rows[0].mine, true); assert.equal(r.j.best.score, r.j.rows[0].score); assert.deepEqual(r.j.rows[0].names, ["Tess"]);
    r = await rawReq(P, "GET", "api/leaderboard?mode=solo&humans=1", { headers: { "x-demo-user": EA } });
    assert.equal(r.j.rows[0].mine, false, "a claimed email does not make a row yours"); assert.equal(r.j.best, null);
    r = await rawReq(P, "GET", "api/leaderboard?mode=solo&humans=1"); assert.equal(r.j.rows[0].mine, false, "no shared 'local' owner");
    assert.ok(!/@example\.com/.test(JSON.stringify(r.j)));
    ok("X-Demo-User ignored without --trust-identity-header; owner from the token");

    // per-IP limits (X-Forwarded-For last hop, trusted with --trust-proxy)
    let lim = 0; const toks = [];
    for (let i = 0; i < 34; i++) { r = await rawReq(P, "POST", "api/hello", { body: {}, headers: ip(2) }); if (r.status === 429) lim++; else toks.push(r.j.token); }
    assert.ok(lim >= 3 && toks.length <= LIMITS.helloPerMin, `new tokens capped per IP: ${toks.length} ok, ${lim} limited`);
    r = await rawReq(P, "POST", "api/hello", { body: { token: toks[0] }, headers: ip(2) }); assert.equal(r.status, 200, "an existing token is not a new player"); assert.equal(r.j.token, toks[0]);
    r = await rawReq(P, "POST", "api/hello", { body: {}, headers: ip(3) }); assert.equal(r.status, 200, "another IP is not limited");
    r = await rawReq(P, "POST", "api/hello", { body: {}, headers: { "x-forwarded-for": "203.0.113.2, 203.0.113.4" } }); assert.equal(r.status, 200, "the last hop (the proxy's view) counts, not the client-written first entry");
    r = await rawReq(P, "POST", "api/hello", { body: {}, headers: { "x-forwarded-for": "203.0.113.4, 203.0.113.2" } }); assert.equal(r.status, 429);
    // room creation: per IP, whatever token or claimed email
    lim = 0;
    for (let i = 0; i < 12; i++) {
      r = await rawReq(P, "POST", "api/rooms", { body: { name: "R" }, headers: { "x-ft-token": toks[i % 3], "x-demo-user": `u${i}@example.com`, ...ip(2) } });
      if (r.status === 429) lim++; else assert.equal(r.status, 200);
    }
    assert.equal(lim, 12 - LIMITS.createPerMin, "create limited per IP across tokens: " + lim);
    r = await rawReq(P, "POST", "api/rooms", { body: { name: "R" }, headers: { "x-ft-token": toks[0], ...ip(5) } }); assert.equal(r.status, 200, "same token from another IP");
    // IPv6: one /64 is one client
    lim = 0;
    for (let i = 0; i < 34; i++) { r = await rawReq(P, "POST", "api/hello", { body: {}, headers: { "x-forwarded-for": `2001:db8:1:2::${(i + 1).toString(16)}` } }); if (r.status === 429) lim++; }
    assert.ok(lim >= 3, "IPv6 keyed by /64");
    ok("per-IP limits: hello (new tokens only), create across tokens and claimed emails, last XFF hop, IPv6 /64");

    // a token survives a restart (same owner, so "your best" stays yours); a made-up token does not
    await vm.stop();
    const vm2 = await spawnServer(["--no-static", "--cors-origins", SITE, "--trust-proxy"], d2);
    try {
      r = await rawReq(vm2.port, "POST", "api/hello", { body: { token: T1 }, headers: ip(1) }); assert.equal(r.j.token, T1, "token re-admitted after a restart");
      r = await rawReq(vm2.port, "GET", "api/leaderboard?mode=solo&humans=1", { headers: { "x-ft-token": T1 } }); assert.equal(r.j.rows[0].mine, true);
      r = await rawReq(vm2.port, "POST", "api/hello", { body: { token: "f".repeat(32) }, headers: ip(1) }); assert.notEqual(r.j.token, "f".repeat(32));
      r = await rawReq(vm2.port, "POST", "api/rooms", { body: {}, headers: { "x-ft-token": T1.slice(0, 16) + "0".repeat(16), ...ip(1) } }); assert.equal(r.status, 401, "forged token");
    } finally { await vm2.stop(); }
    ok("signed tokens survive a restart; forged tokens refused");
  } finally { if (vm.proc.exitCode === null) await vm.stop(); }

  // without --trust-proxy, X-Forwarded-For is ignored (everyone here is 127.0.0.1)
  const d3 = fs.mkdtempSync(path.join(os.tmpdir(), "frosttown-test-")); temps.push(d3);
  const plain = await spawnServer(["--no-static"], d3);
  try {
    let lim = 0;
    for (let i = 0; i < 34; i++) { const r = await rawReq(plain.port, "POST", "api/hello", { body: {}, headers: { "x-forwarded-for": `198.51.100.${i + 1}` } }); if (r.status === 429) lim++; }
    assert.ok(lim >= 3, "spoofed X-Forwarded-For does not dodge the limit without --trust-proxy");
    const r = await rawReq(plain.port, "OPTIONS", "api/rooms", { headers: { origin: SITE, "access-control-request-method": "POST" } });
    assert.equal(r.headers["access-control-allow-origin"], undefined, "no CORS without --cors-origins");
  } finally { await plain.stop(); }
  ok("X-Forwarded-For ignored without --trust-proxy; no CORS without --cors-origins");
}

// ---- room expiry (in-process, no network)
{
  const { Rooms } = await import("../server/rooms.mjs");
  const { Board } = await import("../server/db.mjs");
  const eng = await import("../web/js/engine/state.js"); const ai = await import("../web/js/engine/ai.js"); const score = await import("../web/js/engine/score.js");
  const board = new Board(fs.mkdtempSync(path.join(os.tmpdir(), "frosttown-test-")));
  const rooms = new Rooms({ eng, ai, score, board, version: "t" });
  const p = rooms.players.get(rooms.hello(null, "x@y.z").token);
  const room = rooms.create(p, { name: "X" });
  rooms.sweep(); assert.ok(rooms.rooms.has(room.code));
  room.lastActive -= 3 * 3600e3; rooms.sweep(); assert.ok(!rooms.rooms.has(room.code), "idle room expired"); assert.equal(p.room, null);
  // codes stay unique among live rooms
  const q = rooms.players.get(rooms.hello(null, "q@y.z").token); const codes = new Set();
  for (let i = 0; i < 8; i++) { const r2 = rooms.create(rooms.players.get(rooms.hello(null, `u${i}@y.z`).token), {}); assert.ok(!codes.has(r2.code)); codes.add(r2.code); }
  void q; board.close();
  ok("room expiry, unique codes");
}
// ---- achievements on the server (in-process; both seats play the townsfolk's plan so the town usually makes it)
{
  const { Rooms } = await import("../server/rooms.mjs");
  const { Board } = await import("../server/db.mjs");
  const eng = await import("../web/js/engine/state.js"); const ai = await import("../web/js/engine/ai.js"); const score = await import("../web/js/engine/score.js");
  const ach = await import("../web/js/engine/achievements.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "frosttown-test-")); temps.push(dir);
  const board = new Board(dir);
  const rooms = new Rooms({ eng, ai, score, board, version: "t5", ach });
  const P = (e) => rooms.players.get(rooms.hello(null, e, "rk-" + e).token);
  let n = 0;
  const play = (pa, pb, { handB = false } = {}) => {
    const room = rooms.create(pa, { name: "A", length: "short" }); rooms.join(pb, room.code, "B"); rooms.start(room, pa);
    if (handB) rooms.auto(pb, room, { slot: 1, on: true });
    for (let k = 0; k < 600 && room.status === "play"; k++) {
      for (const [p, i] of [[pa, 0], [pb, 1]]) {
        if (room.status !== "play" || room.slots[i].auto || !eng.awaitingSeats(room.state).includes(i)) continue;
        let a = ai.aiDecide(room.state, i); if (!a) a = { type: "end" };
        try { rooms.act(p, room, { id: "act" + String(n++).padStart(6, "0") + "-" + i, action: a }); } catch (e) { rooms.act(p, room, { id: "act" + String(n++).padStart(6, "0") + "-" + i, action: { type: "end" } }); }
      }
    }
    return room;
  };
  const pa = P("ach-a@x.y"), pb = P("ach-b@x.y");
  let room, va, vb;
  for (let t = 0; t < 10; t++) { room = play(pa, pb, { handB: true }); va = rooms.view(room, pa); if (va.final.myAchievements.length) break; }
  assert.equal(room.status, "over");
  vb = rooms.view(room, pb);
  assert.ok(va.final.myAchievements.length > 0, "some achievement in ten tries");
  for (const id of va.final.myAchievements) assert.ok(ach.isAchievement(id) && !ach.RETIRED_ACHIEVEMENTS.includes(id), id);
  assert.deepEqual(va.final.newAchievements, va.final.myAchievements, "all new the first time");
  assert.deepEqual(board.achievementsOf(pa.owner).map((x) => x.id).sort(), [...va.final.myAchievements].sort());
  assert.ok(board.achievementsOf(pa.owner).every((x) => x.length === "short" && x.gameId === va.final.gameId));
  assert.deepEqual(vb.final.newAchievements, [], "a seat the town played at the end earns nothing");
  assert.equal(vb.final.achievementsSaved, false); assert.equal(va.final.achievementsSaved, true);
  assert.equal(board.achievementsOf(pb.owner).length, 0);
  const first = new Set(va.final.myAchievements);
  room = play(pa, pb);
  va = rooms.view(room, pa); vb = rooms.view(room, pb);
  assert.ok(va.final.newAchievements.every((id) => va.final.myAchievements.includes(id) && !first.has(id)), "earned before: not new again");
  assert.deepEqual(vb.final.newAchievements, vb.final.myAchievements, "B played this one to the end");
  assert.equal(board.award("local", ["no_freeze"]).length, 0, "no shared 'local' bucket");
  board.close();
  ok("v5: achievements stored per owner, new only the first time, none for a seat the town finished, none for 'local'");
}
console.log(`\n${passed} server checks passed`);
for (const d of temps) fs.rmSync(d, { recursive: true, force: true });
