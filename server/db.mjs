// High Score store: SQLite via node:sqlite (built in, no dependencies).
// One row per finished game (`games`) and one row per human seat in it (`game_players`, keyed by a salted owner hash).
// Games carry a `length` (short | standard | long; a board is version + length + humans) and `achievements` keeps each
// owner's earned achievements (first time only). Older databases are migrated on open (see migrate()).
// I'm not entirely sure this code works in your environment: I removed the environment-specific dependencies, but I couldn't
// fully check that every dependency resolves.
import { DatabaseSync } from "node:sqlite";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export class Board {
  constructor(dataDir) {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const saltFile = path.join(dataDir, "owner.salt");
    if (!fs.existsSync(saltFile)) fs.writeFileSync(saltFile, randomBytes(32).toString("hex"), { mode: 0o600 });
    this.salt = fs.readFileSync(saltFile, "utf8").trim();
    // player tokens are self-verifying (random half + HMAC half), so a token survives a server restart and keeps its owner key
    const keyFile = path.join(dataDir, "token.key");
    if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, randomBytes(32).toString("hex"), { mode: 0o600 });
    this.tokenKey = fs.readFileSync(keyFile, "utf8").trim();
    this.db = new DatabaseSync(path.join(dataDir, "leaderboard.db"));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS games (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ended_at TEXT NOT NULL,
        version TEXT NOT NULL,
        mode TEXT NOT NULL,            -- solo | online
        humans INTEGER NOT NULL,
        archetypes TEXT NOT NULL,      -- JSON: archetype per seat
        human_seats TEXT NOT NULL,     -- JSON: seat indexes played by people
        seed INTEGER NOT NULL,
        score INTEGER NOT NULL,
        breakdown TEXT NOT NULL,       -- JSON from scoreBreakdown(state)
        win INTEGER NOT NULL,
        round INTEGER NOT NULL,
        names TEXT NOT NULL,           -- JSON: display names of the human seats
        assisted INTEGER NOT NULL DEFAULT 0,  -- human seats the town played for a while (handed to the AI)
        room TEXT,
        length TEXT NOT NULL DEFAULT 'long'   -- v5 game length; v3/v4 winters were all 'long'
      );
      CREATE TABLE IF NOT EXISTS game_players (
        game_id INTEGER NOT NULL REFERENCES games(id),
        seat INTEGER NOT NULL,
        owner TEXT NOT NULL,           -- HMAC(salt, email) or "local"; never the email itself
        name TEXT NOT NULL,
        archetype TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS players_owner ON game_players (owner);
      CREATE TABLE IF NOT EXISTS achievements (
        owner TEXT NOT NULL,           -- same owner key as game_players
        id TEXT NOT NULL,              -- engine/achievements.js id
        first_at TEXT NOT NULL,
        length TEXT,                   -- the game length it was first earned in
        game_id INTEGER,               -- the game it was first earned in
        PRIMARY KEY (owner, id)
      );
    `);
    this.migrate();
    this.db.exec("CREATE INDEX IF NOT EXISTS games_board_len ON games (version, length, mode, humans, score DESC);");
  }
  // A database without the `length` column gets one (existing rows = 'long'). Rows that keep the length in the version
  // ("<version>.<length>") are split back into version + length.
  migrate() {
    const cols = this.db.prepare("PRAGMA table_info(games)").all().map((c) => c.name);
    const rows = this.db.prepare("SELECT id, version FROM games WHERE version LIKE '%.short' OR version LIKE '%.standard' OR version LIKE '%.long'").all();
    if (cols.includes("length") && !rows.length) return;
    this.db.exec("BEGIN");
    try {
      if (!cols.includes("length")) this.db.exec("ALTER TABLE games ADD COLUMN length TEXT NOT NULL DEFAULT 'long'");
      const up = this.db.prepare("UPDATE games SET version = ?, length = ? WHERE id = ?");
      for (const r of rows) {
        const m = /^(.+)\.(short|standard|long)$/.exec(r.version);
        if (m) up.run(m[1], m[2], r.id);
      }
      this.db.exec("DROP INDEX IF EXISTS games_board");
      this.db.exec("COMMIT");
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
  // owner key of a signed-in person (router-verified email); never the email itself
  ownerKey(email) {
    if (!email) return "local";
    return createHmac("sha256", this.salt).update(String(email).trim().toLowerCase()).digest("hex").slice(0, 32);
  }
  // owner key of an anonymous player: derived from the server-issued token (a different input space from emails)
  tokenOwner(token) {
    return this.validToken(token) ? createHmac("sha256", this.salt).update("token:" + token).digest("hex").slice(0, 32) : null;
  }
  tokenMac(id) { return createHmac("sha256", this.tokenKey).update(id).digest("hex").slice(0, 16); }
  makeToken() { const id = randomBytes(8).toString("hex"); return id + this.tokenMac(id); }
  validToken(t) {
    if (typeof t !== "string" || !/^[0-9a-f]{32}$/.test(t)) return false;
    return timingSafeEqual(Buffer.from(t.slice(16)), Buffer.from(this.tokenMac(t.slice(0, 16))));
  }
  record(g) {
    const ins = this.db.prepare(`INSERT INTO games (ended_at, version, mode, humans, archetypes, human_seats, seed, score, breakdown, win, round, names, assisted, room, length)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const length = g.length || "long";
    const r = ins.run(new Date().toISOString(), g.version, g.mode, g.humans, JSON.stringify(g.archetypes), JSON.stringify(g.humanSeats), g.seed, g.score,
      JSON.stringify(g.breakdown), g.win ? 1 : 0, g.round, JSON.stringify(g.names), g.assisted, g.room, length);
    const id = Number(r.lastInsertRowid);
    const pp = this.db.prepare("INSERT INTO game_players (game_id, seat, owner, name, archetype) VALUES (?, ?, ?, ?, ?)");
    for (const p of g.players) pp.run(id, p.seat, p.owner, p.name, p.archetype);
    return { id, rank: this.rankOf(g.version, length, g.mode, g.humans, g.score, id) };
  }
  // 1 + games on the same board with a higher score (ties: the earlier game ranks first)
  rankOf(version, length, mode, humans, score, id) {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM games WHERE version = ? AND length = ? AND mode = ? AND humans = ? AND (score > ? OR (score = ? AND id < ?))")
      .get(version, length, mode, humans, score, score, id);
    return Number(r.n) + 1;
  }
  // one board: (version, length, mode, humans). mode follows humans (1 = solo, 2-4 = online).
  top({ version, length = "long", mode, humans, owner, limit = 20 }) {
    const W = "g.version = ? AND g.length = ? AND g.mode = ? AND g.humans = ?"; const k = [version, length, mode, humans];
    const rows = this.db.prepare(`SELECT g.id, g.ended_at, g.mode, g.humans, g.archetypes, g.score, g.win, g.round, g.names, g.assisted, g.breakdown, g.length FROM games g
      WHERE ${W} ORDER BY g.score DESC, g.id ASC LIMIT ?`).all(...k, limit);
    const mine = owner ? new Set(this.db.prepare(`SELECT DISTINCT g.id AS id FROM games g JOIN game_players p ON p.game_id = g.id
      WHERE ${W} AND p.owner = ?`).all(...k, owner).map((r) => Number(r.id))) : new Set();
    const out = rows.map((r, i) => this.pub(r, i + 1, mine.has(Number(r.id))));
    let best = null;
    if (owner) {
      const b = this.db.prepare(`SELECT g.id, g.ended_at, g.mode, g.humans, g.archetypes, g.score, g.win, g.round, g.names, g.assisted, g.breakdown, g.length FROM games g
        JOIN game_players p ON p.game_id = g.id WHERE ${W} AND p.owner = ?
        ORDER BY g.score DESC, g.id ASC LIMIT 1`).get(...k, owner);
      if (b) best = this.pub(b, this.rankOf(version, length, mode, humans, b.score, b.id), true);
    }
    const total = Number(this.db.prepare(`SELECT COUNT(*) AS n FROM games g WHERE ${W}`).get(...k).n);
    return { rows: out, best, total };
  }
  // every board of a version at a glance (title screen): the top `n` of each (length, humans) board, its size and your best
  summary({ version, lengths, owner, n = 3 }) {
    const boards = [];
    for (const length of lengths) for (const humans of [1, 2, 3, 4]) {
      const mode = humans === 1 ? "solo" : "online";
      const t = this.top({ version, length, mode, humans, owner, limit: n });
      boards.push({ length, humans, mode, total: t.total, rows: t.rows, best: t.best });
    }
    return boards;
  }
  // ---------- achievements ----------
  // Store what an owner earned in a game; returns the ids earned for the first time. "local" (no identity) stores nothing.
  award(owner, ids, { length = null, gameId = null } = {}) {
    if (!owner || owner === "local" || !Array.isArray(ids) || !ids.length) return [];
    const ins = this.db.prepare("INSERT OR IGNORE INTO achievements (owner, id, first_at, length, game_id) VALUES (?, ?, ?, ?, ?)");
    const now = new Date().toISOString(); const fresh = [];
    for (const id of ids) if (typeof id === "string" && Number(ins.run(owner, id, now, length, gameId).changes) > 0) fresh.push(id);
    return fresh;
  }
  achievementsOf(owner) {
    if (!owner || owner === "local") return [];
    return this.db.prepare("SELECT id, first_at, length, game_id FROM achievements WHERE owner = ? ORDER BY first_at ASC, id ASC").all(owner)
      .map((r) => ({ id: r.id, at: r.first_at, length: r.length, gameId: r.game_id === null ? null : Number(r.game_id) }));
  }
  pub(r, rank, mine) {
    return { id: Number(r.id), rank, date: r.ended_at, score: Number(r.score), win: !!r.win, round: Number(r.round), names: JSON.parse(r.names),
      archetypes: JSON.parse(r.archetypes), assisted: Number(r.assisted), breakdown: JSON.parse(r.breakdown), length: r.length || "long", mine };
  }
  close() { try { this.db.close(); } catch {} }
}
