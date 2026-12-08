// Online play: rooms with a 4-digit code, the lobby, the online game view, and High Scores.
// The server runs the same engine and is the referee: this screen sends what you chose and plays back what the server says
// happened (your moves, the townsfolk, the round ends). The turn screens are the local ones.
// Presentation: other people's moves are summed up in one line (not replayed), except what lands on you (shown to you first);
// when someone listens to you, you see the conversation (read-only); a dialog can send a move and get its result right away
// with `game.online.step(action)` (Listen pick by pick).
import { $, el, icon, charSrc } from "./dom.js";
import { audio } from "./audio.js";
import { Stage } from "./stage.js";
import { Hud } from "./hud.js";
import { ActionBar } from "./actions.js";
import { Player } from "./player.js";
import { renderAlbum } from "./album.js";
import { openModal, confirmModal } from "./modal.js";
import { net, mergeAchievements, localAchievements, GAME_LENGTHS } from "../net/api.js";
import { narrate } from "./text.js";
import { awaitingSeats } from "../engine/state.js";
import { ARCHETYPES, ARCHETYPE_ORDER, LENGTHS } from "../engine/rules.js";
import { LISTEN_SETS, fillName } from "../engine/listen.js";
import { achievementById } from "../engine/achievements.js";

const LINK = "https://frosttown.doni.page/";
let ctx = null;       // { game, show, title, screens, startLocal }
let session = null;   // the room this screen follows
const NAME_KEY = "frosttown:mp:name";
const savedName = () => { try { return localStorage.getItem(NAME_KEY) || ""; } catch { return ""; } };
const saveName = (n) => { try { localStorage.setItem(NAME_KEY, n); } catch {} };
const myName = () => savedName() || net.name || "";
const LEN_KEY = "frosttown:mp:length";
const savedLength = () => { try { const v = localStorage.getItem(LEN_KEY); return GAME_LENGTHS.includes(v) ? v : "short"; } catch { return "short"; } };
const saveLength = (v) => { try { localStorage.setItem(LEN_KEY, v); } catch {} };
const lenTitle = (l) => LENGTHS[l]?.title || l;
const lenSub = (l) => { const L = LENGTHS[l]; if (!L) return ""; const c = L.challengeRounds.length; return `${L.rounds} rounds, ${c} challenge${c > 1 ? "s" : ""}${L.backstories ? ", backstories" : ""}`; };
const TALK_EVENTS = new Set(["talk_start", "talk_pick", "talk_cancel", "listen"]);

export const online = {
  init(c) { ctx = c; },
  get available() { return net.available; },
  get active() { return !!(session && session.inGame); },
  get session() { return session; },   // for tests
  // title: online buttons when our server answers, otherwise a line pointing at it
  async refreshTitle() {
    const ok = await net.probe();
    // no server, or a server of another major version: no online play and no pointer to it
    $("#btn-online").hidden = !ok; $("#btn-scores").hidden = !ok; $("#title-online-link").hidden = ok;   // a plain line when online play is off (no server, or another version)
    $("#btn-online-resume").hidden = true;
    titleBoards(ok);
    if (!ok) {
      return;
    }
    try {
      const h = await net.hello();
      if (h.room && h.room.status !== "over" && !session) {
        const b = $("#btn-online-resume"); b.hidden = false;
        b.textContent = h.room.mode === "solo" ? "Back to your winter" : `Back to room ${h.room.code}`;
        b.onclick = () => { audio.play("click"); follow(h.room.code); };
      }
    } catch (e) { console.warn("FrostTown online:", e.message); }
  },
  openMenu: () => openMenu(),
  openBoard: (back) => openBoard(back),
  // a solo winter run by the server (so its score counts). Resolves false if the server could not start it.
  // length: "short" | "standard" | "long" (or { length }); the setup screen passes its pick.
  async startSolo(seats, length = null) {
    try {
      if (!net.token) await net.hello();
      const me = seats.find((s) => s.human);
      const len = typeof length === "string" ? length : length && length.length;
      const r = await net.createSolo(me.name || myName(), seats.map((s) => s.archetype), GAME_LENGTHS.includes(len) ? len : undefined);
      follow(r.code);
      return true;
    } catch (e) { console.warn("FrostTown online:", e.message); return false; }
  },
  // leaving the online screens (title, local game): stop following the room; the seat stays yours
  detach() { if (session) { session.stop(); session = null; } const ob = $("#online-bar"); if (ob) ob.hidden = true; closeTalkWatch(); },
  menu() { return session && session.menu(); },
  // achievements for the gallery: this browser's (localStorage frosttown:ach) plus, when the server answers, the ones earned
  // online with this token / sign-in. [{ id, at, length, where: "local" | "online" | "both" }]
  async achievements() {
    let remote = [];
    if (net.available) { try { if (!net.token) await net.hello(); remote = (await net.achievements()).achievements; } catch (e) { console.warn("FrostTown online:", e.message); } }
    return mergeAchievements(localAchievements(), remote);
  },
  // every High Score board at a glance (top 3 each) into `root` (the title shows it when the server answers)
  renderBoardSummary: (root, opts) => renderSummary(root, opts),
};

