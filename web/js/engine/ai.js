// Townsfolk run by the game. Heuristic, tinted by character (TOWNSFOLK), no network. Deterministic from the state (seed + turnCount).
// two real actions a turn.
//   1st: bring a frozen neighbor back → save myself → help someone in trouble → otherwise draw my Event card.
//   2nd: answer what the card did, or help, or look after myself (rest, earn, a get-together), or end the turn.
// Neighbors help anyone who is about to go under. For everyday trouble they are surer to help the ones they are close to
// (hearts), so a player who helps gets help back; a player who never helps gets less and has to carry more of their own weight.
// Help is a support action matched to what the neighbor's money goes to (groceries, a bill, a ride, a repair) or
// to their Motivation (a talk, a meal, a gift). In a talk the townsfolk say the fitting line.
import { RULES, COMMUNITY, ACTIVITIES, ARCHETYPES, SUPPORT } from "./rules.js";
import { legalActions, shortfall, needsFor, isGrieving, salaryOf, bondOf, roundsOf, isDrained, listenSetFor } from "./state.js";
import { LISTEN_SETS } from "./listen.js";
import { makeRng } from "./rng.js";
import { CHATTER, CHATTER_CHANCE } from "./chatter.js";

// generosity: chance to act on a neighbor's everyday trouble; nerve: they look after themselves first when the round end
// would leave them at this much Health or less.
export const TOWNSFOLK = {
  white:   { generosity: 0.9,  nerve: 3 },
  blue:    { generosity: 0.95, nerve: 3 },
  student: { generosity: 1.0,  nerve: 3 },
  elder:   { generosity: 0.95, nerve: 4 },
};
// How sure a neighbor is to step in on everyday trouble (a shortfall, a sick or grieving neighbor that is not yet in danger):
// generosity × (base + perHeart × hearts). Danger (the round end would leave them at `danger` Health or less) gets full generosity.
export const CARE = { base: 0.45, perHeart: 0.25, danger: 4 };

const sum = (o) => Object.values(o).reduce((a, v) => a + v, 0);

// What this seat will fail to pay at the coming round end (grief takes its Motivation first).
export function dueShort(state, seat) {
  const n = needsFor(state, seat);
  const out = {};
  const ab = Math.max(0, seat.res.ability - (isGrieving(seat) ? RULES.grief.abilityPerRound : 0));
  if (seat.res.money < n.money) out.money = n.money - seat.res.money;
  if (ab < n.ability) out.ability = n.ability - ab;
  return out;
}
// Health this seat will have after the coming round end if nobody helps.
export function healthAfter(state, seat) {
  let h = seat.res.health - sum(dueShort(state, seat));
  if (seat.condition) h -= 1;
  if (isGrieving(seat) && seat.res.ability <= 0) h -= 1;
  return h;
}
// What a seat can spend on others and still pay this round's and next round's needs.
export function spareOf(state, seat, rounds = 1) {
  const n = needsFor(state, seat);
  const sal = salaryOf(seat);
  const keepMoney = n.money + Math.max(0, n.money - sal) * rounds;
  const keepAb = n.ability * (1 + rounds) + (isGrieving(seat) ? RULES.grief.abilityPerRound : 0);
  return { money: Math.max(0, seat.res.money - keepMoney), ability: Math.max(0, seat.res.ability - keepAb) };
}

// ---- talk lines ----
// The lines for a Listen with `to`: the fitting line of every step (listen.js stores it first, option 0).
export function talkChoices(state, viewer, to, set = null) {
  const id = set || listenSetFor(state, to, viewer);
  return LISTEN_SETS[id].steps.map((st) => goodOption(st));
}
const goodOption = (st) => Math.max(0, st.options.findIndex((o) => o.good));
// The next pick for a talk in progress (seat.talk).
export function nextPick(state, idx) {
  const t = state.seats[idx].talk;
  return goodOption(LISTEN_SETS[t.set].steps[t.step]);
}

