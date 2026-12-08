// Top of the sheet: whose turn (left), the winter calendar (right), then your own status strip, which stays on screen in
// every view, dialogs included: portrait and mood, your four resources, what this round costs you
// item by item, when your salary comes.
import { $, el, icon, charSrc, face, RES_ICON, RES_LABEL } from "./dom.js";
import { RULES, CHALLENGES, CONDITIONS } from "../engine/rules.js";
import { needsFor, shortfall, salaryOf, isGrieving, isDrained, sinkDue, moodOf, roundsOf } from "../engine/state.js";
import { shortText } from "./stage.js";
import { sideLog } from "./log.js";

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const challengeRounds = (state) => state.challengeRounds || RULES.challengeRounds;
export const inChallenge = (state, r) => challengeRounds(state).some((c) => r >= c && r < c + RULES.challengeLength);

export class Hud {
  constructor() { this.viewer = 0; addEventListener("resize", () => this.place()); addEventListener("ft-layout", () => requestAnimationFrame(() => this.place())); }
  title(main, small = "") { $("#turn-title b").textContent = main; $("#turn-title small").textContent = small; }
  // dialogs open below the strip, so it stays readable while you decide (css: body.ingame .modal-bg)
  // (a phone on its side: dialogs open beside the strip, over the stage column: --stage-left)
  place() {
    const m = $("#me"); if (!m || m.offsetParent === null) return;
    const ds = document.documentElement.style;
    ds.setProperty("--strip-bottom", `${Math.ceil(m.getBoundingClientRect().bottom)}px`);
    const st = $("#stage"); if (st) ds.setProperty("--stage-left", `${Math.floor(st.getBoundingClientRect().left)}px`);
  }
  update(state, viewer = this.viewer) {
    this.viewer = viewer; this.state = state;
    const R = roundsOf(state);
    // calendar: past grey, now blue, challenge rounds round, the last one a star
    const track = $("#track"); track.innerHTML = "";
    for (let r = 1; r < R; r++) track.append(el("i", { class: `${r < state.round ? "done" : r === state.round ? "now" : ""} ${inChallenge(state, r) ? "ch" : ""} ${challengeRounds(state).includes(r) ? "gap" : ""}`, title: `Round ${r}${inChallenge(state, r) ? " (challenge)" : ""}` }));
    track.append(el("span", { class: `end ${state.round >= R ? "now" : ""}`, title: `Round ${R}: the end of winter` }, icon("star")));
    const sub = $("#hud-sub"); sub.classList.toggle("storm", !!state.challenge);
    queueMicrotask(() => (sub.title = sub.textContent));   // the line can be cut short on a phone: tap or hover shows all of it
    const total = state.challengesTotal ?? challengeRounds(state).length;
    const n = Math.min(this.holdRound || state.round, R);   // holdRound (player.js): the round that is ending stays on the line while its round end plays
    if (state.challenge) sub.textContent = `Round ${n} of ${R} · Challenge ${(state.challengesDone || 0) + 1} of ${total}: ${CHALLENGES[state.challenge.id].title}, ${plural(state.challenge.left, "round")} left`;
    else { const next = challengeRounds(state).find((c) => c > state.round); sub.textContent = `Round ${n} of ${R}${next ? ` · ${total > 1 ? `Challenge ${(state.challengesDone || 0) + 1} of ${total}` : "Challenge"} in round ${next}` : ""}`; }
    const me = state.seats[viewer]; if (!me) return;
    const solo = state.seats.filter((s) => s.human).length === 1;
    const mood = moodOf(state, me);
    $("#me-who").innerHTML = "";
    $("#me-who").append(el("img", { src: charSrc(me.animal, mood), alt: "" }), face(mood, "face mface"), el("b", {}, solo ? "You" : me.name));
    const sf = shortfall(state, me); const need = needsFor(state, me);
    const stats = $("#stats"); stats.innerHTML = "";
    for (const k of ["health", "time", "money", "ability"]) {
      const low = k === "health" ? me.res.health <= 5 : !!sf[k];
      stats.append(el("div", { class: `stat ${low ? "low" : ""}`, "data-k": k, title: TIP[k] }, icon(RES_ICON[k]), el("span", { class: "lab" }, RES_LABEL[k]), el("span", { class: "num" }, me.res[k])));
    }
    // what this round costs, item by item
    const costs = $("#costs"); costs.innerHTML = "";
    if (me.frozen) costs.append(el("span", { class: "tagc bad" }, icon("snow"), "Frozen. A neighbor can bring you back."));
    else {
      const items = [];
      for (const k of me.sinks || []) {
        const due = sinkDue(k);
        if (k.off > 0) items.push(el("span", { class: "sink off", title: `No ${k.label} for ${plural(k.off, "more round")}` }, `${k.label} 0`));
        else if (k.covered > 0 && due === 0) items.push(el("span", { class: "sink paid", title: "A neighbor paid this for you this round" }, `${k.label} paid`));
        else if (k.amount > 0 || k.cond) items.push(el("span", { class: `sink ${k.src === "challenge" ? "ch" : ""}`, title: k.covered ? `${k.covered} of it paid by a neighbor` : "" }, `${k.label} ${k.cond && !k.amount ? "bill" : due}`));
      }
      costs.append(el("span", { class: "cl" }, "This round:"), ...items.flatMap((x, i) => (i ? [el("span", { class: "dot" }, "+"), x] : [x])),
        el("span", { class: "tot" }, `= ${need.money} Money · ${need.ability} ${RES_LABEL.ability}`));
    }
    const tags = $("#tags"); tags.innerHTML = "";
    const tag = (cls, ic, text, title = "") => tags.append(el("span", { class: `tagc ${cls}`, title }, ic ? icon(ic) : null, text));
    if (!me.frozen) {
      if (Object.keys(sf).length) tag("bad", "warn", `Short ${shortText(sf)}: −${Object.values(sf).reduce((a, v) => a + v, 0)} Health at the round's end`);
      if (me.laidOff > 0) tag("bad", "money", `Laid off: no salary for ${plural(me.laidOff, "round")}`);
      const sal = salaryOf(me);
      tag("plain", "money", `${sal ? `Salary +${sal}` : "No salary"}${RULES.timePerTurn ? `, Time +${RULES.timePerTurn}` : ""} when each round starts${state.round < R ? ` (next: round ${state.round + 1})` : ""}`);
      if (isDrained(state, me)) tag("bad", "ability", `Drained: ${RES_LABEL.ability} below ${need.ability}, help you give is halved`, DRAINED);
      if (isGrieving(me)) tag("", "cloud", `Grieving: −${RULES.grief.abilityPerRound} ${RES_LABEL.ability} a round (${me.grief.left} left)`);
      if (me.condition) tag("", "health", `${CONDITIONS[me.condition.id].tag}: −1 Health a round (${me.condition.left} left)`);
    }
    sideLog(state, viewer);
    this.place();
  }
}
export const DRAINED = `Drained: your ${RES_LABEL.ability} is below what a round costs. The ${RES_LABEL.ability} you give others through talks, meals and gifts is halved until you are back above it.`;
const TIP = {
  health: "Health. Each unit of a round's cost you can't pay takes 1 Health. At 0 you freeze.",
  time: `Time. You get ${RULES.timePerTurn} more every round. Spent on talks, meals, repairs, meditation and activities.`,
  money: "Money. Pays your round's costs (the items next to it) and the help you give.",
  ability: `${RES_LABEL.ability}: your drive to get through the day. Every round costs some. Talks, meals, gifts, get-togethers and Rest refill it. Below the round's cost you are drained and the help you give is halved.`,
};