// ---------- menu: create or join ----------
function openMenu(err = "") {
  online.detach();
  const root = ctx.screens.online; root.innerHTML = "";
  const name = el("input", { type: "text", id: "on-name", maxlength: 16, placeholder: "Your name", value: myName(), autocomplete: "nickname" });
  const code = el("input", { type: "text", id: "on-code", inputmode: "numeric", maxlength: 4, placeholder: "0000", autocomplete: "off", "aria-label": "Room code" });
  const msg = el("p", { class: "on-err", role: "alert" }, err);
  const busy = (b) => root.querySelectorAll("button").forEach((x) => (x.disabled = b));
  const go = async (fn) => {
    msg.textContent = ""; busy(true);
    try { const nm = name.value.trim(); if (nm) saveName(nm); if (!net.token) await net.hello(); const r = await fn(nm); follow(r.code); }
    catch (e) { msg.textContent = e.message; audio.play("error", .4); }
    finally { busy(false); }
  };
  const join = () => { const c = code.value.trim(); if (!/^\d{4}$/.test(c)) { msg.textContent = "Type the 4-digit room code."; return; } go((nm) => net.join(c, nm)); };
  code.addEventListener("input", () => { code.value = code.value.replace(/\D/g, "").slice(0, 4); });
  code.addEventListener("keydown", (e) => { if (e.key === "Enter") join(); });
  root.append(el("div", { class: "panel online" },
    el("h2", {}, "Play online"),
    el("p", { class: "sub" }, "Up to four people, each on their own screen. Everyone takes their turn at the same time, then the town plays the empty seats. Finished winters go on the High Scores."),
    el("div", { class: "row" }, el("label", { for: "on-name" }, "Your name"), name),
    el("div", { class: "on-choices" },
      el("div", { class: "on-choice" }, el("h3", {}, "Start a room"), el("p", {}, "You get a 4-digit code to share with your friends."),
        el("button", { class: "btn primary", id: "on-create", onclick: () => { audio.play("click"); go((nm) => net.createRoom(nm, savedLength())); } }, "Create a room")),
      el("div", { class: "on-choice" }, el("h3", {}, "Join a room"), el("p", {}, "Type the code your friend shared."),
        el("div", { class: "row" }, code, el("button", { class: "btn", id: "on-join", onclick: () => { audio.play("click"); join(); } }, "Join")))),
    msg,
    el("div", { class: "row end" }, el("button", { class: "btn ghost", onclick: () => { audio.play("click"); ctx.title(); } }, "Back"),
      el("button", { class: "btn ghost", onclick: () => { audio.play("click"); openBoard(() => openMenu()); } }, "High Scores"))));
  ctx.show("online");
}

function follow(code) {
  online.detach();
  session = new Session(code);
  session.open();
}

// ---------- one room ----------
class Session {
  constructor(code) {
    this.code = code; this.view = null; this.queue = []; this.rev = 0; this.expectRev = 0; this.waiters = [];
    this.inGame = false; this.stopped = false; this.asking = false; this.conn = "connecting"; this.runId = 0; this.st = null;
    this.applying = false; this.stepped = new Set(); this.feedText = ""; this.feedT = null;
  }
  open() {
    this.stream = net.stream(this.code, (k, d) => this.onMsg(k, d), (s) => { this.conn = s === "refused" ? "error" : s; this.bar(); if (s === "refused") this.check(); });
    ctx.screens.online.innerHTML = ""; ctx.screens.online.append(el("div", { class: "panel online" }, el("p", { class: "sub" }, `Joining room ${this.code}…`)));
    if (!this.inGame) ctx.show("online");
  }
  stop() { this.stopped = true; this.stream && this.stream.close(); this.wake(); }
  wake() { const w = this.waiters; this.waiters = []; for (const f of w) f(); if (this.asking && this.queue.length) this.cancelAsk(); }
  // A move sent from inside a dialog, answered right away: resolves with the events of that move as this seat sees them
  // (a talk pick's `talk_pick` reply). The stream later brings the same update; its talk_start / talk_pick are
  // then not played again. Throws NetError when the server refuses. After the talk's last pick, close the dialog with null.
  async step(action) {
    if (!this.inGame || this.stopped) throw new Error("Not in an online game.");
    const r = await net.act(this.code, action);
    this.expectRev = Math.max(this.expectRev, r.rev);
    this.stepped.add(r.rev);
    return r.events || [];
  }
  sleep(ms = 0) { return new Promise((r) => { let t = null; const f = () => { clearTimeout(t); r(); }; this.waiters.push(f); if (ms) t = setTimeout(f, ms); }); }
  cancelAsk() { const g = ctx.game; if (!this.asking) return; if (g.bar.busy) { setTimeout(() => this.cancelAsk(), 300); return; } g.bar.cancel(); }