// The townsfolk's plan (also the L3 bot's, tools/bots/ladder.mjs). cfg: helps (false = never helps anyone),
// willing(o) -> bool (whether to act on o's everyday trouble), lines(to) -> listening choices (default: the fitting lines),
// noDraw, nerve.
export function plan(state, seatIdx, cfg = {}) {
  const seat = state.seats[seatIdx];
  if (seat.talk) return { type: "pick", option: nextPick(state, seatIdx) };
  const legal = legalActions(state, seatIdx).filter((l) => l.ok);
  const has = (type, pred = () => true) => legal.some((l) => l.type === type && pred(l));
  const helps = cfg.helps !== false;
  const willing = cfg.willing || (() => true);
  const lines = cfg.lines || ((to) => talkChoices(state, seatIdx, to));
  const nerve = cfg.nerve ?? 3;
  const n = needsFor(state, seat);
  const others = state.seats.filter((s) => s !== seat && !s.frozen);
  const base = ARCHETYPES[seat.archetype].base;
  const left = roundsOf(state) - state.round;             // rounds after this one
  const drew = (seat.used.draw || 0) > 0;
  const listen = (to) => ({ type: "listen", to, choices: lines(to) });
  const spare = spareOf(state, seat, left >= 1 ? 1 : 0);
  const myAfter = healthAfter(state, seat);
  const supports = legal.filter((l) => l.type === "support");
  // the best support for o's shortfall: what it covers of the Money they are missing, plus Motivation for a Motivation gap.
  // room = Money this seat can spend on it.
  const helpFor = (o, room, danger) => {
    const sf = dueShort(state, o);
    let best = null, bv = 0;
    for (const l of supports) {
      const p = l.plans[o.idx]; if (!p) continue;
      if (p.cost.money > room || (p.cost.time && seat.res.time - p.cost.time < 0)) continue;
      const S = SUPPORT[l.kind];
      let v = Math.min(p.pay || 0, sf.money || 0);
      if (p.cond) v += o.condition ? 3 : 0;
      if (sf.ability) v += Math.min(sf.ability, S.motivation || 0);
      if (S.time && o.res.time < 2) v += 0.5;
      if (l.kind === "fix") v += 1;   // a repair cost goes away for good
      if (v > bv) { bv = v; best = { type: "support", kind: l.kind, to: o.idx }; }
    }
    return bv >= 1 ? best : null;
  };
  const host = (id, minGuests = 2) => has("community", (l) => l.card === id && l.guests.length >= minGuests) && seat.res.time >= (COMMUNITY[id].cost.time || 0) + 1 && seat.res.money - (COMMUNITY[id].cost.money || 0) >= n.money;
  // which get-together, by what it does for the people who come (no card hard-wired). Motivation counts up to
  // three rounds of needs, Health up to the starting Health; each participant's Time and Money count against it; hearts help.
  const hostValue = (l, paid) => {
    const c = COMMUNITY[l.card];
    const gs = paid ? l.hostPays.guests : l.guests;
    const hostMoney = (c.cost.money || 0) * (1 + (paid ? gs.length : 0));
    if (seat.res.time < (c.cost.time || 0) + 1 || seat.res.money - hostMoney < n.money) return -Infinity;
    let v = 0;
    for (const p of [seat, ...gs.map((i) => state.seats[i])]) {
      const pn = needsFor(state, p);
      v += Math.min(c.gain.ability || 0, Math.max(0, 3 * pn.ability - p.res.ability + (isGrieving(p) ? RULES.grief.abilityPerRound : 0)));
      v += 1.5 * Math.min(c.gain.health || 0, Math.max(0, ARCHETYPES[p.archetype].base.health - p.res.health));
      v -= 0.3 * (c.cost.time || 0) + (paid && p !== seat ? 0 : 0.5 * (c.cost.money || 0));
    }
    if (paid) v -= 0.5 * (c.cost.money || 0) * gs.length;   // what the host pays for the guests
    return v + 0.5 * (c.bond || 1) * gs.length;
  };
  const bestHost = (minGuests, minValue) => {
    let best = null, bv = minValue;
    for (const l of legal) {
      if (l.type !== "community") continue;
      if (l.guests.length >= minGuests) { const v = hostValue(l, false); if (v > bv) { bv = v; best = { type: "community", card: l.card }; } }
      if (l.hostPays && l.hostPays.guests.length >= minGuests) { const v = hostValue(l, true); if (v > bv) { bv = v; best = { type: "community", card: l.card, hostPays: true }; } }
    }
    return best;
  };
  const activity = (id) => has("activity", (l) => l.card === id);

  // 1. bring back a frozen neighbor (the town loses otherwise)
  const rev = legal.filter((l) => l.type === "revive");
  if (rev.length && helps) return { type: "revive", to: rev[0].to };
  // 2. save myself
  if (myAfter <= nerve) {
    if (has("rest")) return { type: "rest" };
    const mine = dueShort(state, seat);
    if (mine.money && activity("sidegig") && seat.res.ability > n.ability) return { type: "activity", card: "sidegig" };
    if (has("meditate")) return { type: "meditate" };
  }
  const order = others.slice().sort((a, b) => (healthAfter(state, a) - healthAfter(state, b)) || (bondOf(state, seatIdx, b.idx) - bondOf(state, seatIdx, a.idx)));
  if (helps) {
    // 3. a neighbor in danger (the round end would leave them at 4 Health or less): whatever fixes it
    for (const o of order) {
      if (healthAfter(state, o) > CARE.danger) break;
      const room = Math.max(0, seat.res.money - n.money);
      const sf = dueShort(state, o);
      if (isGrieving(o) && has("listen") && !sf.money) return listen(o.idx);
      const h = helpFor(o, room, true); if (h) return h;
      if ((isGrieving(o) || sf.ability) && has("listen")) return listen(o.idx);
    }
  }
  // 4. a Rest whenever it is ready and useful
  if (has("rest") && (seat.res.health < base.health + 3 || seat.res.ability < 4 * n.ability)) return { type: "rest" };
  if (helps) {
    // 5. everyday trouble: grief, illness, a shortfall, a repair
    for (const o of order) if (isGrieving(o) && has("listen") && willing(o)) return listen(o.idx);
    for (const o of order) {
      if (!o.condition) continue;
      const l = supports.find((x) => x.kind === "bill" && x.plans[o.idx]?.cond);
      if (l && spare.money >= l.plans[o.idx].cost.money && willing(o)) return { type: "support", kind: "bill", to: o.idx };
    }
    for (const o of order) { if (!Object.keys(dueShort(state, o)).length) continue; const h = helpFor(o, spare.money, false); if (h && willing(o)) return h; }
    // a repair cost runs every round until somebody fixes it
    const fix = supports.find((x) => x.kind === "fix");
    if (fix) {
      const keep = (to) => seat.res.time - fix.plans[to].cost.time >= 1;
      if (fix.plans[seatIdx] && keep(seatIdx)) return { type: "support", kind: "fix", to: seatIdx };
      for (const o of order) if (fix.plans[o.idx] && keep(o.idx) && spare.money >= 1 && willing(o)) return { type: "support", kind: "fix", to: o.idx };
    }
  }
  // 6. my Event card (not in the last round: nothing good on it outlasts the winter)
  if (!drew && !cfg.noDraw && has("draw") && left >= 1) return { type: "draw" };
  // 7. my own round end
  const mine = dueShort(state, seat);
  if (mine.money && activity("sidegig") && seat.res.ability > n.ability) return { type: "activity", card: "sidegig" };
  if (mine.ability && helps) { const h = bestHost(1, 2); if (h) return h; }
  if (mine.ability && activity("evening") && seat.res.money >= n.money + ACTIVITIES.evening.cost.money) return { type: "activity", card: "evening" };
  // 8. investments while they still pay back
  if (left >= Math.ceil(roundsOf(state) * 0.55) && activity("parttime") && seat.res.time >= ACTIVITIES.parttime.cost.time + 2) return { type: "activity", card: "parttime" };
  const moneyRunway = seat.res.money + salaryOf(seat) * Math.min(left, 3) - n.money * Math.min(left + 1, 4);
  if (moneyRunway < 0 && activity("sidegig") && seat.res.ability > 2 * n.ability && seat.res.time >= 4) return { type: "activity", card: "sidegig" };
  if (helps) {
    // 9. a get-together when several neighbors need the same thing; a talk for someone low
    const all = [seat, ...others];
    const hurt = all.filter((s) => s.res.health < ARCHETYPES[s.archetype].base.health && s.res.time >= 1).length;
    const lowAb = all.filter((s) => s.res.ability <= 3 * n.ability && s.res.time >= 1).length;
    if (lowAb >= 3 || hurt >= 3) { const h = bestHost(2, 4); if (h) return h; }
    const low = others.filter((o) => o.res.ability <= 2 * n.ability && !isGrieving(o)).sort((a, b) => a.res.ability - b.res.ability);
    if (low.length && has("listen") && seat.res.time >= 3 && !isDrained(state, seat) && willing(low[0])) return listen(low[0].idx);
  }
  // 10. Health for the end of the winter: spare Time becomes Health (keep some Time for talks and odd jobs)
  const keepTime = left >= 3 ? 4 : left >= 1 ? 2 : 0;
  if (seat.res.health < base.health && seat.res.time - seat.meditationCost >= keepTime && has("meditate")) return { type: "meditate" };
  return { type: "end" };
}

