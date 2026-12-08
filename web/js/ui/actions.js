// Bottom of the sheet: the three big action cards (Help, Listen, Activities), how many actions are left, a prominent End turn,
// and the smaller Rest / Meditate / Bring back / Fix-your-own buttons. Help opens the support actions;
// during a talk the bar hands over to the talk dialog (talk.js). On someone else's turn the cards stay visible but greyed,
// under a banner with the speed switch (Normal / Fast, explained on hover and in the rules).
import { el, icon } from "./dom.js";
import { audio } from "./audio.js";
import { store } from "./store.js";
import { RULES, CONDITIONS, RES_NAME } from "../engine/rules.js";
import { legalActions, actionsLeft, shortfall, isGrieving } from "../engine/state.js";
import { supportDialog, listenPicker, activityDialog, reviveDialog, neighborMenu } from "./dialogs.js";
import { talk } from "./talk.js";
import { shortText } from "./stage.js";

const G = RULES.rest.gain; const MOT = RES_NAME.ability;
export const SPEEDS = { 1: "Normal", 3: "Fast" };
export const SPEED_HELP = "Normal: each neighbor's panel stays up about 1.5 s. Fast: about 0.5 s. Tap a panel to skip ahead. Popups that matter always wait for you.";
export class ActionBar {
  constructor(root, stage) {
    this.root = root; this.stage = stage; this.speed = store.get("speed", 1) === 3 ? 3 : 1; this.onSpeed = null; this._finish = null; this.busy = false;

  }
  clear() { this.root.innerHTML = ""; this.stage.setPickable(null); }
  cancel() { if (this._finish) this._finish(null); }
  act(cls, ic, title, small, { hot = false, disabled = false, why = null, onclick = null } = {}) {
    return el("button", { class: `act ${cls} ${hot ? "hot" : ""}`, disabled, onclick }, icon(ic), el("b", {}, title), el("small", {}, why || small));
  }
  sact(cls, ic, title, small, { disabled = false, onclick = null, tip = "" } = {}) {
    return el("button", { class: `sact ${cls}`, disabled, onclick, title: tip || "" }, icon(ic), el("span", {}, title), small ? el("small", {}, small) : null);
  }
  speedButton() {
    const ff = el("button", { class: "ff", id: "speed", title: SPEED_HELP }, `Speed: ${SPEEDS[this.speed] || (this.speed > 1 ? "Fast" : "Normal")}`);
    ff.onclick = (e) => { e.stopPropagation(); this.speed = this.speed === 1 ? 3 : 1; store.set("speed", this.speed); ff.textContent = `Speed: ${SPEEDS[this.speed] || (this.speed > 1 ? "Fast" : "Normal")}`; audio.play("click"); this.onSpeed && this.onSpeed(this.speed); };
    return ff;
  }
  // someone else's turn (or the end of a round)
  waiting(text) {
    this.stage.setPickable(null);
    this.root.innerHTML = "";
    this.root.append(
      el("div", { class: "cards off" }, this.act("help", "gift", "Help", "Meals, groceries, bills…", { disabled: true }), this.act("listen", "ear", "Listen", "Sit with a neighbor", { disabled: true }), this.act("more", "people", "Activities", "Get-togethers, odd jobs", { disabled: true })),
      el("div", { class: "side off" }, this.sact("rest", "zz", "Rest", null, { disabled: true }), this.sact("meditate", "lotus", "Meditate", null, { disabled: true }), this.sact("end", "star", "End turn", null, { disabled: true })),
      el("div", { class: "turn-banner" }, el("span", {}, text), this.speedButton()));
  }
  // your turn: resolves with an engine action, {type:"end"} for End turn, or null if cancelled (tutorial skipped, online update)
  ask(state, idx, { limit = null, preset = {} } = {}) {
    const seat = state.seats[idx];
    // a talk in progress: only its next line can be chosen (talk.js)
    if (seat.talk) {
      this.stage.setPickable(null);
      this.waiting("Talking"); this.root.querySelector(".turn-banner span").textContent = `Sitting with ${state.seats[seat.talk.to].name}`;
      return new Promise((resolve) => {
        const finish = (a) => { if (this._finish !== finish) return; this._finish = null; if (!a) talk.abort(); resolve(a); };
        this._finish = finish;
        talk.ask(state, idx).then((a) => finish(a));
      });
    }
    return new Promise((resolve) => {
      const legal = legalActions(state, idx); const left = actionsLeft(state, idx);
      const allowed = (t) => !limit || limit.includes(t);
      const L = (t) => legal.find((l) => l.type === t) || { ok: false, why: "Not now." };
      const finish = (a) => { if (this._finish !== finish) return; this._finish = null; this.stage.setPickable(null); this.stage.onPick = null; for (const b of this.root.querySelectorAll("button")) b.disabled = true; resolve(a); };
      this._finish = finish;
      const via = async (fn) => { if (this.busy) return; this.busy = true; audio.play("click"); let a = null; try { a = await fn(); } finally { this.busy = false; } if (a) finish(a); };
      const others = state.seats.filter((s) => s !== seat && !s.frozen);
      const short = others.filter((s) => shortfall(state, s).money);
      const sick = others.filter((s) => s.condition);
      const broken = others.filter((s) => (s.sinks || []).some((k) => k.kind === "repair"));
      const sad = others.filter((s) => isGrieving(s));
      const supports = legal.filter((l) => l.type === "support");
      const canHelp = supports.some((l) => l.ok && l.to.some((t) => t !== idx));
      const listen = L("listen"), rest = L("rest"), med = L("meditate");
      const helpWhy = short.length ? `${short[0].name} is short ${shortText({ money: shortfall(state, short[0]).money })}` : sick.length ? `${sick[0].name}: ${CONDITIONS[sick[0].condition.id].tag.toLowerCase()}, a bill to pay` : broken.length ? `${broken[0].name}: something to fix` : "Meals, groceries, bills, rides, repairs, gifts";
      const cards = el("div", { class: "cards" },
        this.act("help", "gift", "Help", helpWhy,
          { hot: canHelp && (short.length || sick.length) > 0, disabled: !canHelp || !allowed("support"), why: canHelp ? null : (supports.find((l) => !l.ok)?.why || "Nothing you can pay for right now."), onclick: () => via(() => supportDialog(state, seat, { ...(preset.support || {}) })) }),
        this.act("listen", "ear", "Listen", sad.length ? `${sad[0].name} is grieving` : `Sit with a neighbor · ${RULES.listen.listener.time} Time`,
          { hot: listen.ok && sad.length > 0, disabled: !listen.ok || !allowed("talk"), why: listen.ok ? null : listen.why, onclick: () => via(() => (preset.listen?.to !== undefined ? Promise.resolve({ type: "talk", to: preset.listen.to }) : listenPicker(state, seat))) }),
        this.act("more", "people", "Activities", "Get-togethers, odd jobs",
          { disabled: !legal.some((l) => (l.type === "community" || l.type === "activity") && l.ok) || (!allowed("community") && !allowed("activity")), why: legal.some((l) => (l.type === "community" || l.type === "activity") && l.ok) ? null : "Nothing you can pay for right now.", onclick: () => via(() => activityDialog(state, seat, { limit })) }));
      const side = el("div", { class: "side" });
      for (const r of legal.filter((l) => l.type === "revive")) {
        const t = state.seats[r.to];
        side.append(this.sact("revive urgent", "fire", `Bring ${t.name} back`, r.ok ? `half your Health and ${MOT}` : r.why, { disabled: !r.ok || !allowed("revive"), onclick: () => via(() => reviveDialog(state, seat, r.to)) }));
      }
      const selfFix = supports.find((l) => l.kind === "fix" && l.ok && l.plans[idx]);
      if (selfFix) { const p = selfFix.plans[idx]; const k = seat.sinks.find((x) => x.id === p.sink); side.append(this.sact("fixself", "wrench", `Fix your ${k ? k.label.replace(/\s*\(.*\)$/, "") : "repair"}`, `${p.cost.time} Time, ${p.cost.money} Money: gone for good`, { disabled: !allowed("support"), onclick: () => { audio.play("confirm"); finish({ type: "support", kind: "fix", to: idx }); } })); }
      side.append(
        this.sact("rest", "zz", "Rest", rest.ok ? `+${G.time} Time +${G.ability} ${MOT} +${G.health} Health` : rest.why, { disabled: !rest.ok || !allowed("rest"), onclick: () => { audio.play("confirm"); finish({ type: "rest" }); } }),
        this.sact("meditate", "lotus", "Meditate", med.ok ? `${med.cost} Time for +${RULES.meditation.health} Health` : med.why, { disabled: !med.ok || !allowed("meditate"), onclick: () => { audio.play("confirm"); finish({ type: "meditate" }); } }));
      const pips = el("span", { class: "pips", "aria-label": `${left} actions left` }, ...Array.from({ length: RULES.actionsPerTurn }, (_, i) => el("i", { class: i < left ? "on" : "" })));
      const endBox = el("div", { class: "endbox" }, el("div", { class: "left-count" }, pips, el("span", {}, `${left} action${left === 1 ? "" : "s"} left`)),
        el("button", { class: "btn endturn", id: "end-turn", disabled: !allowed("end"), onclick: () => { audio.play("click"); finish({ type: "end" }); } }, "End turn", el("small", {}, left < RULES.actionsPerTurn ? "done for this round" : "skip the rest")));
      this.root.innerHTML = ""; this.root.append(el("div", { class: "barrow" }, cards, endBox), side);
      // tap a neighbor on the stage to help them directly
      this.stage.onPick = (i) => via(() => neighborMenu(state, seat, i, { limit }));
      this.stage.setPickable(state.seats.filter((s) => s !== seat).map((s) => s.idx));
    });
  }
}