  onMsg(kind, d) {
    if (this.stopped) return;
    if (kind === "closed") { this.closed(d.why); return; }
    if (kind === "presence") { if (this.view) { this.view.slots.forEach((s, i) => { s.connected = d.view.slots[i].connected; }); this.view.canManage = d.view.canManage; } if (!this.inGame && d.view.status === "lobby") { this.view = d.view; this.lobby(); } this.bar(); return; }
    if (!this.inGame) {
      this.view = d.view; this.rev = d.rev;
      if (d.view.status === "lobby") this.lobby();
      else this.startGame();
      return;
    }
    // other people's moves that the town does not follow up on: shown on the side, without closing
    // the action bar or replaying anything
    if (kind === "update" && !this.queue.length && !this.applying && d.rev === this.rev + 1 && this.quiet(d)) { this.applyQuiet(d); return; }
    this.queue.push({ kind, d }); this.wake();
  }
  quiet(d) {
    const you = this.view?.you; const ev = d.events || [];
    if (!Number.isInteger(d.by) || (d.townFrom ?? ev.length) < ev.length) return false;
    if (d.view.status !== "play") return false;
    return d.by !== you;
  }
  applyQuiet(d) {
    const g = ctx.game;
    this.view = d.view; this.rev = d.rev;
    replace(this.st, mask(d.view.state, d.view.you));
    if (d.by !== this.view.you) this.summarize(d.events || [], d.by);
    g.stage.update(this.st); g.hud.update(this.st, this.view.you); this.bar();
    this.wake();   // the loop re-reads who we are waiting for
  }
  // a remote person's move: one line for everyone, the full message only for the seat it lands on, the talk window for the
  // seat being listened to
  summarize(events, by) {
    const g = ctx.game; const you = this.view.you; const st = this.st; const lines = [];
    for (const e of events) {
      if (TALK_EVENTS.has(e.type) && e.to === you && e.from !== you) talkWatch(e, st, you);
      if (e.type === "talk_start" || e.type === "talk_pick" || e.type === "acted" || e.type === "turn_start") continue;
      const m = say(e, st, you); if (!m) continue;
      if (landsOn(e, you)) {
        g.stage.message(m.text, { sub: m.sub, tone: m.tone });
        g.player.log(m.sub ? `${m.text} ${m.sub}` : m.text, m.tone);
        const at = e.to ?? you; try { if (m.tone === "good") g.stage.cheer(at, 2400); } catch {}
        audio.play("chip", .3);
      } else { lines.push(m.text); g.player.log(m.text, "on-remote"); }
    }
    if (lines.length) this.feed(lines.join(" "));
    else if (Number.isInteger(by) && by !== you && events.some((e) => e.type === "talk_start")) this.feed(`${st.seats[by].name} sat down to talk.`);
  }
  feed(text) {
    this.feedText = text; clearTimeout(this.feedT);
    this.feedT = setTimeout(() => { this.feedText = ""; this.bar(); }, 6000);
    this.bar();
  }
  async closed(why) {
    if (this.isClosed) return; this.isClosed = true;
    this.stop(); if (session === this) session = null;
    const ob = $("#online-bar"); if (ob) ob.hidden = true;
    if (this.view?.status === "over" && this.inGame) return;   // the album stays up
    await confirmModal({ title: "The room closed", body: why || "This room is gone.", ok: "OK" });
    ctx.title();
  }

  // ---------- lobby ----------
  lobby() {
    const v = this.view; const root = ctx.screens.online; root.innerHTML = "";
    const seats = v.slots.map((s, i) => {
      const A = ARCHETYPES[s.archetype];
      const mine = i === v.you; const canPick = mine || (!s.human && v.canManage);
      const status = mine ? "You" : s.human ? (s.connected ? "Here" : "Away") : "Played by the town";
      const who = s.human ? el("span", { class: "on-who person" }, "Person") : el("span", { class: "on-who town" }, "Town (AI)");
      const heldBy = (a) => v.slots.find((o, j) => j !== i && o.human && o.archetype === a);
      const picks = canPick ? el("div", { class: "on-arch" }, ...ARCHETYPE_ORDER.map((a) => el("button", {
        class: a === s.archetype ? "on" : "", disabled: !!heldBy(a),
        title: heldBy(a) ? `${ARCHETYPES[a].name} (taken by ${heldBy(a).name || "someone"})` : ARCHETYPES[a].name, "aria-label": ARCHETYPES[a].name,
        onclick: () => this.call(() => net.seat(this.code, i, a)) }, el("img", { src: charSrc(ARCHETYPES[a].animal), alt: "" })))) : null;
      return el("div", { class: `on-seat ${mine ? "mine" : ""} ${s.human ? "" : "town"}` },
        el("img", { src: charSrc(A.animal), alt: "" }),
        el("b", {}, s.human ? s.name || "Someone" : "Town"), who, el("small", {}, `${A.name}${s.host ? " · host" : ""}`), el("span", { class: "on-status" }, status),
        picks, !s.human ? el("button", { class: "btn small", onclick: () => this.call(() => net.seat(this.code, i)) }, "Sit here") : null);
    });
    const humans = v.slots.filter((s) => s.human).length;
    const nameIn = el("input", { type: "text", maxlength: 16, value: v.youName || "", placeholder: "Your name", "aria-label": "Your name" });
    nameIn.addEventListener("change", () => { const n = nameIn.value.trim(); if (n) { saveName(n); this.call(() => net.rename(this.code, n)); } });
    const msg = el("p", { class: "on-err", role: "alert" });
    this.lobbyMsg = msg;
    // game length: the host picks (Short / Standard / Long); everyone sees it
    const len = v.length || "short"; const canLen = v.isHost || v.canManage;
    const lenRow = el("div", { class: "row on-len" }, el("label", {}, "Length"),
      el("div", { class: "seg", id: "on-length" }, ...GAME_LENGTHS.map((l) => el("button", {
        class: l === len ? "on" : "", "data-len": l, disabled: !canLen && l !== len, "aria-pressed": String(l === len), title: lenSub(l),
        onclick: canLen ? () => { audio.play("click"); saveLength(l); this.call(() => net.setLength(this.code, l)); } : null }, lenTitle(l)))),
      el("span", { class: "muted" }, lenSub(len) + (canLen ? "" : " · the host picks")));
    root.append(el("div", { class: "panel online" },
      el("h2", {}, "Room ", el("span", { class: "on-code", id: "on-room-code" }, v.code)),
      el("p", { class: "sub" }, "Share this code. Each person who joins takes a seat; the town plays the empty seats. Pick your neighbor below."),
      el("div", { class: "row" }, el("label", {}, "Your name"), nameIn),
      lenRow,
      el("div", { class: "on-seats" }, ...seats),
      msg,
      el("div", { class: "row end" },
        el("button", { class: "btn ghost", onclick: async () => { audio.play("click"); try { await net.leave(this.code); } catch {} online.detach(); openMenu(); } }, "Leave"),
        v.isHost || v.canManage
          ? el("button", { class: "btn primary", id: "on-start", onclick: () => { audio.play("confirm"); this.call(() => net.start(this.code)); } }, humans === 1 ? "Start the winter (just me)" : `Start the winter (${humans} players)`)
          : el("span", { class: "muted" }, "Waiting for the host to start…"))));
    ctx.show("online");
  }
  async call(fn) {
    try { await fn(); } catch (e) { audio.play("error", .4); if (this.lobbyMsg) this.lobbyMsg.textContent = e.message; else toast(e.message); }
  }

