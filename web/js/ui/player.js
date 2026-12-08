// Plays engine events on the screen with pacing.
//   - The townsfolk's turns: one compact panel each (their card, up to two actions, a thought), added under their
//     column; the turn moves on by itself (about 1.5 s at Normal speed, 0.5 s at Fast) and a tap skips the rest of the phase.
//   - Popups that matter wait for a click: your own card, a freeze, a challenge, a talk with you, a backstory chapter.
//   - Minor changes go to the log (state.log, the log button) and the ticker line.
import { $, el, icon, fxChips, ROLE, cardType, CARD_LABEL } from "./dom.js";
import { audio } from "./audio.js";
import { narrate, list, namer, supportText, thanksLine, supportVerb } from "./text.js";
import { showCard, showChallenge, showRecover, showFreeze, showBackstory } from "./dialogs.js";
import { talk } from "./talk.js";
import { tip } from "./tips.js";
import { logDialog } from "./log.js";
import { aiThought } from "../engine/ai.js";
import { actionsLeft, legalActions, shortfall, isGrieving, isDrained } from "../engine/state.js";
import { RULES, COMMUNITY, ACTIVITIES, CHALLENGES, RES_NAME } from "../engine/rules.js";
import { cardById } from "../engine/cards.js";
import { layout } from "./layout.js";

const MOT = RES_NAME.ability;
// pacing at Normal speed (ms); Fast divides by 3
export const PACE = { phaseBudget: 5200, turnStart: 200, card: 350, action: 450, npcTurn: 1500, roundEnd: 350, shorts: 1100, calm: 450, own: 900 };