// Returns an action for a townsperson (the seat whose turn it is). opts.selfish: never helps anyone (for sims).
export function aiDecide(state, seatIdx = state.turn, opts = {}) {
  const seat = state.seats[seatIdx];
  const p = { ...TOWNSFOLK[seat.archetype], ...(opts.temper || {}) };
  const care = { ...CARE, ...(opts.care || {}) };
  const rng = makeRng((state.seed * 7919 + state.turnCount * 104729 + seatIdx * 31) >>> 0);
  // everyday trouble: surer to step in for the ones they are close to
  const willing = (o) => rng.next() < p.generosity * Math.min(1, care.base + care.perHeart * bondOf(state, seatIdx, o.idx));
  return plan(state, seatIdx, { helps: !opts.selfish, willing, nerve: p.nerve });
}

// A line the townsperson says at the start of their turn, if anything is on their mind. UI only.
// the seat's unpaid sinks this round, biggest first (sink.covered = what neighbors paid; off = paused)
const unpaid = (seat) => (seat.sinks || []).map((k) => ({ k, due: k.off > 0 ? 0 : Math.max(0, k.amount - (k.covered || 0)) })).filter((x) => x.due > 0).sort((a, b) => b.due - a.due).map((x) => x.k);
const lower = (s) => String(s || "").replace(/^\w/, (c) => c.toLowerCase());
// labels can be plural or carry a note ("Space heaters (broken furnace)"), so no "'s due" and no parenthesis
const bare = (k) => lower(k.label).replace(/\s*\(.*\)$/, "");
function dueLine(seat) { const k = unpaid(seat)[0]; return k ? `I can't cover the ${bare(k)} this round.` : "The bills are due and I'm short."; }
function twoBills(seat) { const u = unpaid(seat); return u.length >= 2 ? `The ${bare(u[0])} or the ${bare(u[1])}.` : u.length ? `The ${bare(u[0])} or eating.` : "Groceries or the heating."; }
export function aiThought(state, seatIdx) {
  const seat = state.seats[seatIdx];
  const sf = shortfall(state, seat);
  const keys = Object.keys(sf);
  const rng = makeRng((state.seed * 131 + state.turnCount * 17 + seatIdx) >>> 0);
  if (seat.frozen) return null;
  if (isGrieving(seat)) return rng.pick(["Sorry. I'm bad company this week.", "It's just a lot right now.", "I keep forgetting, then remembering."]);
  if (seat.condition) return rng.pick({ flu: ["Everything aches.", "I can't shake this cough."], leg: ["Stairs are the enemy now.", "A month on crutches, they said."], senses: ["I can't read my own mail.", "Was that the doorbell?"] }[seat.condition.id]);
  if (keys.length) {
    const lines = {
      // name the biggest bill still unpaid this round (an Elder pays heating, not rent)
      money: [`${dueLine(seat)}`, "I keep counting the same bills.", `${twoBills(seat)} One of them.`],
      ability: ["I'm running on fumes.", "Can't make myself do anything today.", "I'm just tired, is all."],
    };
    return rng.pick(lines[keys[0]]);
  }
  if (seat.res.health <= 5) return rng.pick(["Feeling it in my bones today.", "Could use a warm week."]);
  // nothing worrying: now and then, a line in their own voice (chatter.js)
  const chatter = CHATTER[seat.archetype];
  if (chatter && rng.next() < CHATTER_CHANCE) return rng.pick(chatter);
  return null;
}