  // ---------- the game ----------
  startGame() {
    const g = ctx.game; const v = this.view;
    this.inGame = true; this.runId = ++g.runId;
    this.st = mask(v.state, v.you);
    g.state = this.st; g.tutorial = null; g.startedAt = Date.now(); g.online = this;
    $("#modal-root").innerHTML = "";
    g.stage = new Stage($("#stage"), $("#floats"));
    g.hud = new Hud();
    g.bar = new ActionBar($("#actions"), g.stage);
    g.player = new Player({ stage: g.stage, hud: g.hud, bar: g.bar, state: this.st });
    g.player.viewer = v.you;
    g.player.isLocal = (i) => i === this.view.you;   // only your own dealt card is revealed as a card; others' show as news
    g.bar.onSpeed = (s) => (g.player.speed = s);
    g.stage.build(this.st); g.stage.setView("town", { viewer: v.you }); g.hud.title("FrostTown", v.mode === "solo" ? "" : `Room ${v.code}`); g.hud.update(this.st, v.you);
    g.bar.waiting("Winter begins");
    $("#online-bar").hidden = false; this.bar();
    ctx.show("game");
    this.loop(this.runId);
  }
  // the seats that are people somewhere else: their turn starts are not shown as townsfolk turns
  remote(i) { const s = this.view.slots[i]; return s && s.human && i !== this.view.you; }
  async apply(m) {
    this.applying = true;
    try { await this.apply_(m); } finally { this.applying = false; }
  }
  async apply_(m) {
    const g = ctx.game; const d = m.d;
    if (m.kind === "sync" || d.rev !== this.rev + 1) {
      // reconnect or a gap: jump to the server's state without replaying
      this.view = d.view; this.rev = d.rev; replace(this.st, mask(d.view.state, d.view.you));
      g.stage.update(this.st); g.hud.update(this.st, this.view.you); this.bar();
      return;
    }
    this.view = d.view; this.rev = d.rev;
    replace(this.st, mask(d.view.state, d.view.you));
    this.bar();
    const you = this.view.you; const all = d.events || [];
    const stepped = this.stepped.delete(d.rev);
    // a remote person's own move is summed up; what the town does after it is played
    const remoteBy = Number.isInteger(d.by) && d.by !== you && this.remote(d.by);
    const cut = remoteBy ? Math.min(all.length, d.townFrom ?? all.length) : 0;
    if (cut) this.summarize(all.slice(0, cut), d.by);
    const rest = all.slice(cut);
    const cards = [];
    for (const e of rest) {
      // (a townsperson listening to you is shown by the turn screens, as in a local game)
      if (e.type === "card" && this.remote(e.seat)) { const t = say(e, this.st, you); if (t) { cards.push(t.text); g.player.log(t.text, "on-remote"); } }
    }
    if (cards.length) this.feed(cards.join(" "));
    const ev = rest.filter((e) => {
      if ((e.type === "turn_start" || e.type === "acted" || e.type === "card") && this.remote(e.seat)) return false;   // summed up above
      if (stepped && (e.type === "talk_start" || e.type === "talk_pick") && e.from === you) return false;   // the dialog showed them
      return true;
    }).map((e) => (e.snap ? { ...e, snap: mask(e.snap, you) } : e));
    if (ev.length) await g.player.play(ev);
    else { g.stage.update(this.st); g.hud.update(this.st, you); }
  }
  async loop(runId) {
    const g = ctx.game; const alive = () => g.runId === runId && !this.stopped;
    while (alive()) {
      if (this.queue.length) { await this.apply(this.queue.shift()); continue; }
      const v = this.view; const me = v.you;
      if (v.status === "over" || this.st.phase === "over") { this.end(); return; }
      if (this.rev < this.expectRev) { await this.sleep(6000); if (alive() && !this.queue.length && this.rev < this.expectRev) await this.resync(); continue; }
      const mine = me >= 0 && v.slots[me] && !v.slots[me].auto && awaitingSeats(this.st).includes(me);
      if (!mine) {
        const w = this.waitingFor();
        if (me >= 0 && v.slots[me]?.auto) { g.bar.waiting("The town is playing your seat"); g.hud.title("The town is playing for you", "Take your seat back from the bar above"); }
        else if (w.length) { g.bar.waiting(`Waiting for: ${w.join(", ")}`); g.hud.title("Your turn is done", `Waiting for ${w.join(", ")}`); }
        else g.bar.waiting("The neighbors' turn");
        await this.sleep();
        continue;
      }
      g.player.focus(me);
      await g.player.revealFor(me);
      if (!alive()) return;
      this.asking = true;
      let action = null;
      try { action = await g.bar.ask(this.st, me, {}); } finally { this.asking = false; }
      if (!alive()) return;
      if (!action || action.type === "_sent") continue;   // an update came in (or a dialog already sent its moves with step()): play it, then ask again
      try { const r = await net.act(this.code, action); this.expectRev = Math.max(this.expectRev, r.rev); }
      catch (e) {
        audio.play("error", .4); toast(e.message);
        if (e.code === "no_room" || e.code === "token") { this.closed("You are no longer in this room."); return; }
        await this.resync();
      }
    }
  }
  waitingFor() { const v = this.view; return v.slots.filter((s, i) => s.waiting && !s.auto && i !== v.you).map((s) => s.name); }
  // the server refused the stream: is the room (or our player) gone? (e.g. after a server restart)
  async check() {
    try { await net.room_(this.code); }
    catch (e) { if (e.code === "no_room" || e.code === "token") { this.stream.close(); this.closed(this.inGame ? "This game is no longer on the server." : "This room is gone."); } }
  }
  async resync() {
    try { const r = await net.room_(this.code); this.queue.push({ kind: "sync", d: { rev: r.view.rev, view: r.view } }); this.expectRev = 0; }
    catch (e) { if (e.code === "no_room" || e.code === "token") { this.closed("This room is gone."); } else await this.sleep(2000); }
  }