export class Player {
  constructor({ stage, hud, bar, state }) {
    this.stage = stage; this.hud = hud; this.bar = bar; this.state = state;
    this.speed = bar && bar.speed ? bar.speed : 1; this.viewer = -1; this._skip = null; this.skipPhase = false;
    // a person's Event card is dealt when the human phase opens; it is revealed when that person's turn is on screen
    // (hot seat: after the pass card). isLocal(seat): a person playing on this screen (online: only you).
    this.dealt = {}; this.isLocal = (i) => !!this.state.seats[i]?.human;
    // debrief (album.js): per human seat, turns played, turns where a neighbor needed help you could give, and those you helped in
    this.track = {}; this.oppNow = {};
    stage.onSkip = (all) => { if (all) this.skipPhase = true; this._skip && this._skip(); };
    $("#ticker").onclick = () => logDialog(this.state, this.viewer);
    $("#ticker").textContent = "";
  }
  wait(ms) {
    if (this.skipPhase || ms <= 0) return Promise.resolve();
    // the neighbor phase never runs past its budget (about 6 s a round at Normal): later beats in it are not waited for
    if (this.phaseT0 && (Date.now() - this.phaseT0) * this.speed > PACE.phaseBudget) return Promise.resolve();
    return new Promise((r) => {
      const done = () => { clearTimeout(t); this._skip = null; r(); };
      const t = setTimeout(done, ms / this.speed); this._skip = done;
    });
  }
  log(text) { if (text) $("#ticker").textContent = text; }
  // a human's turn in the human phase (hot seat: called again after each action)
  focus(idx) {
    const st = this.state; const s = st.seats[idx]; const solo = st.seats.filter((x) => x.human).length === 1;
    this.hud.holdRound = 0;   // a turn is open: the round line is the live one
    const left = actionsLeft(st, idx);
    this.viewer = idx; this.skipPhase = false; this.phaseT0 = 0;
    // the neighbors' panels stay readable until your first action (or a tap on them)
    // (in the mobile layout they would squeeze the stage: cleared at once)
    if (left < RULES.actionsPerTurn || s.talk || layout.mobile) this.stage.clearFeed(); else this.stage.feedDismiss = true;
    this.stage.setView("you", { viewer: idx, actor: -1 }); this.stage.update(st); this.hud.update(st, idx);
    this.hud.title(solo ? "Your turn" : `${s.name}'s turn`, left >= RULES.actionsPerTurn ? `Your card, then ${left} actions` : left === 1 ? "One more thing, or End turn" : "");
    if (left >= RULES.actionsPerTurn && !s.talk) this.noteTurn(idx);
    if (isDrained(st, s)) tip("drained");
  }
  // debrief bookkeeping: was there someone you could have helped this turn?
  noteTurn(idx) {
    const st = this.state; const key = `${st.round}:${idx}`;
    if (this.oppNow[idx] && this.oppNow[idx].key === key) return;
    const t = (this.track[idx] ||= { turns: 0, opps: 0, helped: 0 });
    t.turns += 1;
    const legal = legalActions(st, idx);
    const trouble = st.seats.filter((o) => o.idx !== idx && !o.frozen && (shortfall(st, o).money || o.condition || isGrieving(o) || o.res.health <= 5));
    const can = trouble.some((o) => legal.some((l) => (l.type === "support" && l.ok && l.plans[o.idx]) || (l.type === "listen" && l.ok)));
    this.oppNow[idx] = { key, opp: can, helped: false };
    if (can) t.opps += 1;
  }
  helpedNow(idx) { const o = this.oppNow[idx]; if (o && o.opp && !o.helped) { o.helped = true; this.track[idx].helped += 1; } }
  // show the Event card dealt to this person at the start of their turn (once)
  async revealFor(idx) {
    const st = this.state; const s = st.seats[idx];
    const key = `${st.round}:${idx}`;
    let ev = this.dealt[idx]; delete this.dealt[idx];
    if (this.revealed === undefined) this.revealed = new Set();
    if (this.revealed.has(key) || !RULES.dealtCard) return;
    // no event seen (a resumed save, or an online game joined mid-round): show the card on top of their discards
    if (!ev && s.used && s.used.draw > 0 && s.discard && s.discard.length) {
      const card = cardById(s.archetype, s.discard[s.discard.length - 1]);
      if (card) ev = { type: "card", seat: idx, card, applied: { ...(card.fx || {}) }, notes: [] };
    }
    if (!ev) return;
    this.revealed.add(key);
    await showCard(s, ev.card, ev.applied, ev.notes);
    if (cardType(ev.card) === "mixed") await tip("mixed");
    const m = narrate(ev, st, idx); if (m) this.log(m.sub ? `${m.text} ${m.sub}` : m.text);
    this.stage.update(st); this.hud.update(st, idx);
  }
  // a line in a townsperson's panel
  line(idx, cls, ...kids) { return this.stage.panel(idx).add(el("div", { class: `pli ${cls}` }, ...kids)); }
  async own(m, ms = PACE.own, chips = null) {
    if (!m) return;
    this.stage.message(m.text, { sub: m.sub, chips, tone: m.tone });
    this.log(m.sub ? `${m.text} ${m.sub}` : m.text);
    await this.wait(ms);
  }
  async play(events) {
    const st = this.state; const stage = this.stage; const hud = this.hud;
    let shorts = []; let endedId = null; let summary = null; const turnT = {}; const shownStories = new Set();
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      // the engine has already finished the whole step; show the board as it stood at this point
      let shown = st; for (let k = i; k < events.length; k++) if (events[k].snap) { shown = events[k].snap; break; }
      const refresh = () => { stage.update(shown); hud.update(shown, this.viewer); };
      const local = (idx) => idx !== undefined && this.isLocal(idx);
      const N = namer(st, this.viewer);
      switch (ev.type) {
        case "phase": {
          if (ev.phase === "neighbors") {
            this.skipPhase = false; stage.clearMessage(); stage.clearFeed();
            await tip("neighbors");
            this.phaseT0 = Date.now();
            if (this.viewer >= 0) stage.setView("you", { viewer: this.viewer }); else stage.setView("town");
            this.bar.waiting("The neighbors' turn"); hud.title("The neighbors' turn", "Tap a panel to skip ahead");
            refresh();
          }
          break;
        }
        case "turn_start": {
          const s = st.seats[ev.seat];
          if (local(ev.seat)) { refresh(); break; }
          turnT[ev.seat] = Date.now();
          stage.setActor(ev.seat); refresh();
          stage.panel(ev.seat);
          hud.title(`${s.name}'s turn`, `${ROLE[s.archetype]} · tap to skip`);
          this.bar.waiting(`${s.name}'s turn`);
          const t = aiThought(st, ev.seat);
          if (t) this.line(ev.seat, "th", `“${t}”`);
          await this.wait(PACE.turnStart);
          break;
        }
        case "res": {
          refresh(); stage.float(ev.seat, ev.delta);
          if (ev.reason === "salary") audio.play("chip", .3);
          break;
        }
        case "card": {
          const s = st.seats[ev.seat];
          if (local(ev.seat) && RULES.dealtCard && st.turnPhase === "humans" && !s.frozen && !s.ended) { refresh(); this.dealt[ev.seat] = ev; }
          else if (local(ev.seat)) { refresh(); await showCard(s, ev.card, ev.applied, ev.notes); const m = narrate(ev, st, this.viewer); if (m) this.log(m.text); }
          else {
            audio.play("card", .3);
            const ty = cardType(ev.card);
            if (ty === "positive") stage.cheer(ev.seat, 1800 / this.speed);
            this.line(ev.seat, `cd t-${ty}`, el("span", { class: "ty" }, CARD_LABEL[ty]), el("b", {}, ev.card.title), ...fxChips(ev.applied || {}), ev.card.salary ? el("span", { class: "fxc good" }, icon("money"), `Salary +${ev.card.salary}`) : null);
            const m = narrate(ev, st, this.viewer); if (m) this.log(m.text);
            await this.wait(PACE.card);
            if (ty === "mixed") await tip("mixed");
          }
          break;
        }
        case "support": {
          refresh();
          if (!ev.self) stage.cheer(ev.to, 2000 / this.speed);
          if (local(ev.from)) {
            audio.play("confirm", .4);
            if (!ev.self) this.helpedNow(ev.from);
            await this.own(narrate(ev, st, this.viewer), PACE.own);
          } else {
            audio.play("chip", .3);
            this.line(ev.from, "pa good", icon("gift"), `${supportText(ev, N).replace(/^\S+\s/, "")}`);
            this.log(`${supportText(ev, N)}. ${ev.self ? "" : thanksLine(ev, st)}`);
            await this.wait(PACE.action);
          }
          break;
        }
        case "talk_start": {
          if (local(ev.from)) break;                    // your own talk: the dialog opens when you are asked for a line
          if (local(ev.to)) talk.watchStart(ev);
          break;
        }
        case "talk_pick": {
          if (local(ev.from)) { await talk.reply(st, ev); break; }
          if (local(ev.to)) talk.watchPick(ev);
          break;
        }
        case "talk_cancel": { if (local(ev.from)) talk.close(); else delete talk.watch[ev.from]; break; }
        case "listen": {
          refresh();
          if (ev.landed) { audio.play("confirm", .35); stage.cheer(ev.to, 2000 / this.speed); }
          if (local(ev.from)) {
            await talk.finish(st, ev);
            this.helpedNow(ev.from);
            await this.own(narrate(ev, st, this.viewer), 600);
            break;
          }
          if (local(ev.to)) await talk.watchEnd(st, ev, { viewerIsTarget: ev.to === this.viewer && st.seats.filter((s) => s.human).length === 1 });
          this.line(ev.from, "pa", icon("ear"), `sat with ${N.o(ev.to)}: ${ev.landed ? "it helped" : "it fell flat"}`);
          this.log(narrate(ev, st, this.viewer)?.text);
          await this.wait(PACE.action);
          break;
        }
        case "community": {
          audio.play("confirm", .4); refresh();
          for (const g of [ev.seat, ...ev.guests]) stage.cheer(g, 2000 / this.speed);
          if (local(ev.seat)) { this.helpedNow(ev.seat); await this.own(narrate(ev, st, this.viewer), PACE.own); }
          else { this.line(ev.seat, "pa good", icon("people"), `hosted a ${COMMUNITY[ev.card].title}${ev.guests.length ? ` with ${list(ev.guests.map(N.o))}` : ""}${ev.hostPays ? ", paid for all" : ""}`); this.log(narrate(ev, st, this.viewer)?.text); await this.wait(PACE.action); }
          await tip("together");
          break;
        }
        case "revive": {
          audio.play("confirm"); refresh(); stage.cheer(ev.to, 2600 / this.speed);
          if (local(ev.from)) await this.own(narrate(ev, st, this.viewer), PACE.own);
          else { this.line(ev.from, "pa good", icon("fire"), `brought ${N.o(ev.to)} back from the cold`); this.log(narrate(ev, st, this.viewer)?.text); await this.wait(PACE.action * 2); }
          break;
        }
        case "meditate": case "rest": case "activity": {
          refresh();
          const seat = ev.seat;
          if (local(seat)) await this.own(narrate(ev, st, this.viewer), 500);
          else {
            const what = ev.type === "rest" ? "rested" : ev.type === "meditate" ? "meditated" : `${{ parttime: "took a part-time job", sidegig: "did odd jobs", evening: "took an evening class" }[ev.card] || ACTIVITIES[ev.card]?.title || "kept busy"}`;
            this.line(seat, "pa", icon(ev.type === "rest" ? "zz" : ev.type === "meditate" ? "lotus" : "people"), what);
            await this.wait(PACE.action * 0.6);
          }
          break;
        }
        case "sink_add": {
          const m = narrate(ev, st, this.viewer);
          if (m) { this.log(m.text); if (stage.panels[ev.seat]) this.line(ev.seat, "bad", `New cost: ${ev.sink.label}${ev.sink.amount ? `, ${ev.sink.amount} Money` : ""}`); refresh(); if (ev.sink.src !== "condition") await tip("sink"); }
          break;
        }
        case "sink_remove": case "sink_off": { const m = narrate(ev, st, this.viewer); if (m) this.log(m.text); break; }
        case "backstory": {
          // every chapter that opens in this step, in one popup
          if (shownStories.has(i)) break;
          const all = []; events.forEach((e, k) => { if (e.type === "backstory") { all.push(e); shownStories.add(k); } });
          refresh(); await showBackstory(st, all, this.viewer); break;
        }
        case "bond": case "rehired": case "condition_end": case "grief_end": case "cover": {
          const m = narrate(ev, st, this.viewer);
          if (m) { this.log(m.text); if (ev.type === "cover") shorts.push({ cover: true, from: ev.from, to: ev.to }); }
          break;
        }
        case "turn_end": {
          const s = st.seats[ev.seat];
          if (!local(ev.seat) && turnT[ev.seat]) { const spent = (Date.now() - turnT[ev.seat]) * this.speed; await this.wait(PACE.npcTurn - spent); }
          if (!local(ev.seat)) stage.setActor(-1);
          void s;
          break;
        }
        case "round_end": {
          this.phaseT0 = 0;
          stage.clearMessage(); stage.setActor(-1); refresh();
          hud.holdRound = ev.round; refresh();   // the state is already in the next round; the line stays on the round that ends
          hud.title(`Round ${ev.round} ends`, "Everyone pays their costs");
          this.bar.waiting("End of round");
          shorts = [];
          summary = stage.feedNote(el("span", {}, el("b", {}, `Round ${ev.round} ends. `), "Everyone pays their costs."));
          await this.wait(PACE.roundEnd);
          break;
        }
        case "needs": {
          const paid = {}; for (const [k, v] of Object.entries(ev.paid)) if (v) paid[k] = -v;
          stage.float(ev.seat, paid);
          if (ev.missing > 0) shorts.push({ seat: ev.seat, missing: ev.missing });
          break;
        }
        case "challenge_end": { endedId = ev.id; if (summary) summary.append(el("span", { class: "good" }, ` The ${CHALLENGES[ev.id].title} passed.`)); break; }
        case "recover": { refresh(); await showRecover(endedId, shown); break; }
        case "round_start": {
          refresh();
          const miss = shorts.filter((x) => !x.cover);
          if (summary) {
            if (miss.length) { audio.play("error", .35); summary.append(el("span", { class: "bad" }, ` ${miss.map((x) => `${N.S(x.seat)}: −${x.missing} Health`).join(" · ")}.`)); }
            const covers = shorts.filter((x) => x.cover);
            if (covers.length) summary.append(el("span", { class: "good" }, ` ${list([...new Set(covers.map((c) => `${N.S(c.from)} covered ${N.o(c.to)}`))])}.`));
          }
          if (miss.length) this.log(`${list(miss.map((x) => N.S(x.seat)))} came up short.`);
          await this.wait(miss.length ? PACE.shorts : PACE.calm);
          summary = null;
          hud.holdRound = 0; refresh();   // the round end has played: the line moves to the new round
          break;
        }
        case "challenge": {
          refresh();
          this.log(narrate(ev, st, this.viewer).text);
          await showChallenge(ev, shown);
          await tip("challenge");
          break;
        }
        case "freeze": {
          refresh(); talk.close();
          this.log(narrate(ev, st, this.viewer).text);
          await showFreeze(st, st.seats[ev.seat], this.viewer);
          await tip("freeze");
          break;
        }
        case "game_over": { hud.holdRound = 0; talk.close(); await this.wait(400); break; }
        default: break;
      }
    }
    stage.update(st); hud.update(st, this.viewer);
  }
}
export { supportVerb, MOT };
