// L4: the strong human-seat bot. For each candidate action it plays the winter out on copies of the game and keeps the
// action with the best mean final score. No peeking: every copy re-deals what a player cannot know — each seat's
// remaining Event cards (sorted, then shuffled), the order of the coming challenges, the shuffle RNG and the seed the
// townsfolk's coin flips come from. All candidates share the same re-deals (common random numbers).
// In the playouts the humans play L3 and the townsfolk play aiDecide. L3's own choice is always a candidate and wins ties.
import { advance, act, endTurn, awaitingSeats, legalActions, needsFor, isGrieving, EngineError } from "../../web/js/engine/state.js";
import { aiDecide, dueShort, talkChoices } from "../../web/js/engine/ai.js";
import { scoreOf } from "../../web/js/engine/score.js";
import { makeRng } from "../../web/js/engine/rng.js";
import { L3, humanTurns } from "./ladder.mjs";

const clone = (s) => JSON.parse(JSON.stringify(s));
const key = (a) => JSON.stringify([a.type, a.to ?? null, a.card ?? null, a.kind ?? null]);

export function determinize(state, rng, viewer = -1) {
  const s = clone(state);
  for (const seat of s.seats) seat.deck = rng.shuffle(seat.deck.slice().sort());
  s.challengeDeck = rng.shuffle(s.challengeDeck.slice().sort());
  s.rngState = (rng.next() * 4294967296) >>> 0;
  s.seed = 1 + ((rng.next() * 2147483646) >>> 0);
  s.wantSnaps = false;
  void viewer;
  return s;
}

export function playOut(state, humanPolicy = L3, maxRounds = 99) {
  const stopAt = state.round + maxRounds;
  for (let g = 0; g < 4000 && state.phase === "play" && state.round < stopAt; g++) {
    advance(state, aiDecide);
    if (state.phase !== "play") break;
    humanTurns(state, humanPolicy);
  }
  return state;
}

export function candidates(state, idx) {
  const seat = state.seats[idx];
  const legal = legalActions(state, idx).filter((l) => l.ok);
  const out = [{ type: "end" }];
  const sup = [];
  const others = state.seats.filter((s) => s !== seat && !s.frozen);
  const n = needsFor(state);
  for (const l of legal) {
    switch (l.type) {
      case "draw": case "rest": case "meditate": out.push({ type: l.type }); break;
      case "revive": out.push({ type: l.type, to: l.to }); break;
      case "support": for (const to of l.to) sup.push({ type: "support", kind: l.kind, to, v: (l.plans[to].pay || 0) + (l.plans[to].cond ? 3 : 0) + (to === idx ? 1 : 0) }); break;
      case "activity": out.push({ type: "activity", card: l.card }); break;
      case "community": out.push({ type: "community", card: l.card }); break;
      case "listen": {
        const grieving = others.filter(isGrieving).map((o) => o.idx);
        const low = others.slice().sort((a, b) => a.res.ability - b.res.ability)[0];
        for (const to of new Set([...grieving, low.idx])) out.push({ type: "listen", to, choices: talkChoices(state, idx, to) });
        break;
      }
    }
  }
  // support: the two most promising kinds per target (what it pays)
  const byTo = new Map();
  for (const c of sup) (byTo.get(c.to) || byTo.set(c.to, []).get(c.to)).push(c);
  for (const list of byTo.values()) for (const c of list.sort((a, b) => b.v - a.v).slice(0, 2)) out.push({ type: "support", kind: c.kind, to: c.to });
  return out;
}

// Successive halving: every candidate gets K1 playouts; the best `keep` (and L3's choice) get K2 more on fresh re-deals.
export function makeL4({ K1 = 4, K2 = 8, keep = 4, base = L3, horizon = 99, margin = 2 } = {}) {
  const value = (state, idx, a, dets) => {
    let tot = 0;
    for (const d of dets) {
      const s = clone(d);
      try { if (a.type === "end") endTurn(s, idx); else act(s, idx, a); }
      catch (e) { if (!(e instanceof EngineError)) throw e; return -Infinity; }
      humanTurns(s, base);
      playOut(s, base, horizon);
      tot += scoreOf(s);
    }
    return tot;
  };
  const L4 = function L4(state, idx) {
    const baseA = base(state, idx);
    const seen = new Map([[key(baseA), baseA]]);
    for (const c of candidates(state, idx)) if (!seen.has(key(c))) seen.set(key(c), c);
    const list = [...seen.values()];
    if (list.length === 1) return baseA;
    const rng = makeRng(((state.seed * 2246822519) ^ (state.turnCount * 3266489917) ^ (idx * 668265263)) >>> 0);
    const d1 = Array.from({ length: K1 }, () => determinize(state, rng, idx));
    let scored = list.map((a, i) => ({ a, i, tot: value(state, idx, a, d1), n: K1 }));
    scored.sort((x, y) => y.tot - x.tot);
    const top = scored.slice(0, keep);
    if (!top.some((x) => x.i === 0)) top.push(scored.find((x) => x.i === 0));
    const d2 = Array.from({ length: K2 }, () => determinize(state, rng, idx));
    for (const x of top) { x.tot += value(state, idx, x.a, d2); x.n += K2; }
    const b = top.find((x) => x.i === 0);
    const best = top.reduce((p, x) => (x.tot / x.n > p.tot / p.n ? x : p), b);
    return best.tot / best.n > b.tot / b.n + margin ? best.a : baseA;
  };
  return L4;
}
export const L4 = makeL4();