  // strip above the game: room, who we're waiting for, players menu
  bar() {
    const ob = $("#online-bar"); if (!ob || !this.inGame || !this.view) return;
    const v = this.view; ob.innerHTML = "";
    const w = v.status === "play" ? this.waitingFor() : [];
    const meAuto = v.you >= 0 && v.slots[v.you]?.auto;
    ob.append(...[
      el("span", { class: "on-room" }, v.mode === "solo" ? "Ranked solo" : `Room ${v.code}`),
      this.conn === "error" ? el("span", { class: "on-warn" }, "Reconnecting…") : null,
      w.length ? el("span", { class: "on-wait", id: "on-waiting" }, `Waiting for: ${w.join(", ")}`) : null,
      this.feedText ? el("span", { class: "on-feed", id: "on-feed", role: "status" }, this.feedText) : null,
      meAuto ? el("button", { class: "btn small primary", id: "on-takeback", onclick: () => { audio.play("click"); this.setAuto(v.you, false); } }, "Take my seat back") : null,
      v.mode === "solo" ? null : el("button", { class: "btn small", id: "on-players", onclick: () => { audio.play("click"); this.players(); } }, "Players")].filter(Boolean));
  }
  async setAuto(slot, on) {
    try { const r = await net.auto(this.code, slot, on); this.expectRev = Math.max(this.expectRev, r.rev); }
    catch (e) { toast(e.message); }
  }
  players() {
    const v = this.view;
    const body = el("div", { class: "on-plist" });
    const render = () => {
      const v = this.view; body.innerHTML = "";
      v.slots.forEach((s, i) => {
        if (!s.human) { body.append(el("div", { class: "on-prow" }, el("img", { src: charSrc(ARCHETYPES[s.archetype].animal), alt: "" }), el("b", {}, s.name), el("span", { class: "muted" }, "townsperson"))); return; }
        const since = s.waitingSince ? Math.max(0, Math.round((v.now - s.waitingSince) / 1000)) : null;
        const st = s.auto ? "the town is playing this seat" : s.waiting ? `taking their turn${since !== null ? ` (${fmtSecs(since)})` : ""}` : "done for this round";
        const btn = s.auto
          ? ((v.canManage || i === v.you) ? el("button", { class: "btn small", onclick: async () => { await this.setAuto(i, false); m.close(); } }, i === v.you ? "Take my seat back" : "Give the seat back") : null)
          : ((v.canManage || i === v.you) ? el("button", { class: "btn small", "data-slot": i, onclick: async () => { await this.setAuto(i, true); m.close(); } }, i === v.you ? "Let the town play for me" : "Let the town play this seat") : null);
        body.append(el("div", { class: "on-prow" }, el("img", { src: charSrc(ARCHETYPES[s.archetype].animal), alt: "" }),
          el("b", {}, `${s.name}${i === v.you ? " (you)" : ""}${s.host ? " · host" : ""}`),
          el("span", { class: s.connected ? "" : "on-warn" }, s.connected ? "online" : "away"), el("span", { class: "muted" }, st), btn));
      });
    };
    render();
    const m = openModal([el("h2", {}, v.mode === "solo" ? "Your winter" : `Room ${v.code}`),
      el("p", { class: "sub" }, v.canManage ? "If someone has gone quiet, let the town play their seat. They can take it back when they return." : "The host can let the town play a seat for someone who has gone quiet."),
      body, el("div", { class: "foot" }, el("button", { class: "btn primary", onclick: () => m.close() }, "Close"))], { dismiss: true, wide: true, cls: "on-players" });
  }
  menu() {
    const m = openModal([el("h2", {}, "Menu"), el("div", { class: "foot", style: { justifyContent: "flex-start", flexDirection: "column", alignItems: "stretch" } },
      this.view.mode === "solo" ? null : el("button", { class: "btn", onclick: () => { m.close(); this.players(); } }, "Players"),
      el("button", { class: "btn", onclick: async () => { m.close(); if (await confirmModal({ title: "Back to the title?", body: "Your seat stays yours. Come back from the title screen to continue.", ok: "Title", cancel: "Keep playing" })) ctx.title(); } }, "Back to title"),
      el("button", { class: "btn ghost", onclick: () => m.close() }, "Close"))], { dismiss: true });
    return true;
  }

