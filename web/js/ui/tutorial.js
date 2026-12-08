// Guided first round, played inside a real Short game. Four steps, one control at a time, Skip always visible:
//   1 your status and what the round costs (after the Event card you were just dealt)
//   2 one support action (Help a neighbor who is short)   3 one talk (Listen, pick by pick)
//   4 the turn ends by itself after two actions; the neighbors' panels follow
// Two actions end a turn by themselves, so step 4 explains that (and End turn for stopping early) instead of asking for a
// click on End turn. After the walkthrough, contextual tips (tips.js) explain each mechanic the first time it shows up.
import { el, $ } from "./dom.js";
import { RULES, RES_NAME } from "../engine/rules.js";
import { cardById } from "../engine/cards.js";
import { needsFor } from "../engine/state.js";
import { markTip } from "./tips.js";

const T = 4; const MOT = RES_NAME.ability;
export class Tutorial {
  constructor(game) { this.g = game; this.step = 0; this.active = true; this.root = $("#coach"); this.done = false; this.skipEl = null; this.skipButton(); }
  // The scripted game: the human gets a good card first; one neighbor (no salary) starts the winter short on Money.
  prepare(state) {
    const me = state.seats.find((s) => s.human);
    const good = me.deck.find((id) => { const c = cardById(me.archetype, id); return c.type === "positive" && !c.salary && !c.addSink; }) || me.deck[0];
    me.deck = [good, ...me.deck.filter((id) => id !== good)];
    this.me = me.idx;
    // targets among the other seats (townsfolk first; with 3-4 people at the screen, other people)
    const others = state.seats.filter((s) => s.idx !== me.idx).sort((a, b) => (a.human - b.human) || (a.baseSalary - b.baseSalary));
    this.short = others[0].idx;
    this.talkTo = (others.find((o) => o.idx !== this.short) || others[0]).idx;
    const sh = state.seats[this.short];
    sh.res.money = Math.max(0, needsFor(state, sh).money - 2);   // two short for this round: the red tag shows on their card
  }
  aiOverride() { return null; }
  show({ target, title, text, step, next = null, onNext = null }) {
    const root = this.root; root.hidden = false; root.innerHTML = ""; root.dataset.target = typeof target === "string" ? target : "";
    const hole = el("div", { class: "hole" }); const say = el("div", { class: "say", "data-step": step });
    root.append(hole, say);
    this.skipButton();
    say.append(el("h3", {}, title), el("p", {}, text), el("div", { class: "foot" }, el("span", { class: "step" }, `${step} of ${T}`), next ? el("button", { class: "btn primary small", id: "coach-next", onclick: () => onNext && onNext() }, next) : el("span", { class: "step" }, "↑ your move")));
    const place = () => {
      const t = typeof target === "string" ? document.querySelector(target) : target;
      const vw = innerWidth, vh = innerHeight;
      if (!t) { hole.style.display = "none"; say.style.left = "50%"; say.style.top = "50%"; say.style.transform = "translate(-50%,-50%)"; return; }
      const r = t.getBoundingClientRect(); const pad = 6;
      hole.style.display = ""; hole.style.left = (r.left - pad) + "px"; hole.style.top = (r.top - pad) + "px"; hole.style.width = (r.width + pad * 2) + "px"; hole.style.height = (r.height + pad * 2) + "px";
      say.style.transform = "";
      const sw = Math.min(26 * parseFloat(getComputedStyle(document.documentElement).fontSize), vw * .92), sh = say.offsetHeight || 160;
      let left = Math.max(8, Math.min(vw - sw - 8, r.left + r.width / 2 - sw / 2));
      let top = r.bottom + 14;
      if (top + sh > vh - 8) { top = r.top - sh - 14; }
      if (top < 8) top = Math.max(8, Math.min(vh - sh - 8, r.bottom + 14));
      // neither below nor above fits (a phone on its side): beside the target, else as low as it goes
      if (top < r.bottom && top + sh > r.top) {
        const clampTop = Math.max(8, Math.min(vh - sh - 8, r.top));
        if (r.right + 14 + sw <= vw - 8) { left = r.right + 14; top = clampTop; }
        else if (r.left - 14 - sw >= 8) { left = r.left - 14 - sw; top = clampTop; }
        else top = Math.max(8, vh - sh - 8);
      }
      say.style.left = left + "px"; say.style.top = top + "px";
    };
    place(); if (this._place) { removeEventListener("resize", this._place); removeEventListener("ft-layout", this._place); } this._place = place; addEventListener("resize", place); addEventListener("ft-layout", place);
    requestAnimationFrame(place);
  }
  // Skip stays on screen for the whole walkthrough, above dialogs and tips
  skipButton() {
    if (this.skipEl || !this.active) return;
    this.skipEl = el("button", { class: "btn small skip", id: "coach-skip", onclick: () => this.skip() }, "Skip tutorial");
    document.body.append(this.skipEl);
  }
  dropSkip() { if (this.skipEl) { this.skipEl.remove(); this.skipEl = null; } }
  hide() { this.root.hidden = true; this.root.innerHTML = ""; if (this._place) { removeEventListener("resize", this._place); removeEventListener("ft-layout", this._place); } }
  skip() { this.active = false; this.hide(); this.dropSkip(); const r = this._cardResolve; this._cardResolve = null; if (r) r(); this.g.onTutorialEnd && this.g.onTutorialEnd(false); }
  async finish() { this.active = false; this.hide(); this.dropSkip(); this.done = true; this.g.onTutorialEnd && this.g.onTutorialEnd(true); }
  card(target, title, text, step, next = "Next") { return new Promise((r) => { this._cardResolve = r; this.show({ target, title, text, step, next, onNext: () => { this._cardResolve = null; this.hide(); r(); } }); }); }
  // Called before the human acts; returns {limit, preset} for the action bar.
  async beforeHuman(state, idx) {
    if (!this.active || idx !== this.me || state.seats[idx].talk) return {};
    const s = state.seats[this.short], t = state.seats[this.talkTo];
    if (this.step === 0) {
      await this.card("#me", "Your status", `Every turn opens with a free Event card: that was yours. Health keeps you standing. Time, Money and ${MOT} are what you spend. Each round you pay the Money costs listed here and ${needsFor(state, state.seats[idx]).ability} ${MOT}. Each unit you can't pay costs 1 Health, and at 0 you freeze. Your salary and +${RULES.timePerTurn} Time arrive when a round starts. This strip stays on screen, even in dialogs.`, 1);
      if (!this.active) return {};
      this.step = 3;
      this.show({ target: "#actions .act.help", title: `Help ${s.name}`, text: `${s.name} is short of Money this round (the red tag on their card). Their card lists what their Money goes to. Buy their groceries, treat them to a meal, or help another way. Each choice shows what you pay and what they get.`, step: 2 });
      return { limit: ["support"], preset: { support: { to: this.short, lockTo: true } } };
    }
    if (this.step === 3) {
      this.step = 4;
      this.show({ target: "#actions .act.listen", title: `Sit with ${t.name}`, text: `Listen costs ${RULES.listen.listener.time} Time: ${t.name} says three things and you pick an answer to each. One answer fits each moment best. If two of your three fit, the talk lands and ${t.name} gets more ${MOT}.`, step: 3 });
      return { limit: ["talk"], preset: { listen: { to: this.talkTo } } };
    }
    return {};
  }
  afterHuman() { this.hide(); }
  async afterPlay(state, idx) {
    if (!this.active || idx !== this.me) return;
    const seat = state.seats[idx];
    if (this.step === 4 && seat.ended && !seat.talk) {
      await this.card("#stage", "Your turn is done", `Two actions and your turn ends by itself (End turn stops early). Now the neighbors take theirs: each gets a small panel with their card and what they did, and it moves on by itself. Tap to skip. From here on, a tip pops up the first time something new happens. The town wins together if all four get through every round of the winter.`, 4, "Let's go");
      if (this.active) { markTip("neighbors"); await this.finish(); }
    }
  }
}
