import { $, el, charSrc } from "./dom.js";
import "./layout.js";
import { store } from "./store.js";
import { audio } from "./audio.js";
import { Stage } from "./stage.js";
import { Hud } from "./hud.js";
import { ActionBar } from "./actions.js";
import { Player } from "./player.js";
import { Tutorial } from "./tutorial.js";
import { renderAlbum } from "./album.js";
import { setupScreen } from "./setup.js";
import { rulesDialog, passScreen } from "./dialogs.js";
import { openModal, confirmModal } from "./modal.js";
import { logDialog } from "./log.js";
import { talk } from "./talk.js";
import { achievementGallery, achievementCount, recordAchievements } from "./achv.js";
import { resetTips } from "./tips.js";
import { createGame, nextStep, act, endTurn, awaitingSeats, actionsLeft, townHealth } from "../engine/state.js";
import { scoreOf } from "../engine/score.js";
import { aiDecide } from "../engine/ai.js";
import { ARCHETYPES, ARCHETYPE_ORDER, LENGTHS } from "../engine/rules.js";
import { online } from "./online.js";
import { net } from "../net/api.js";

const screens = { title: $("#screen-title"), setup: $("#screen-setup"), game: $("#screen-game"), album: $("#screen-album"), online: $("#screen-online"), board: $("#screen-board") };
function show(name) { for (const [k, s] of Object.entries(screens)) s.hidden = k !== name; document.body.classList.toggle("ingame", name === "game"); if (name === "game" && game.hud) requestAnimationFrame(() => game.hud.place()); }
const SAVE = "save5";   // saves under other keys (save3) lack sinks and lengths and are not loaded; extra fields in a save5 save are dropped
const studio = (detail) => dispatchEvent(new CustomEvent("studio", { detail }));

const game = {
  state: null, stage: null, hud: null, bar: null, player: null, tutorial: null, runId: 0, startedAt: 0, lastHuman: -1, online: null,
  onTutorialEnd: null,
};

function viewerIdx() { return game.player ? game.player.viewer : -1; }

function titleScene() {
  const t = $(".title-town"); t.innerHTML = "";
  for (const a of ARCHETYPE_ORDER) t.append(el("img", { src: charSrc(ARCHETYPES[a].animal, "neutral"), alt: "" }));
}

function serialize() { return JSON.parse(JSON.stringify(game.state)); }
function save() { if (!game.state || game.state.phase !== "play" || (game.tutorial && game.tutorial.active) || online.active) return; store.set(SAVE, { state: serialize(), startedAt: game.startedAt, savedAt: Date.now(), track: game.player ? game.player.track : {} }); }

async function startGame({ seats, tutorial = false, seed = (Date.now() % 1e9) | 0, resume = null, length = "short" }) {
  online.detach();
  talk.close();
  const runId = ++game.runId;
  game.online = null;
  game.state = resume ? resume.state : createGame({ seed, seats, length });
  if (resume) { delete game.state.hidden; delete game.state.guesses; for (const x of game.state.seats) delete x.tells; }   // an older save: drop fields the game does not use
  game.startedAt = resume ? resume.startedAt : Date.now();
  game.tutorial = tutorial ? new Tutorial(game) : null;
  if (game.tutorial) game.tutorial.prepare(game.state);
  game.state.wantSnaps = true;
  $("#modal-root").innerHTML = "";
  game.stage = new Stage($("#stage"), $("#floats"));
  game.hud = new Hud();
  game.bar = new ActionBar($("#actions"), game.stage);
  game.player = new Player({ stage: game.stage, hud: game.hud, bar: game.bar, state: game.state });
  game.player.viewer = game.state.seats.find((s) => s.human)?.idx ?? 0;
  if (resume && resume.track) game.player.track = resume.track;
  game.bar.onSpeed = (v) => (game.player.speed = v);
  game.player.speed = game.bar.speed;
  show("game");
  game.stage.build(game.state); game.stage.setView("you", { viewer: game.player.viewer }); game.hud.title("FrostTown", ""); game.hud.update(game.state, game.player.viewer);
  game.bar.waiting(resume ? "Back to the winter" : "Winter begins");
  game.lastHuman = -1;
  // skipping mid-ask: ask again without the walkthrough's limits, unless a dialog or a talk is open (that choice stands)
  if (game.tutorial) game.onTutorialEnd = (completed) => { store.set("seen_tutorial", true); const me = game.state.seats[game.player.viewer]; if (!completed && !game.bar.busy && !(me && me.talk)) game.bar.cancel(); };
  await loop(runId);
}