  end() {
    const g = ctx.game; const st = this.st; const f = this.view.final;
    g.bar.clear(); $("#online-bar").hidden = true;
    this.stop(); if (session === this) session = null;
    if (f) dispatchEvent(new CustomEvent("studio", { detail: { type: "game_end", online: true, win: !!f.win, round: f.round, score: f.score, rank: f.rank } }));
    const solo = this.view.mode === "solo";
    closeTalkWatch();
    // what you earned online also goes into this browser's collection (achv.js; optional if that module changes)
    if (f && this.view.you >= 0) import("./achv.js").then((m) => m.recordAchievements && m.recordAchievements(st, this.view.you, f.myAchievements || [])).catch(() => {});
    // the album gets the server's final too (achievements) in case it wants to show them itself
    renderAlbum(ctx.screens.album, st, { onAgain: () => (solo ? ctx.openSetup() : openMenu()), onTitle: () => ctx.title(), final: f, viewer: this.view.you, online: true });
    if (f) {
      const album = ctx.screens.album.querySelector(".album");
      const box = scoreBox(f, st, this.view.you, () => openBoard(() => ctx.show("album"), { humans: f.humans, length: f.length }));
      if (album) album.insertBefore(box, album.children[1] || null);
      else ctx.screens.album.prepend(box);
    }
    ctx.show("album");
  }
}

function scoreBox(f, st, you, onBoard) {
  const len = f.length || f.board?.length;
  const board = `${len ? lenTitle(len) + " " : ""}${f.mode === "solo" ? "solo board" : `${f.humans}-player board`}`;
  const mine = f.myAchievements || []; const fresh = new Set(f.newAchievements || []);
  const ach = mine.length ? el("div", { class: "on-ach", id: "on-achievements" }, el("h3", {}, fresh.size ? `Achievements · ${fresh.size} new` : "Achievements this winter"),
    f.achievementsSaved === false ? el("p", { class: "muted" }, "Not saved to your collection: the town was playing your seat at the end.") : null,
    el("ul", {}, ...mine.filter((id) => achievementById(id)).map((id) => { const a = achievementById(id); return el("li", { class: fresh.has(id) ? "new" : "", title: a?.text || "" }, a?.title || id, fresh.has(id) ? el("span", { class: "on-new" }, "new") : null); }))) : null;
  return el("div", { class: "on-score", id: "on-score" },
    el("div", { class: "on-score-head" }, el("span", {}, "High Score"), el("b", {}, String(f.score)),
      f.rank ? el("span", { class: "on-rank" }, `#${f.rank} on the ${board}`) : f.recorded === false ? el("span", { class: "muted" }, "Not on the High Scores: the town played every seat at the end.") : null),
    el("ul", { class: "on-parts" }, ...f.breakdown.parts.map((p) => el("li", { class: p.value < 0 ? "neg" : "" }, el("span", {}, p.label, p.detail ? el("small", { class: "detail" }, p.detail) : null), el("b", {}, `${p.value > 0 ? "+" : ""}${p.value}`)))),
    f.assisted ? el("p", { class: "muted" }, "The town played a seat for a while in this game.") : null,
    ach,
    el("button", { class: "btn", onclick: () => { audio.play("click"); onBoard(); } }, "See the High Scores"));
}

