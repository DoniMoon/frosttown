// Human-seat bot ladder. Each bot is policy(state, idx) -> action | {type:"end"}, called
// once per action. Bots see only what a player sees: the board, never deck order or the RNG.
//   L0 random clicks · L1 first-timer · L2 decent · L3 = L2 (the same policy under a second
//   name, used by the tools) · L4 rollouts (l4.mjs)
import { ARCHETYPES } from "../../web/js/engine/rules.js";
import { legalActions, isGrieving, awaitingSeats, act, endTurn, EngineError } from "../../web/js/engine/state.js";
import { makeRng } from "../../web/js/engine/rng.js";
import { dueShort, plan } from "../../web/js/engine/ai.js";

export const botRng = (state, idx, salt = 0) => makeRng(((state.seed * 2654435761) ^ (state.turnCount * 40503 + idx * 977 + salt * 7 + state.round * 7919)) >>> 0);
// listening lines: option 0 of every step is the textbook line; a bot picks it with probability `acc` per step
export const lines = (rng, acc) => [0, 1, 2].map(() => (rng.next() < acc ? 0 : 1 + rng.int(2)));
const okList = (state, idx) => legalActions(state, idx).filter((l) => l.ok);
const has = (legal, type, pred = () => true) => legal.some((l) => l.type === type && pred(l));
const others = (state, idx) => state.seats.filter((s) => s.idx !== idx);

// One round of human turns (the harness for every tool): each waiting human acts until it ends.
// An illegal action ends that seat's turn (counted in `stats.passes` when given).
export function humanTurns(state, policy, stats = null) {
  for (const i of awaitingSeats(state)) {
    for (let k = 0; k < 8 && !state.seats[i].ended && state.phase === "play"; k++) {
      const a = policy(state, i);
      if (!a || a.type === "end") { endTurn(state, i); break; }
      try { act(state, i, a); } catch (e) { if (!(e instanceof EngineError)) throw e; if (stats) stats.passes = (stats.passes || 0) + 1; endTurn(state, i); }
    }
  }
}

// ---- L0: a random legal action (each target of a support / Listen, each activity card, End turn is one option).
export function makeL0({ byType = false } = {}) {
  return function L0(state, idx) {
    const rng = botRng(state, idx, 1);
    const groups = new Map();
    for (const l of okList(state, idx)) {
      const opts = groups.get(l.type) || [];
      if (l.type === "support") for (const to of l.to) opts.push({ type: l.type, kind: l.kind, to });
      else if (l.type === "listen") for (const to of l.to) opts.push({ type: l.type, to });
      else if (l.type === "activity" || l.type === "community") opts.push({ type: l.type, card: l.card });
      else if (l.type === "revive") opts.push({ type: l.type, to: l.to });
      else opts.push({ type: l.type });
      groups.set(l.type, opts);
    }
    groups.set("end", [{ type: "end" }]);
    const a = { ...(byType ? rng.pick(rng.pick([...groups.values()])) : rng.pick([...groups.values()].flat())) };
    if (a.type === "listen") a.choices = lines(rng, 1 / 3);
    return a;
  };
}
export const L0 = makeL0();

// ---- L1: a first-timer who has just done the tutorial. Brings back a frozen neighbor when the game shows it, rests or
// meditates when hurting. With probability `glow` it follows the highlight: a grieving neighbor gets a talk (each line the
// textbook one at 50%), a neighbor who is short gets the friendly help a newcomer reaches for (a meal, else a gift, else the
// first help the dialog offers for them). Half the time (selfFix) it also answers its own red "short" tag: an odd job when short
// of Money, an evening class when short of Motivation (without it the first-timer Elder never earns and loses about 43 Health
// to needs in a Long game with 13 Time unused).
export function makeL1({ glow = 0.4, talk = 0, meditate = true, selfFix = 0.5 } = {}) {
  const pol = function L1(state, idx) {
    const seat = state.seats[idx];
    const legal = okList(state, idx);
    const rev = legal.find((l) => l.type === "revive");
    if (rev) return { type: "revive", to: rev.to };
    if (seat.res.health <= 5 || Object.keys(dueShort(state, seat)).length) {
      if (has(legal, "rest")) return { type: "rest" };
      if (seat.res.health <= 5 && has(legal, "meditate")) return { type: "meditate" };
    }
    const rng = botRng(state, idx, 4);
    if (rng.next() < glow) {
      const os = others(state, idx).filter((o) => !o.frozen);
      const grieving = os.find((o) => isGrieving(o));
      if (grieving && has(legal, "listen")) return { type: "listen", to: grieving.idx, choices: lines(rng, 0.5) };
      const short = os.find((o) => Object.keys(dueShort(state, o)).length);
      if (short) {
        for (const kind of ["meal", "gift"]) if (has(legal, "support", (l) => l.kind === kind && l.to.includes(short.idx))) return { type: "support", kind, to: short.idx };
        const l = legal.find((x) => x.type === "support" && x.to.includes(short.idx) && x.kind !== "fix");
        if (l) return { type: "support", kind: l.kind, to: short.idx };
      }
    }
    // the tutorial's talk: now and then a chat with somebody who looks low (lines at 50%)
    if (talk && rng.next() < talk && has(legal, "listen")) {
      const os = others(state, idx).filter((o) => !o.frozen).sort((a, b) => a.res.ability - b.res.ability);
      if (os.length) return { type: "listen", to: os[0].idx, choices: lines(rng, 0.5) };
    }
    if (selfFix && rng.next() < selfFix) {   // their own red tag (sometimes): short Money -> an odd job; short Motivation -> a class
      const mine = dueShort(state, seat);
      if (mine.money && has(legal, "activity", (l) => l.card === "sidegig")) return { type: "activity", card: "sidegig" };
      if (mine.ability && has(legal, "activity", (l) => l.card === "evening")) return { type: "activity", card: "evening" };
    }
    if (meditate && seat.res.health < ARCHETYPES[seat.archetype].base.health && seat.res.time >= 2 && has(legal, "meditate")) return { type: "meditate" };
    return { type: "end" };
  };
  return pol;
}
export const L1 = makeL1();