// A round: the humans' phase (hot seat: one human after another, each until they end their turn), then the townsfolk.
async function loop(runId) {
  const st = game.state;
  const humansCount = st.seats.filter((s) => s.human).length;
  const townsfolk = (state, idx) => (game.tutorial && game.tutorial.active && game.tutorial.aiOverride(state, idx)) || aiDecide(state, idx);
  while (st.phase === "play" && game.runId === runId) {
    const waiting = awaitingSeats(st);
    if (!waiting.length) {
      const ev = nextStep(st, townsfolk);
      await game.player.play(ev);
      if (game.runId !== runId) return;
      save();
      continue;
    }
    // stay with the human who is mid-turn; otherwise the next one in seat order
    const idx = waiting.includes(game.lastHuman) ? game.lastHuman : waiting[0];
    const seat = st.seats[idx];
    if (humansCount > 1 && game.lastHuman !== idx) { game.bar.clear(); game.stage.clearFeed(); await passScreen(seat); if (game.runId !== runId) return; }
    game.lastHuman = idx;
    game.player.focus(idx);
    await game.player.revealFor(idx);   // the Event card dealt to them as the round opened
    if (game.runId !== runId) return;
    let opts = {};
    if (game.tutorial && game.tutorial.active) opts = await game.tutorial.beforeHuman(st, idx);
    if (game.runId !== runId) return;
    let action = null;
    while (!action) {
      action = await game.bar.ask(st, idx, opts);
      if (game.runId !== runId) return;
      if (!action) opts = {}; // tutorial skipped mid-ask: ask again without limits
    }
    if (game.tutorial) game.tutorial.afterHuman(action);
    let ev2;
    try { ev2 = action.type === "end" ? endTurn(st, idx) : act(st, idx, action); }
    catch (e) { if (e.name !== "EngineError") throw e; console.warn("FrostTown:", e.message); continue; }   // not allowed: ask again
    game.hud.update(st, idx);
    await game.player.play(ev2);
    if (game.runId !== runId) return;
    if (game.tutorial && game.tutorial.active) await game.tutorial.afterPlay(st, idx, action);
    if (st.seats[idx].ended && humansCount > 1) game.lastHuman = -2;   // their turn is over: the next human gets the pass card
    save();
  }
  if (game.runId !== runId) return;
  endGame();
}

// personal bests per (length, people at the screen), kept in this browser
const BEST = "best53";
const bestKey = (length, humans) => `${length}.${humans}`;
export function localBest(length, humans) { const b = store.get(BEST, {}) || {}; return b[bestKey(length, humans)] || null; }

function endGame() {
  if (game.tutorial) { game.tutorial.active = false; game.tutorial.hide(); game.tutorial.dropSkip(); }
  const st = game.state; game.bar.clear(); talk.close();
  store.del(SAVE);
  const secs = Math.round((Date.now() - game.startedAt) / 1000);
  const th = townHealth(st);
  const score = scoreOf(st);
  const humans = st.seats.filter((s) => s.human).length;
  const tutorial = !!game.tutorial;
  studio({ type: "game_end", win: !!st.result?.win, round: st.round, townHealth: th, score, seconds: secs, length: st.length, humans });
  if (st.result?.win && humans === 1 && !tutorial) studio({ type: "leaderboard", value: score, length: st.length });
  // achievements for every person at this screen
  const ach = {};
  for (const s of st.seats.filter((x) => x.human)) ach[s.idx] = recordAchievements(st, s.idx);
  // personal best
  const prev = localBest(st.length, humans);
  if (!tutorial) { const b = store.get(BEST, {}) || {}; if (!prev || score > prev.score) { b[bestKey(st.length, humans)] = { score, when: Date.now(), win: !!st.result?.win }; store.set(BEST, b); } }
  renderAlbum(screens.album, st, { onAgain: () => { show("setup"); openSetup(); }, onTitle: () => title(), local: true, track: game.player.track, achievements: ach, best: prev, seconds: secs, onBoard: online.available ? () => online.openBoard(() => show("album")) : null });
  show("album");
}

function openSetup() {
  if (game.tutorial) { game.tutorial.active = false; game.tutorial.hide(); game.tutorial.dropSkip(); }
  online.detach();
  // with the server here, a one-player winter is played on the server so its score counts for the High Scores
  const ranked = (seats, tutorial) => online.available && !tutorial && seats.filter((s) => s.human).length === 1;
  const onLength = (length, humans) => {
    const b = localBest(length, humans); const p = $("#setup-best");
    p.hidden = !b; if (b) p.textContent = `Your best ${LENGTHS[length].title} winter${humans > 1 ? ` with ${humans} at this screen` : ""}: ${b.score}.`;
  };
  setupScreen({
    onStart: async ({ seats, tutorial, length }) => { if (ranked(seats, tutorial) && await online.startSolo(seats, { length })) return; startGame({ seats, tutorial, length }); },
    onBack: () => title(), defaultTutorial: !store.get("seen_tutorial", false), defaultLength: store.get("length", "short"),
    onLength: (l, h) => { store.set("length", l); onLength(l, h); },
  });
  $("#setup-ranked").hidden = !online.available;
  $("#setup-scores").hidden = !online.available;
  $("#setup-scores").onclick = () => { audio.play("click"); online.openBoard(() => { show("setup"); }); };
  show("setup");
}