// ---------- someone is listening to you: the conversation, read-only ----------
// The game answers in your character's voice, with the team's replies. A small window over the game (not a modal:
// your own turn goes on underneath).
let talkBox = null; let talkT = null;
function talkWatch(e, st, you) {
  const name = (i) => st.seats[i]?.name || "Someone";
  const me = name(you);
  clearTimeout(talkT);
  if (e.type === "talk_start" || !talkBox) {
    closeTalkWatch();
    const S = LISTEN_SETS[e.set];
    talkBox = el("aside", { class: "on-talk", id: "on-talk", role: "log", "aria-live": "polite" },
      el("div", { class: "on-talk-head" }, el("b", {}, `${name(e.from)} is listening to you`), el("button", { class: "btn small ghost", "aria-label": "Close", onclick: () => closeTalkWatch() }, "×")),
      el("p", { class: "muted" }, "The game answers in your voice."),
      el("div", { class: "on-talk-lines" }));
    document.body.append(talkBox);
    talkBox.from = e.from;
    if (e.type === "talk_start") {
      const lines = talkBox.querySelector(".on-talk-lines");
      if (S?.title) lines.append(el("p", { class: "on-talk-title" }, fillName(S.title, me)));
      if (e.prompt) lines.append(el("p", { class: "them" }, el("b", {}, "You: "), fillName(e.prompt, me)));
    }
  }
  const lines = talkBox.querySelector(".on-talk-lines");
  const add = (...k) => { lines.append(el("p", {}, ...k)); lines.scrollTop = lines.scrollHeight; };
  if (e.type === "talk_pick") {
    const opt = LISTEN_SETS[e.set]?.steps?.[e.step]?.options?.[e.option];
    if (opt) add(el("b", {}, `${name(e.from)}: `), fillName(opt.text, me));
    add(el("b", {}, "You: "), fillName(opt ? opt.reply : e.reply, me));   // the team's reply to that line
    if (e.next) add(el("b", {}, "You: "), fillName(e.next, me));
  } else if (e.type === "listen") {
    if (e.close) add(el("b", {}, "You: "), fillName(e.close.line, me));   // no beat describing you from outside
    add(el("b", {}, e.landed ? `It helped. ${e.gain ? `+${e.gain} Motivation for you.` : ""}` : "It did not quite land."));
    talkT = setTimeout(closeTalkWatch, 9000);
  } else if (e.type === "talk_cancel") {
    add(el("i", { class: "muted" }, `${name(e.from)} had to go.`));
    talkT = setTimeout(closeTalkWatch, 5000);
  }
}
function closeTalkWatch() { clearTimeout(talkT); if (talkBox) { talkBox.remove(); talkBox = null; } }

// one line for an event (text.js narrate; a plain fallback for event types it does not know yet)
function say(e, st, you) {
  let m = null;
  try { m = narrate(e, st, you); } catch { m = null; }
  if (m) return m;
  const n = (i) => st.seats[i]?.name || "Someone";
  switch (e.type) {
    case "support": return { text: `${n(e.from)} helped ${n(e.to)}${e.kind ? ` (${e.kind})` : ""}.`, tone: "good" };
    case "listen": return { text: `${n(e.from)} listened to ${n(e.to)}.`, tone: e.landed ? "good" : "" };
    case "talk_cancel": return null;
    case "community": return { text: `${n(e.seat)} hosted a get-together.`, tone: "good" };
    case "card": return e.card ? { text: `${n(e.seat)} drew ${e.card.title}.`, tone: "" } : null;
    default: return null;
  }
}
// does this event land on `you` (shown to you first, in full)?
function landsOn(e, you) {
  if (you < 0) return false;
  if (e.to === you && e.from !== you) return true;
  if (e.type === "community" && Array.isArray(e.guests) && e.guests.includes(you) && e.seat !== you) return true;
  return false;
}

// ---------- High Scores ----------
// One board per (length, people): Solo, 2, 3, 4 players × Short, Standard, Long; "All" shows the top 3 of every board.
const BOARDS = [{ humans: 1, label: "Solo" }, { humans: 2, label: "2 players" }, { humans: 3, label: "3 players" }, { humans: 4, label: "4 players" }];
const modeOf = (humans) => (humans === 1 ? "solo" : "online");
async function openBoard(back = () => ctx.title(), pick = {}) {
  const root = ctx.screens.board; root.innerHTML = "";
  let cur = BOARDS.find((b) => b.humans === pick.humans) || BOARDS[0];
  let len = GAME_LENGTHS.includes(pick.length) ? pick.length : pick.all ? "all" : savedLength();
  const lseg = el("div", { class: "seg", id: "board-lengths" });
  const seg = el("div", { class: "seg", id: "board-tabs" });
  const out = el("div", { class: "on-board" });
  const load = async () => {
    for (const b of lseg.children) b.classList.toggle("on", b.dataset.len === len);
    for (const b of seg.children) b.classList.toggle("on", Number(b.dataset.h) === cur.humans);
    seg.hidden = len === "all";
    out.innerHTML = ""; out.append(el("p", { class: "muted" }, "Loading…"));
    if (len === "all") { await renderSummary(out, { onPick: (l, h) => { len = l; cur = BOARDS.find((b) => b.humans === h); load(); } }); return; }
    let j;
    try { j = await net.leaderboard(modeOf(cur.humans), cur.humans, len); } catch (e) { out.innerHTML = ""; out.append(el("p", { class: "on-err" }, e.message)); return; }
    out.innerHTML = "";
    out.append(el("p", { class: "muted", id: "board-name" }, `${lenTitle(len)} winters (${lenSub(len)}) · ${cur.label}`));
    if (!j.rows.length) { out.append(el("p", { class: "muted" }, "No finished winters on this board yet.")); return; }
    const row = (r) => el("tr", { class: r.mine ? "mine" : "" }, el("td", {}, `#${r.rank}`), el("td", {}, r.names.join(", ") + (r.assisted ? " *" : "")),
      el("td", { class: "num" }, String(r.score)), el("td", {}, r.win ? "made it" : `froze, round ${r.round}`), el("td", { class: "muted" }, new Date(r.date).toLocaleDateString()));
    out.append(el("table", { class: "on-table", id: "board-table" }, el("thead", {}, el("tr", {}, el("th", {}, "Rank"), el("th", {}, "Players"), el("th", {}, "Score"), el("th", {}, "Winter"), el("th", {}, "Date"))),
      el("tbody", {}, ...j.rows.map(row))));
    if (j.best) out.append(el("p", { class: "on-best", id: "board-best" }, `Your best: ${j.best.score} (#${j.best.rank} of ${j.total})`));
    if (j.rows.some((r) => r.assisted)) out.append(el("p", { class: "muted" }, "* the town played a seat for a while"));
    out.append(el("p", { class: "muted" }, `Scores from version ${j.version}.`));
  };
  for (const l of [...GAME_LENGTHS, "all"]) lseg.append(el("button", { "data-len": l, title: l === "all" ? "The top 3 of every board" : lenSub(l), onclick: () => { audio.play("click"); len = l; load(); } }, l === "all" ? "All" : lenTitle(l)));
  for (const b of BOARDS) seg.append(el("button", { "data-h": b.humans, onclick: () => { audio.play("click"); cur = b; load(); } }, b.label));
  root.append(el("div", { class: "panel online" }, el("h2", {}, "High Scores"), lseg, seg, out,
    el("div", { class: "row end" }, el("button", { class: "btn ghost", onclick: () => { audio.play("click"); back(); } }, "Back"))));
  ctx.show("board");
  await load();
}