// Draws the Event card when the policy's pick is not legal and a draw is. With RULES.dealtCard on (the default) "draw" is
// never a chosen action, so it changes nothing.
export function cardFirst(policy) {
  const p = (state, idx) => {
    const a = policy(state, idx);
    if (!a || a.type === "end" || a.type === "draw" || a.type === "revive") return a;
    const legal = okList(state, idx);
    if (!legal.some((l) => l.type === a.type) && legal.some((l) => l.type === "draw")) return { type: "draw" };
    return a;
  };
  return p;
}

// ---- L2 / L3: the townsfolk's plan (ai.js plan()) with no reluctance. It reads the round end (who will lose Health and
// by how much), saves itself, helps where it is decisive with the support that pays what the neighbor is short of, keeps a
// reserve, rests, invests early, hosts get-togethers, turns spare Time into Health late; in a talk it says the fitting lines.
// opts: selfish (never helps), acc (< 1: misses lines), noDraw.
export function makeL3(opts = {}) {
  return function L3(state, idx) {
    const cfg = { helps: !opts.selfish, noDraw: opts.noDraw };
    if (opts.acc !== undefined && opts.acc < 1) { const rng = botRng(state, idx, 3); cfg.lines = () => lines(rng, opts.acc); }
    return plan(state, idx, cfg);
  };
}
export const L2 = makeL3();
export const L3 = L2;
export const L3selfish = makeL3({ selfish: true });
export const L3nodraw = makeL3({ noDraw: true });

// ---- single-action spam policies: always X when legal, else end ----
export function spam(kind) {
  return function (state, idx) {
    const legal = okList(state, idx);
    const os = others(state, idx).filter((s) => !s.frozen);
    const [type, card] = kind.split(":");
    if (type === "end") return { type: "end" };
    if (type === "rest" || type === "meditate") return has(legal, type) ? { type } : { type: "end" };
    if (type === "activity" || type === "community") return has(legal, type, (l) => l.card === card) ? { type, card } : { type: "end" };
    if (type === "listen" && has(legal, "listen")) { const o = os.sort((a, b) => a.res.ability - b.res.ability)[0]; return { type, to: o.idx, choices: [0, 0, 0] }; }
    if (type === "support") { const l = legal.find((x) => x.type === "support" && x.kind === card); if (l) { const o = os.filter((x) => l.to.includes(x.idx)).sort((a, b) => a.res.money - b.res.money)[0] || state.seats[l.to[0]]; return { type, kind: card, to: o.idx }; } }
    return { type: "end" };
  };
}
export const SPAMS = ["end", "rest", "meditate", "listen", "support:gift", "support:meal", "support:groceries", "support:bill", "support:ride",
  "activity:parttime", "activity:sidegig", "activity:evening", "community:picnic", "community:movie", "community:sports", "community:climb", "community:yoga"];

// A policy by name (balance.mjs, diag, timeidle). `L1{"glow":0.6}` style JSON options.
export async function policyByName(name, L4opts = {}) {
  const base = name;
  let p;
  if (base === "L0") p = L0; else if (base === "L1") p = L1; else if (base === "L2") p = L2; else if (base === "L3") p = L3;
  else if (base === "L3s") p = L3selfish; else if (base === "L3nd") p = L3nodraw;
  else if (base === "L4") p = (await import("./l4.mjs")).makeL4(L4opts);
  else if (base.startsWith("L1{")) p = makeL1(JSON.parse(base.slice(2)));
  else if (base.startsWith("L0{")) p = makeL0(JSON.parse(base.slice(2)));
  else if (base.startsWith("L3{")) p = makeL3(JSON.parse(base.slice(2)));
  else if (base === "L3nocare") p = (s, i) => { const a = L3(s, i); return a && (a.type === "rest" || a.type === "meditate") ? { type: "end" } : a; };   // Health ablation
  else if (base.startsWith("spam:")) p = spam(base.slice(5));
  else throw new Error("policy " + name);
  return p;
}