function title() {
  if (game.tutorial) { game.tutorial.active = false; game.tutorial.hide(); game.tutorial.dropSkip(); }
  game.runId++; game.bar && game.bar.clear(); online.detach(); talk.close();
  const sv = store.get(SAVE); $("#btn-continue").hidden = !sv;
  const tb = $("#title-best");
  const bests = ["short", "standard", "long"].map((l) => [l, localBest(l, 1)]).filter(([, b]) => b);
  tb.hidden = !bests.length; tb.textContent = bests.length ? `Your best: ${bests.map(([l, b]) => `${LENGTHS[l].title} ${b.score}`).join(" · ")}` : "";
  const c = achievementCount(); $("#btn-ach").textContent = `Achievements ${c.have}/${c.of}`;
  show("title");
  online.refreshTitle();
}

function soundIcon() { $("#btn-sound").innerHTML = `<svg><use href="#i-${audio.muted ? "mute" : "sound"}"/></svg>`; }

const TUTORIAL_SEATS = [{ archetype: "white", human: true }, { archetype: "blue" }, { archetype: "student" }, { archetype: "elder" }];
function boot() {
  titleScene();
  document.addEventListener("pointerdown", () => audio.unlock(), { once: true });
  $("#btn-new").onclick = () => { audio.play("click"); openSetup(); };
  $("#btn-tutorial").onclick = () => { audio.play("click"); resetTips(); startGame({ seats: TUTORIAL_SEATS, tutorial: true, seed: 20261126, length: "short" }); };
  $("#btn-continue").onclick = () => { const sv = store.get(SAVE); if (sv && sv.state && sv.state.length) startGame({ resume: sv }); else { store.del(SAVE); title(); } };
  $("#btn-ach").onclick = async () => {
    audio.play("click");
    // online: the union of this browser's and the server's achievements
    let extra = null;
    if (online.available && typeof online.achievements === "function") { try { extra = await online.achievements(); } catch (e) { console.warn("FrostTown achievements:", e.message); } }
    achievementGallery(extra);
  };
  $("#btn-credits").onclick = async () => {
    const c = await fetch("data/credits.json").then((r) => r.json()).catch(() => ({}));
    const m = openModal([el("h2", {}, "Credits"), ...Object.values(c).map((t) => el("p", { class: "sub" }, t)), el("div", { class: "foot" }, el("button", { class: "btn primary", onclick: () => m.close() }, "Close"))], { dismiss: true, wide: true });
  };
  $("#btn-help").onclick = () => rulesDialog(game.state);
  $("#btn-log").onclick = () => game.state && logDialog(game.state, viewerIdx());
  $("#btn-sound").onclick = () => { audio.toggle(); soundIcon(); };
  soundIcon();
  $("#btn-menu").onclick = async () => {
    if (online.active) return online.menu();
    const m = openModal([el("h2", {}, "Menu"), el("div", { class: "foot", style: { justifyContent: "flex-start", flexDirection: "column", alignItems: "stretch" } },
      el("button", { class: "btn", onclick: () => { m.close(); rulesDialog(game.state); } }, "How FrostTown works"),
      el("button", { class: "btn", onclick: () => { m.close(); logDialog(game.state, viewerIdx()); } }, "What happened so far"),
      el("button", { class: "btn", onclick: async () => { m.close(); if (await confirmModal({ title: "Start over?", body: "This winter will be lost.", ok: "Start over", cancel: "Keep playing", danger: true })) { store.del(SAVE); openSetup(); } } }, "New game"),
      el("button", { class: "btn", onclick: async () => { m.close(); if (await confirmModal({ title: "Back to the title?", body: "Your game is saved. You can continue later.", ok: "Title", cancel: "Keep playing" })) { save(); title(); } } }, "Back to title"),
      el("button", { class: "btn ghost", onclick: () => m.close() }, "Close"))], { dismiss: true });
  };
  online.init({ game, show, title, screens, openSetup });
  $("#btn-online").onclick = () => { audio.play("click"); online.openMenu(); };
  $("#btn-scores").onclick = () => { audio.play("click"); online.openBoard(() => title()); };
  title();
  // expose for tests
  window.__ft = { game, store, startGame, title, online };
}
boot();