// every board at a glance: a grid of lengths × people with the top 3 each (and your best). onPick(length, humans) opens one.
async function renderSummary(root, { onPick = null, compact = false } = {}) {
  let j;
  try { j = await net.leaderboardSummary(compact ? 1 : 3); } catch (e) { root.innerHTML = ""; root.append(el("p", { class: "on-err" }, e.message)); return null; }
  root.innerHTML = "";
  const grid = el("div", { class: `on-sum ${compact ? "compact" : ""}`, id: compact ? "title-board-grid" : "board-summary" });
  for (const l of j.lengths) {
    grid.append(el("div", { class: "on-sum-len" }, el("b", {}, lenTitle(l)), compact ? null : el("small", { class: "muted" }, lenSub(l))));
    for (const b of BOARDS) {
      const B = j.boards.find((x) => x.length === l && x.humans === b.humans);
      const cell = el("div", { class: "on-sum-cell", "data-len": l, "data-h": b.humans },
        el("small", { class: "muted" }, b.label),
        !B || !B.rows.length ? el("span", { class: "muted" }, "—")
          : el("ol", {}, ...B.rows.map((r) => el("li", { class: r.mine ? "mine" : "" }, el("b", {}, String(r.score)), " ", el("span", {}, r.names.join(", "))))),
        B && B.best && !compact ? el("small", { class: "on-best" }, `you: ${B.best.score} (#${B.best.rank})`) : null);
      if (onPick) { cell.classList.add("pick"); cell.tabIndex = 0; cell.onclick = () => { audio.play("click"); onPick(l, b.humans); }; }
      grid.append(cell);
    }
  }
  root.append(grid);
  return j;
}
// title screen: the best score of every board, under the buttons (only when this server answers)
async function titleBoards(ok) {
  let box = $("#title-boards");
  if (!ok) { if (box) box.hidden = true; return; }
  if (!box) {
    const anchor = $("#title-online-link") || $(".title-actions"); if (!anchor) return;
    box = el("div", { id: "title-boards", class: "on-title-boards" });
    anchor.parentNode.insertBefore(box, anchor);
  }
  box.hidden = false;
  const head = el("button", { class: "link", id: "title-boards-open", onclick: () => { audio.play("click"); openBoard(() => ctx.title(), { all: true }); } }, "High Scores");
  const body = el("div");
  box.innerHTML = ""; box.append(head, body);
  const j = await renderSummary(body, { compact: true, onPick: (l, h) => openBoard(() => ctx.title(), { length: l, humans: h }) });
  if (j && !j.boards.some((b) => b.rows.length)) box.hidden = true;   // nothing to show yet
}

// ---------- helpers ----------
// The engine's screens treat "human" as "a person at this screen": here that is only you; the other people play like townsfolk do.
function mask(state, me) {
  const s = JSON.parse(JSON.stringify(state));
  for (const x of s.seats) x.human = x.idx === me;
  s.wantSnaps = true;
  return s;
}
function replace(target, src) { for (const k of Object.keys(target)) delete target[k]; Object.assign(target, src); }
function fmtSecs(s) { return s < 60 ? `${s}s` : `${Math.floor(s / 60)} min`; }
let toastT = null;
function toast(text) {
  let t = $("#on-toast");
  if (!t) { t = el("div", { id: "on-toast", role: "status" }); document.body.append(t); }
  t.textContent = text; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 3500);
}
export { LINK as ONLINE_LINK };
