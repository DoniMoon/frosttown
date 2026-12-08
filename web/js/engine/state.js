// FrostTown engine: pure state + actions, no DOM. Numbers come from rules.js. Plain JSON all the way down; deterministic given
// (seed, the sequence of moves). Game length, money sinks + support actions, Listen pick by pick, an action log, backstory
// chapters: see docs/ENGINE_API.md. Older saves that still carry
// state.hidden / state.guesses / seat.tells load and play on (the fields are ignored, publicView drops them).
import { RULES, ARCHETYPES, CHALLENGES, CHALLENGE_ORDER, ACTIVITIES, COMMUNITY, CONDITIONS, TOKENS, NEED_KEYS, GIVE_KEYS, RES, NAMES, resName,
  LENGTHS, DEFAULT_LENGTH, SINKS, CHALLENGE_SINKS, TABLE_SINK, SUPPORT, SUPPORT_ORDER } from "./rules.js";
import { LISTEN_SETS, griefSetId } from "./listen.js";
import { buildDeck, cardById } from "./cards.js";
import { makeRng } from "./rng.js";
import { supportLine } from "./support_lines.js";
import { chaptersFor, unlockMet } from "./backstory.js";

export { RULES, ARCHETYPES, CHALLENGES, ACTIVITIES, COMMUNITY, CONDITIONS, LISTEN_SETS, TOKENS, NEED_KEYS, GIVE_KEYS, RES, LENGTHS, SUPPORT, SUPPORT_ORDER };

const clamp0 = (v) => (v < 0 ? 0 : v);
const clone = (o) => JSON.parse(JSON.stringify(o));
// The UI sets state.wantSnaps: turn_end and round_start then carry a copy of the state at that moment,
// so the screen can show an action's result before the round-end bookkeeping that follows it.
// Snapshots hold deck order and the RNG state: a server must pass events through publicEvents() before sending them.
const snap = (state) => (state.wantSnaps ? clone(state) : undefined);

// A talk lands with this many fitting picks of 3 (the fitting line is the one the team marked; listen.js `good`).
export const TALK_LANDS = 2;

export function createGame({ seed = 1, seats, order, length = DEFAULT_LENGTH } = {}) {
  const L = LENGTHS[length];
  if (!L) throw new Error("createGame: unknown length " + length);
  const rng = makeRng(seed);
  const used = {};
  const humans = seats.filter((x) => x.human).length;
  const table = ((RULES.byHumans || {})[humans] || {}).needs || {};
  const mk = (s, idx) => {
    const a = ARCHETYPES[s.archetype];
    const k = used[s.archetype] || 0; used[s.archetype] = k + 1;
    const name = s.name || NAMES[s.archetype][Math.min(k, NAMES[s.archetype].length - 1)] + (k >= 2 ? ` ${k}` : "");
    return {
      idx, name, archetype: s.archetype, human: !!s.human, animal: a.animal,
      res: startRes(a.base, L, s.archetype),
      baseSalary: a.salary, salaryBonus: 0, laidOff: 0, condition: null, meditationCost: RULES.meditation.time,
      rest: { cooldown: 0 },
      grief: { left: 0, cause: null },
      frozen: false, rescueLeft: 0, rescueBy: [], revivedOnce: false, hasRevived: false,
      // turn model: actions left this turn, whether this seat's turn is over for the round, what it did this turn
      actionsLeft: 0, ended: true, used: {},
      deck: rng.shuffle(buildDeck(s.archetype).map((c) => c.id)), discard: [],
      // money sinks (rules.js SINKS), cards drawn this winter (backstory unlocks), backstory chapters seen,
      // a Listen in progress (this seat listening), talks heard / given (listenSetFor)
      sinks: baseSinks(s.archetype, table.money || 0), drawn: [], chapters: [], talk: null, heard: [], spoke: [],
      stats: { gave: { time: 0, money: 0, ability: 0 }, received: { time: 0, money: 0, ability: 0 }, gifts: 0, giftsReceived: 0,
        listened: 0, listenedTo: 0, revived: 0, revivedBy: null, drew: 0, rests: 0, meditations: 0, griefs: 0, healthLostToNeeds: 0,
        cared: 0, caredFor: 0, hosted: 0, joined: 0, covered: 0, coveredBy: 0,
        // support actions, talks, get-togethers the host paid for
        support: Object.fromEntries(SUPPORT_ORDER.map((k) => [k, { n: 0 }])), supported: 0, paidFor: 0,
        talks: { n: 0, landed: 0, perfect: 0 }, hostPaid: 0 },
    };
  };
  const state = {
    seed, rngState: 0,
    // game length (rules.js LENGTHS)
    length, rounds: L.rounds, challengeRounds: L.challengeRounds.slice(), challengesTotal: L.challengeRounds.length, backstories: !!L.backstories,
    // phase: play | over. turnPhase: start (salary, set up the human phase) | humans | neighbors | end (round-end bookkeeping).
    // turn: the seat that acts now: the AI seat in the neighbor phase, the lowest waiting human in the human phase, -1 otherwise.
    // turnCount: counts every action and every turn end (seeds the townsfolk's randomness). Free moves (Listen picks
    // before the last) do not count.
    round: 1, turn: -1, turnCount: 0, phase: "play", turnPhase: "start", needAction: false,
    seats: seats.map(mk), humanSeats: humans,
    bonds: seats.map(() => seats.map(() => 0)),
    challenge: null, challengeDeck: rng.shuffle(CHALLENGE_ORDER), challengesDone: 0, challengesSeen: [],
    log: [], album: [], result: null,
  };
  state.rngState = rng.state;
  return state;
}

// A shorter winter starts with smaller savings. LENGTHS[length].start = {resource: factor} scales the archetype's
// starting resources (rounded), for everyone or per archetype; a missing entry (Long) keeps them. Health is never scaled (the score caps Health at the start value).
function startRes(base, L, archetype) {
  const res = { ...base };
  const S = (L && L.start) || {};
  for (const k of Object.keys(res)) {
    const f = (S[archetype] || {})[k] ?? S[k];   // per archetype ({elder: {money: 0.4}}) or for everyone ({money: 0.3})
    if (k !== "health" && typeof f === "number") res[k] = Math.round(res[k] * f);
  }
  return res;
}
function baseSinks(archetype, tableDelta) {
  const list = (SINKS[RULES.sinkProfile] || SINKS.flat)[archetype].map((k) => ({ ...k, src: "base", covered: 0 }));
  if (tableDelta) { const t = list.find((k) => k.kind === TABLE_SINK); if (t) t.amount = Math.max(0, t.amount + tableDelta); }
  return list;
}

const rngOf = (state) => { const r = makeRng(1); r.state = state.rngState; return r; };
const saveRng = (state, r) => { state.rngState = r.state; };

export const salaryOf = (seat) => (seat.laidOff > 0 ? 0 : seat.baseSalary + seat.salaryBonus);
export const living = (state) => state.seats.filter((s) => !s.frozen);
export const isGrieving = (seat) => seat.grief.left > 0;
export const roundsOf = (state) => state.rounds ?? RULES.rounds;

// How many seats people play (fixed when the game is created; a seat the town takes over still counts).
export const humanCount = (state) => state.humanSeats ?? state.seats.filter((s) => s.human).length;
// Rules that change with the number of people at the table (RULES.byHumans[n]).
const byHumans = (state) => (RULES.byHumans || {})[humanCount(state)] || {};

// ---- sinks ----
// What is still to pay on a sink this round (0 while a card has taken it off: sink.off rounds).
export const sinkDue = (k) => (k.off > 0 ? 0 : Math.max(0, k.amount - (k.covered || 0)));
export const sinkTotal = (seat) => (seat.sinks || []).reduce((a, k) => a + sinkDue(k), 0);
// The round's needs. With a seat: Money = what is left to pay on its sinks this round; Motivation is the same for everyone.
// Without a seat: the flat Money need (base + table + challenge).
export function needsFor(state, seat) {
  const n = { ...RULES.needs };
  for (const [k, v] of Object.entries(byHumans(state).needs || {})) n[k] = Math.max(0, (n[k] || 0) + v);
  if (state.challenge) {
    for (const [k, v] of Object.entries(CHALLENGES[state.challenge.id].needsExtra)) n[k] = (n[k] || 0) + v;
    // extra cost by the challenge's place in the winter (RULES.challengeExtra[0] = the first challenge)
    for (const [k, v] of Object.entries((RULES.challengeExtra || [])[state.challengesDone] || {})) n[k] = (n[k] || 0) + v;
  }
  if (seat && seat.sinks) n.money = sinkTotal(seat);
  return n;
}
// Below the round's Motivation need: the Motivation this seat gives others is cut (RULES.drained).
export const isDrained = (state, seat) => seat.res.ability < needsFor(state, seat).ability;
function addSink(state, seat, sink, events, src) {
  const k = { id: sink.id, label: sink.label, kind: sink.kind, amount: sink.amount, src: src || sink.src || "event", covered: 0 };
  if (sink.left !== undefined) k.left = sink.left;
  if (sink.cond) k.cond = sink.cond;
  // the same id again (a second puppy, another round of a challenge): the newer one replaces it
  seat.sinks = seat.sinks.filter((x) => x.id !== k.id);
  seat.sinks.push(k);
  events.push({ type: "sink_add", seat: seat.idx, sink: { ...k } });
  return k;
}
function removeSink(state, seat, id, events, by = "time") {
  const k = seat.sinks.find((x) => x.id === id);
  if (!k) return;
  seat.sinks = seat.sinks.filter((x) => x.id !== id);
  events.push({ type: "sink_remove", seat: seat.idx, id, label: k.label, by });
}

export const bondOf = (state, a, b) => state.bonds[a][b];
function bond(state, a, b, by, events) {
  if (a === b || by <= 0) return;
  const before = state.bonds[a][b];
  const v = Math.min(RULES.bond.max, before + by);
  if (v === before) return;
  state.bonds[a][b] = state.bonds[b][a] = v;
  events.push({ type: "bond", a, b, level: v });
  if (before < RULES.bond.close && v >= RULES.bond.close) moment(state, { type: "close", a, b });
}
// Which conversation a Listen with this neighbor will be. Grief has its own (in the griever's voice). Otherwise the
// listener first hears this neighbor's own character talk; after that the everyday talks (tired, lonely, and bills when
// they are short of Money) take turns with it. The set this listener heard last is never served again right away while
// another fits, and the one they heard longest ago (or never) from this neighbor, then from anyone, comes first, so a short-of-Money town does not serve the
// Bills talk at every door. fromIdx: the listener (their seat.heard, recorded at the first pick).
export function listenSetFor(state, toIdx, fromIdx = -1) {
  const to = state.seats[toIdx];
  const grief = isGrieving(to) && griefSetId(to.grief.cause, to.archetype);
  if (grief) return grief;
  const heard = (state.seats[fromIdx] && state.seats[fromIdx].heard) || [];
  const last = heard.length ? heard[heard.length - 1].set : null;
  // the mirror case: the talk this neighbor gave last (to anyone) is not served again right away either
  const spoke = (to.spoke && to.spoke.length) ? to.spoke[to.spoke.length - 1] : null;
  const own = LISTEN_SETS[to.archetype] ? to.archetype : null;
  if (own && own !== last && own !== spoke && !heard.some((h) => h.to === toIdx && h.set === own)) return own;
  const pool = [own, "tired", "lonely", shortfall(state, to).money ? "bills" : null].filter((id) => id && LISTEN_SETS[id]);
  const fresh = pool.filter((id) => id !== last && id !== spoke);
  const cands = fresh.length ? fresh : pool;
  const when = (id, who = -1) => { for (let i = heard.length - 1; i >= 0; i--) if (heard[i].set === id && (who < 0 || heard[i].to === who)) return i; return -1; };
  const turn = (state.seed + state.round + toIdx * 3) % cands.length;
  const order = cands.map((id, i) => ({ id, v: when(id, toIdx), w: when(id), k: (i - turn + cands.length) % cands.length }));
  order.sort((a, b) => a.v - b.v || a.w - b.w || a.k - b.k);   // not heard from this neighbor lately, then not heard lately at all
  return order[0].id;
}
// neutral | worried | sad | frozen. The UI adds "happy" for a moment after good news.
export function moodOf(state, seat) {
  if (seat.frozen) return "frozen";
  if (isGrieving(seat)) return "sad";
  if (isShort(state, seat) || seat.res.health <= 5 || seat.condition) return "worried";
  return "neutral";
}
// What a seat would fail to pay at the next round end, given current tokens.
export function shortfall(state, seat) {
  const n = needsFor(state, seat);
  const out = {};
  for (const k of NEED_KEYS) if (seat.res[k] < n[k]) out[k] = n[k] - seat.res[k];
  return out;
}
export const isShort = (state, seat) => Object.keys(shortfall(state, seat)).length > 0;

function applyDelta(state, seat, delta, reason, events) {
  const applied = {};
  for (const k of RES) {
    const d = delta[k] || 0;
    if (!d) continue;
    const before = seat.res[k];
    seat.res[k] = clamp0(before + d);
    if (seat.res[k] !== before) applied[k] = seat.res[k] - before;
  }
  if (Object.keys(applied).length) events.push({ type: "res", seat: seat.idx, delta: applied, reason });
  if (seat.res.health <= 0 && !seat.frozen) freeze(state, seat, reason, events);
  return applied;
}

function canBeRevivedBySomeone(state, target) {
  if (target.revivedOnce) return false;
  return state.seats.some((s) => s !== target && !s.frozen && !s.hasRevived && Math.floor(s.res.health * RULES.revive.share) >= 1);
}

function freeze(state, seat, reason, events) {
  seat.frozen = true;
  seat.res.health = 0;
  seat.rest = { cooldown: 0 };
  seat.grief = { left: 0, cause: null };
  if (seat.condition) { removeSink(state, seat, "cond_" + seat.condition.id, events, "frozen"); seat.condition = null; }
  // a talk in progress ends: this seat's own, and anyone's with this seat
  cancelTalk(state, seat, events, "frozen");
  for (const o of state.seats) if (o.talk && o.talk.to === seat.idx) cancelTalk(state, o, events, "frozen");
  // a seat that freezes mid-turn is done for the round
  const wasActing = !seat.ended;
  seat.actionsLeft = 0; seat.ended = true;
  // rescue window: every other living seat still owes one turn (its next turn end, whatever the order)
  seat.rescueBy = living(state).map((s) => s.idx);
  seat.rescueLeft = seat.rescueBy.length;
  events.push({ type: "freeze", seat: seat.idx, reason });
  moment(state, { type: "freeze", seat: seat.idx, reason });
  if (wasActing) events.push({ type: "turn_end", seat: seat.idx, skipped: "frozen", snap: snap(state) });
  if (!canBeRevivedBySomeone(state, seat)) { gameOver(state, false, `${seat.name} froze and nobody could bring them back`, events); return; }
  if (seat.rescueBy.length === 0) { gameOver(state, false, "the whole town froze", events); return; }
  // the frozen can't rescue anyone: take them off the other frozen seats' windows
  dropRescuer(state, seat.idx, events);
}

// A seat has had its chance (its turn ended) or can no longer help (it froze): it leaves every open rescue window.
function dropRescuer(state, idx, events) {
  for (const f of state.seats) {
    if (!f.frozen || f.idx === idx || !f.rescueBy.includes(idx)) continue;
    f.rescueBy = f.rescueBy.filter((i) => i !== idx);
    f.rescueLeft = f.rescueBy.length;
    if (f.rescueLeft === 0) { gameOver(state, false, `${f.name} froze and nobody came in time`, events); return; }
  }
}

function gameOver(state, win, reason, events) {
  if (state.phase === "over") return;
  state.phase = "over";
  state.needAction = false;
  for (const s of state.seats) s.talk = null;
  state.result = { win, reason, round: state.round, townHealth: state.seats.reduce((a, s) => a + s.res.health, 0) };
  events.push({ type: "game_over", win, reason, townHealth: state.result.townHealth });
  moment(state, { type: win ? "win" : "loss", reason });
}

function moment(state, m) { state.album.push({ round: state.round, challenge: state.challenge ? state.challenge.id : null, ...m }); }

// ---- action log ----
// state.log: compact entries, newest last, at most RULES.logCap: { r, what, who?, whom?, kind?, id?, d?, cause? }.
// d: { seatIdx: { resource: delta } } (only seats whose resources changed); cause: { seatIdx: [reasons] } for round ends.
const resSnap = (state) => state.seats.map((s) => ({ ...s.res }));
function diffRes(state, before) {
  const d = {};
  state.seats.forEach((s, i) => { const x = {}; for (const k of RES) { const v = s.res[k] - before[i][k]; if (v) x[k] = v; } if (Object.keys(x).length) d[i] = x; });
  return d;
}
function logPush(state, entry) {
  const e = { r: state.round, ...entry };
  if (e.d && !Object.keys(e.d).length) delete e.d;
  state.log.push(e);
  const cap = RULES.logCap || 160;
  if (state.log.length > cap) state.log.splice(0, state.log.length - cap);
}
const causesOf = (events) => {
  const c = {};
  for (const e of events) if (e.type === "res" && e.reason) { const r = String(e.reason).split(":")[0]; (c[e.seat] ||= []).includes(r) || c[e.seat].push(r); }
  return c;
};

// ---------- turn flow ----------
// A round: salary for everyone -> human phase (every living human acts at once, RULES.actionsPerTurn actions each, then ends)
// -> neighbor phase (townsfolk in seat order, the same number of actions) -> round-end bookkeeping.
// Humans move with act()/endTurn(); everything automatic runs through nextStep()/advance() with a policy for the townsfolk.

export class EngineError extends Error {
  constructor(code, message) { super(message); this.name = "EngineError"; this.code = code; }
}
const fail = (code, message) => { throw new EngineError(code, message); };

export const currentSeat = (state) => state.seats[state.turn];

// Seats whose next move must come from outside the engine (the humans of the human phase who have not ended).
export function awaitingSeats(state) {
  if (state.phase !== "play" || state.turnPhase !== "humans") return [];
  return state.seats.filter((s) => s.human && !s.frozen && !s.ended).map((s) => s.idx);
}
// The seat may take an action right now (a waiting human, or the townsperson whose turn it is).
export function canAct(state, idx) {
  const s = state.seats[idx];
  if (!s || state.phase !== "play" || s.frozen || s.ended || s.actionsLeft <= 0) return false;
  if (state.turnPhase === "humans") return s.human;
  if (state.turnPhase === "neighbors") return !s.human && state.turn === idx;
  return false;
}
export const actionsLeft = (state, idx) => (canAct(state, idx) ? state.seats[idx].actionsLeft : 0);

function sync(state) {
  if (state.phase !== "play") { state.needAction = false; return; }
  if (state.turnPhase === "humans") { const aw = awaitingSeats(state); state.turn = aw.length ? aw[0] : -1; state.needAction = aw.length > 0; }
  else state.needAction = false;
}

function beginTurn(state, seat) { seat.actionsLeft = RULES.actionsPerTurn; seat.ended = false; seat.used = {}; }

// End a seat's turn for this round (no checks). Its pending rescue chance is spent; a talk it left half-way is dropped.
function closeTurn(state, seat, events, info = {}) {
  cancelTalk(state, seat, events, "turn_end");
  seat.actionsLeft = 0; seat.ended = true;
  state.turnCount += 1;
  events.push({ type: "turn_end", seat: seat.idx, ...info, snap: snap(state) });
  dropRescuer(state, seat.idx, events);
}

function startRound(state, events) {
  const before = resSnap(state);
  // salary and the turn's Time (RULES.timePerTurn) for everyone, and every rest cooldown ticks (one turn per round, so "turns" and "rounds" are the same count)
  for (const s of living(state)) {
    const sal = salaryOf(s);
    if (sal > 0) applyDelta(state, s, { money: sal }, "salary", events);
    if (RULES.timePerTurn) applyDelta(state, s, { time: RULES.timePerTurn }, "turn_time", events);
    if (s.rest.cooldown > 0) s.rest.cooldown -= 1;
  }
  // backstory chapters (Long games): at most one new chapter per seat per round, in order
  if (state.backstories) for (const s of living(state)) {
    const next = chaptersFor(s.archetype)[s.chapters.length];
    if (!next || !unlockMet(next.unlock, state, s)) continue;
    s.chapters.push(next.id);
    events.push({ type: "backstory", seat: s.idx, id: next.id, chapter: next.chapter, title: next.title });
    moment(state, { type: "backstory", seat: s.idx, id: next.id });
    if (next.effect?.addSink) addSink(state, s, next.effect.addSink, events, "story");
    if (next.effect?.fx) applyDelta(state, s, next.effect.fx, `story:${next.id}`, events);
  }
  logPush(state, { what: "round_start", d: diffRes(state, before) });
  for (const s of state.seats) { s.actionsLeft = 0; s.ended = true; s.used = {}; }
  const humans = living(state).filter((s) => s.human);
  state.turn = -1;
  if (humans.length) {
    for (const s of humans) beginTurn(state, s);
    state.turnPhase = "humans";
    events.push({ type: "phase", phase: "humans", round: state.round, seats: humans.map((s) => s.idx) });
    for (const s of humans) events.push({ type: "turn_start", seat: s.idx, round: state.round, actions: s.actionsLeft });
    // every human's Event card is dealt now, free (seat order; a card can freeze its holder or end the winter)
    if (RULES.dealtCard) for (const s of humans) { if (state.phase !== "play") break; if (!s.frozen) { s.used.draw = 1; dealCard(state, s, events); } }
  } else {
    state.turnPhase = "neighbors";
    events.push({ type: "phase", phase: "neighbors", round: state.round });
  }
}

// Run one automatic unit and return its events: start a round, open the neighbor phase, one townsperson action
// (or their turn start / end), or the round end. Does nothing while humans are deciding or the game is over.
// policy(state, idx) -> action | null | {type:"end"}; needed only when a townsperson has to decide (pass aiDecide).
export function nextStep(state, policy = null) {
  const events = [];
  if (state.phase !== "play") return events;
  switch (state.turnPhase) {
    case "start": startRound(state, events); break;
    case "humans": {
      if (awaitingSeats(state).length) break;
      state.turnPhase = "neighbors"; state.turn = -1;
      events.push({ type: "phase", phase: "neighbors", round: state.round });
      break;
    }
    case "neighbors": {
      const cur = state.seats[state.turn];
      if (cur && !cur.ended) {
        if (cur.frozen || cur.actionsLeft <= 0) { closeTurn(state, cur, events); break; }
        if (!policy) throw new Error("nextStep: a townsperson has to decide; pass a policy (aiDecide)");
        const a = policy(state, cur.idx);
        if (!a || a.type === "end") { closeTurn(state, cur, events, { early: cur.actionsLeft }); break; }
        try { events.push(...act(state, cur.idx, a)); }
        catch (e) {
          if (!(e instanceof EngineError)) throw e;
          // the policy asked for something not allowed (e.g. a second Event card): the townsperson ends the turn
          events.push({ type: "pass", seat: cur.idx, action: a.type, why: e.message });
          closeTurn(state, cur, events, { early: cur.actionsLeft });
        }
        break;
      }
      const next = state.seats.find((s) => s.idx > state.turn && !s.human && !s.frozen);
      if (!next) { state.turnPhase = "end"; state.turn = -1; break; }
      state.turn = next.idx; beginTurn(state, next);
      events.push({ type: "turn_start", seat: next.idx, round: state.round, actions: next.actionsLeft });
      if (RULES.dealtCard) { next.used.draw = 1; dealCard(state, next, events); }   // a townsperson's card comes with its turn (a freeze ends that turn)
      break;
    }
    case "end": {
      endRound(state, events);
      if (state.phase === "play") state.turnPhase = "start";
      break;
    }
    default: throw new Error("bad turnPhase " + state.turnPhase);
  }
  sync(state);
  return events;
}

// Run automatic steps until a human has to decide or the game is over.
export function advance(state, policy = null) {
  const events = [];
  for (let guard = 0; guard < 2000 && state.phase === "play"; guard++) {
    if (state.turnPhase === "humans" && awaitingSeats(state).length) break;
    events.push(...nextStep(state, policy));
    if (guard === 1999) throw new Error("advance: no progress after 2000 steps");
  }
  return events;
}

// A human ends their turn (early, or after spending their actions: act() does that by itself). A talk left half-way is dropped.
export function endTurn(state, idx) {
  if (state.phase !== "play") fail("over", "The game is over.");
  const seat = state.seats[idx];
  if (!seat) fail("seat", "No such seat.");
  if (!(canAct(state, idx) || (state.turnPhase === "humans" && seat.human && !seat.frozen && !seat.ended))) fail("not_your_turn", `${seat.name} is not taking a turn right now.`);
  const events = [];
  closeTurn(state, seat, events, seat.actionsLeft > 0 ? { early: seat.actionsLeft } : {});
  sync(state);
  return events;
}

// Convenience for bots and sims: one unit of play. Waiting humans each take their whole turn with `policy`
// (called once per action; null / {type:"end"} / an illegal action ends the turn); otherwise one automatic step,
// with opts.aiPolicy (default: the same policy) for the townsfolk.
export function playTurn(state, policy, { aiPolicy = policy } = {}) {
  const events = [];
  const aw = awaitingSeats(state);
  if (!aw.length) return nextStep(state, aiPolicy);
  for (const idx of aw) {
    for (let guard = 0; guard < 16 && !state.seats[idx].ended && state.phase === "play"; guard++) {
      const a = policy(state, idx);
      if (!a || a.type === "end") { events.push(...endTurn(state, idx)); break; }
      try { events.push(...act(state, idx, a)); }
      catch (e) { if (!(e instanceof EngineError)) throw e; events.push({ type: "pass", seat: idx, action: a.type, why: e.message }, ...endTurn(state, idx)); }
    }
  }
  return events;
}

function endRound(state, events) {
  const before = resSnap(state);
  const from = events.length;
  endRoundInner(state, events);
  logPush(state, { what: "round_end", r: state.phase === "play" ? state.round - 1 : state.round, d: diffRes(state, before), cause: causesOf(events.slice(from)) });
}
function endRoundInner(state, events) {
  events.push({ type: "round_end", round: state.round });
  // grief wears on you
  for (const s of living(state)) {
    if (s.grief.left > 0) {
      const d = s.res.ability > 0 ? { ability: -RULES.grief.abilityPerRound } : { health: -1 };
      applyDelta(state, s, d, "grief", events);
      s.grief.left -= 1;
      if (s.grief.left === 0) { s.grief.cause = null; events.push({ type: "grief_end", seat: s.idx, by: "time" }); }
      if (state.phase === "over") return;
    }
  }
  // physical conditions wear on you until they pass or a neighbor pays the bill
  for (const s of living(state)) {
    if (!s.condition) continue;
    applyDelta(state, s, { health: -1 }, "condition", events);
    if (state.phase === "over") return;
    if (s.frozen) continue;
    s.condition.left -= 1;
    if (s.condition.left <= 0) { const id = s.condition.id; s.condition = null; events.push({ type: "condition_end", seat: s.idx, id, by: "time" }); removeSink(state, s, "cond_" + id, events, "time"); }
  }
  // needs: everyone pays their own first (Money = their sinks, less what neighbors covered this round), then close neighbors
  // cover one missing unit each
  const due = [];
  for (const s of living(state)) {
    const n = needsFor(state, s);
    const paid = {}; const miss = {};
    for (const k of NEED_KEYS) { const p = Math.min(s.res[k], n[k]); paid[k] = p; s.res[k] -= p; if (n[k] - p > 0) miss[k] = n[k] - p; }
    due.push({ s, n, paid, miss, sinks: s.sinks.map((k) => ({ id: k.id, label: k.label, kind: k.kind, amount: k.amount, covered: k.covered || 0, off: k.off || 0 })) });
  }
  for (const d of due) {
    const friends = living(state).filter((o) => o !== d.s && bondOf(state, o.idx, d.s.idx) >= RULES.bond.close)
      .sort((a, b) => bondOf(state, b.idx, d.s.idx) - bondOf(state, a.idx, d.s.idx));
    const units = byHumans(state).cover || 1;   // how many missing units each close neighbor covers (more at a bigger table)
    for (const f of friends) {
      const fn = needsFor(state, f);
      for (let u = 0; u < units; u++) {
        const k = Object.keys(d.miss).find((key) => f.res[key] > fn[key]);   // only from what they hold beyond next round's needs
        if (!k) break;
        f.res[k] -= 1; d.miss[k] -= 1; if (!d.miss[k]) delete d.miss[k];
        f.stats.covered += 1; d.s.stats.coveredBy += 1;
        events.push({ type: "cover", from: f.idx, to: d.s.idx, key: k });
        moment(state, { type: "cover", from: f.idx, to: d.s.idx, key: k });
      }
    }
  }
  for (const d of due) {
    const missing = Object.values(d.miss).reduce((a, v) => a + v, 0);
    events.push({ type: "needs", seat: d.s.idx, needs: d.n, paid: d.paid, missing, sinks: d.sinks });
    if (missing > 0) { d.s.stats.healthLostToNeeds += missing; applyDelta(state, d.s, { health: -missing }, "needs", events); }
    if (state.phase === "over") return;
  }
  // sinks: this round's covers end, timed sinks count down, the bill of a condition that passed goes away
  for (const s of state.seats) {
    for (const k of s.sinks) { k.covered = 0; if (k.off > 0) k.off -= 1; }
    for (const k of s.sinks.slice()) if (k.left !== undefined && --k.left <= 0) removeSink(state, s, k.id, events, "time");
  }
  // timed effects
  for (const s of living(state)) {
    if (s.laidOff > 0) { s.laidOff -= 1; if (s.laidOff === 0) events.push({ type: "rehired", seat: s.idx, salary: salaryOf(s) }); }
  }
  // challenge countdown
  if (state.challenge) {
    state.challenge.left -= 1;
    if (state.challenge.left === 0) {
      const id = state.challenge.id;
      state.challenge = null;
      state.challengesDone += 1;
      for (const s of state.seats) removeSink(state, s, "challenge", events, "challenge_end");
      events.push({ type: "challenge_end", id, done: state.challengesDone });
      moment(state, { type: "survived", id, n: state.challengesDone });
      if (state.challengesDone >= (state.challengesTotal ?? 3)) { gameOver(state, true, "FrostTown made it through the winter", events); return; }
      const rec = { ...RULES.recover };
      for (const [k, v] of Object.entries(byHumans(state).recover || {})) rec[k] = (rec[k] || 0) + v;
      for (const s of living(state)) applyDelta(state, s, rec, "recover", events);
      events.push({ type: "recover" });
    } else events.push({ type: "challenge_tick", id: state.challenge.id, left: state.challenge.left });
  }
  if (state.round >= roundsOf(state)) { gameOver(state, true, "FrostTown made it through the winter", events); return; }   // (lengths always end on a challenge; a safety net)
  state.round += 1;
  events.push({ type: "round_start", round: state.round, snap: snap(state) });
  if ((state.challengeRounds || RULES.challengeRounds).includes(state.round)) {
    const id = state.challengeDeck.shift();
    const ch = CHALLENGES[id];
    state.challenge = { id, left: RULES.challengeLength };
    state.challengesSeen.push(id);
    events.push({ type: "challenge", id, hit: ch.hit, n: state.challengesDone + 1 });
    moment(state, { type: "challenge", id, n: state.challengesDone + 1 });
    // the challenge's extra Money cost is a sink on every seat while it lasts
    const extra = (ch.needsExtra.money || 0) + (((RULES.challengeExtra || [])[state.challengesDone] || {}).money || 0);
    if (extra > 0) for (const s of state.seats) addSink(state, s, { id: "challenge", label: CHALLENGE_SINKS[id]?.label || ch.title, kind: CHALLENGE_SINKS[id]?.kind || "other", amount: extra }, events, "challenge");
    for (const s of living(state)) { applyDelta(state, s, { ...ch.hit }, "challenge", events); if (state.phase === "over") return; }
  }
}

// The seat's Event card: from the top of its deck (reshuffled from its discards when empty). Dealt free at the
// start of the seat's turn (RULES.dealtCard); otherwise it is the "draw" action. Events: card, then res / grief / condition / sinks.
function dealCard(state, seat, events) {
  const before = resSnap(state);
  const rng = rngOf(state);
  if (seat.deck.length === 0) { seat.deck = rng.shuffle(seat.discard); seat.discard = []; events.push({ type: "reshuffle", seat: seat.idx }); }
  saveRng(state, rng);
  const id = seat.deck.shift();
  seat.discard.push(id);
  const card = cardById(seat.archetype, id);
  seat.stats.drew += 1;
  if (!seat.drawn.includes(id)) seat.drawn.push(id);
  const ev = { type: "card", seat: seat.idx, card, applied: {}, notes: [] };
  events.push(ev);
  if (card.salary) { seat.salaryBonus += card.salary; ev.notes.push(`salary +${card.salary}`); }
  if (card.laidOff) { seat.laidOff = RULES.laidOffRounds; ev.notes.push(`no salary for ${RULES.laidOffRounds} rounds`); }
  if (card.condition) {
    const c = CONDITIONS[card.condition];
    seat.condition = { id: c.id, left: c.rounds };
    ev.notes.push(`${c.tag}: −1 Health a round for ${c.rounds} rounds and a ${c.bill.label} bill, unless a neighbor pays it`);
    events.push({ type: "condition_start", seat: seat.idx, id: c.id });
    addSink(state, seat, { id: "cond_" + c.id, label: c.bill.label, kind: "medical", amount: c.bill.amount, cond: c.id }, events, "condition");
  }
  if (card.addSink) { addSink(state, seat, card.addSink, events, "event"); ev.notes.push(`${card.addSink.label} +${card.addSink.amount} a round${card.addSink.left ? ` for ${card.addSink.left} rounds` : " until fixed"}`); }
  if (card.dropSink) {
    const k = seat.sinks.find((x) => card.dropSink.kinds.includes(x.kind));
    if (k) { k.off = card.dropSink.rounds; events.push({ type: "sink_off", seat: seat.idx, id: k.id, rounds: k.off }); ev.notes.push(`no ${k.label} for ${k.off} rounds`); }
  }
  if (card.meditationCost) { seat.meditationCost = card.meditationCost; }
  if (card.grief) { seat.grief = { left: RULES.grief.rounds, cause: card.id }; seat.stats.griefs += 1; ev.notes.push("grieving"); events.push({ type: "grief_start", seat: seat.idx, cause: card.id }); moment(state, { type: "grief", seat: seat.idx, cause: card.id, title: card.title }); }
  if (card.fx && Object.keys(card.fx).length) ev.applied = applyDelta(state, seat, card.fx, `card:${card.id}`, events);
  logPush(state, { what: "card", who: seat.idx, id: card.id, d: diffRes(state, before) });
}

// ---------- support ----------
// What a support action would do: { ok, why, sink, pay, cost:{money,time}, cond } for giver -> target. pay = what it covers
// on the target's sink this round; cost = what the giver pays.
export function supportPlan(state, giverIdx, kind, toIdx, sinkId) {
  const S = SUPPORT[kind];
  const giver = state.seats[giverIdx], to = state.seats[toIdx];
  const no = (why) => ({ ok: false, why });
  if (!S) return no("No such help.");
  if (!to || to.frozen) return no("They can't take help right now.");
  if (toIdx === giverIdx && !S.self) return no("You can't do that for yourself.");
  const open = (k) => S.kinds.includes(k.kind) && (sinkId === undefined || k.id === sinkId);
  let sink = null, pay = 0, cond = null;
  const cost = { money: 0, time: 0 };
  if (kind === "bill") {
    const c = to.sinks.find((k) => open(k) && k.cond);
    if (c) { sink = c; cond = c.cond; cost.money = RULES.medicine.money; }
    else {
      sink = to.sinks.filter((k) => open(k) && sinkDue(k) > 0).sort((a, b) => sinkDue(b) - sinkDue(a))[0] || null;
      if (!sink) return no(`${to.name} has no medical or heating bill to pay this round.`);
      pay = Math.min(S.max, sinkDue(sink)); cost.money = pay;
    }
  } else if (kind === "fix") {
    sink = to.sinks.find((k) => open(k));
    if (!sink) return no(toIdx === giverIdx ? "Nothing of yours needs fixing." : `Nothing of ${to.name}'s needs fixing.`);
    cost.money = S.cost.money || 0;
    cost.time = Math.max(0, (S.cost.time || 0) + ((S.skill || {})[giver.archetype]?.time || 0));
  } else if (S.cost.money === "covers") {
    sink = to.sinks.filter((k) => open(k) && sinkDue(k) > 0).sort((a, b) => sinkDue(b) - sinkDue(a))[0] || null;
    if (!sink) return no(`${to.name} has nothing to pay there this round.`);
    pay = Math.min(S.max, sinkDue(sink)); cost.money = pay; cost.time = S.cost.time || 0;
  } else {
    cost.money = S.cost.money || 0; cost.time = S.cost.time || 0;
    if (S.kinds.length) { sink = to.sinks.filter((k) => open(k) && sinkDue(k) > 0)[0] || null; if (sink) pay = Math.min(S.max || 0, sinkDue(sink)); }
    if (S.needsSink && !sink) return no(`${to.name} has nothing to pay there this round.`);
  }
  if (giver.res.money < cost.money) return no(`That takes ${cost.money} Money.`);
  if (giver.res.time < cost.time) return no(`That takes ${cost.time} Time.`);
  return { ok: true, kind, to: toIdx, sink: sink ? sink.id : null, pay, cost, cond };
}

// ---------- legality ----------
// Entries: {type, ok, why?, ...}. support: one entry per kind, {type:"support", kind, ok, to:[targets], plans:{to: plan}}.
// While a Listen is in progress for this seat, only {type:"pick"} is offered.
export function legalActions(state, seatIdx = state.turn) {
  const seat = state.seats[seatIdx];
  const out = [];
  const no = (type, why, extra = {}) => out.push({ type, ok: false, why, ...extra });
  const yes = (type, extra = {}) => out.push({ type, ok: true, ...extra });
  if (!canAct(state, seatIdx)) return out;
  if (seat.talk) {
    const st = LISTEN_SETS[seat.talk.set].steps[seat.talk.step];
    yes("pick", { to: seat.talk.to, set: seat.talk.set, step: seat.talk.step, options: st.options.length });
    return out;
  }
  const frozenMates = state.seats.filter((s) => s.frozen);
  const others = state.seats.filter((s) => s !== seat && !s.frozen);
  // revive
  for (const f of frozenMates) {
    if (seat.hasRevived) no("revive", "You already brought someone back this winter.", { to: f.idx });
    else if (f.revivedOnce) no("revive", `${f.name} was already brought back once.`, { to: f.idx });
    else if (Math.floor(seat.res.health * RULES.revive.share) < 1) no("revive", "You need at least 2 Health to share.", { to: f.idx });
    else if (seat.res.time < RULES.revive.time) no("revive", `Bringing someone back takes ${RULES.revive.time} Time.`, { to: f.idx });
    else yes("revive", { to: f.idx, share: reviveShare(seat) });
  }
  const once = (type) => (RULES.oncePerTurn || []).includes(type) && seat.used[type] > 0;
  if (RULES.dealtCard) { /* the Event card is dealt at the start of the turn; it is not a choice */ }
  else if (once("draw")) no("draw", "One Event card a turn.");
  else yes("draw");
  // support actions
  for (const kind of SUPPORT_ORDER) {
    const targets = SUPPORT[kind].self ? [seat, ...others] : others;
    const plans = {}; let why = null;
    for (const o of targets) { const p = supportPlan(state, seatIdx, kind, o.idx); if (p.ok) plans[o.idx] = p; else why ||= p.why; }
    const to = Object.keys(plans).map(Number);
    if (to.length) yes("support", { kind, to, plans });
    else no("support", others.length || SUPPORT[kind].self ? why || "Nobody needs that right now." : "Nobody to help.", { kind });
  }
  const lc = RULES.listen.listener;
  if (others.length === 0) no("listen", "Nobody to listen to.");
  else if (seat.res.time < lc.time) no("listen", `Listening takes ${lc.time} Time.`);
  else yes("listen", { to: others.map((o) => o.idx) });
  if (seat.res.time < seat.meditationCost) no("meditate", `Meditation takes ${seat.meditationCost} Time.`);
  else yes("meditate", { cost: seat.meditationCost });
  for (const a of Object.values(ACTIVITIES)) {
    const short = Object.entries(a.cost).filter(([k, v]) => seat.res[k] < v);
    if (short.length) no("activity", `Needs ${short.map(([k, v]) => `${v} ${cap(k)}`).join(" and ")}.`, { card: a.id });
    else yes("activity", { card: a.id });
  }
  for (const c of Object.values(COMMUNITY)) {
    const short = Object.entries(c.cost).filter(([k, v]) => seat.res[k] < v);
    const guests = others.filter((o) => canJoin(state, o, c, false));
    const paid = others.filter((o) => canJoin(state, o, c, true));
    // hostPays: offered when someone could only come if the host pays; the host then pays every guest's Money share
    const hostPays = (c.cost.money || 0) > 0 && paid.length > guests.length && seat.res.money >= (c.cost.money || 0) * (1 + paid.length) && !short.length
      ? { guests: paid.map((o) => o.idx), cost: (c.cost.money || 0) * paid.length } : null;
    if (short.length) no("community", `Needs ${short.map(([k, v]) => `${v} ${cap(k)}`).join(" and ")}.`, { card: c.id });
    else if (!guests.length && !hostPays) no("community", "Nobody can come right now.", { card: c.id });
    else yes("community", { card: c.id, guests: guests.map((o) => o.idx), hostPays });
  }
  if (seat.rest.cooldown > 0) no("rest", `You can rest again in ${seat.rest.cooldown} turn${seat.rest.cooldown === 1 ? "" : "s"}.`);
  else yes("rest");
  return out;
}
const cap = resName;   // resource key -> what players read ("ability" -> "Motivation")
// A guest comes to a get-together when they have the Time and either the host pays their Money share, or they can pay it and
// still pay this round's Money cost (RULES: nobody is pushed short by an invitation).
function canJoin(state, seat, c, hostPays) {
  if (seat.res.time < (c.cost.time || 0)) return false;
  for (const [k, v] of Object.entries(c.cost)) if (k !== "time" && k !== "money" && seat.res[k] < v) return false;
  const m = c.cost.money || 0;
  if (!m || hostPays) return true;
  return seat.res.money - m >= (RULES.guestKeepsNeeds === false ? 0 : needsFor(state, seat).money);
}

// Bring a frozen neighbor back: what the giver shares (rules.js RULES.revive: half their Health and half their Motivation).
export function reviveShare(seat) {
  return { health: Math.floor(seat.res.health * RULES.revive.share), ability: Math.floor(seat.res.ability * RULES.revive.share) };
}

// ---------- talks (Listen, pick by pick) ----------
// A talk dropped half-way (turn ended, someone froze). Walking away after hearing a reply still costs the listener its Time
// (RULES.listen.listener.time); no action is spent and nothing else happens.
function cancelTalk(state, seat, events, why) {
  if (!seat || !seat.talk) return;
  const heard = seat.talk.picks.length > 0 && why === "turn_end" && !seat.frozen;
  events.push({ type: "talk_cancel", from: seat.idx, to: seat.talk.to, why, picks: seat.talk.picks.length });
  seat.talk = null;
  if (heard) applyDelta(state, seat, { time: -RULES.listen.listener.time }, "listen", events);
}
function startTalk(state, seat, toIdx, events) {
  const to = state.seats[toIdx];
  const set = listenSetFor(state, toIdx, seat.idx);
  seat.talk = { to: toIdx, set, step: 0, picks: [] };
  const S = LISTEN_SETS[set];
  events.push({ type: "talk_start", from: seat.idx, to: toIdx, set, title: S.title, opener: S.opener || null, prompt: S.steps[0].prompt });
  void to;
}
// One pick. Returns true when the talk is over (the third step).
function pickTalk(state, seat, option, events) {
  const t = seat.talk;
  const S = LISTEN_SETS[t.set];
  const st = S.steps[t.step];
  const i = Number.isInteger(option) && option >= 0 && option < st.options.length ? option : 0;
  const opt = st.options[i];
  const to = state.seats[t.to];
  const good = !!opt.good;   // the line fits when it is the team's good option
  t.picks.push({ option: i, good });
  if (t.step === 0) { seat.heard = seat.heard || []; seat.heard.push({ to: t.to, set: t.set, r: state.round }); to.spoke = to.spoke || []; to.spoke.push(t.set); }   // listenSetFor: heard once a line was said
  const rp = { reply: opt.reply, beat: opt.beat, mood: opt.mood || "neutral" };
  t.step += 1;
  const next = t.step < S.steps.length ? S.steps[t.step].prompt : null;
  events.push({ type: "talk_pick", from: seat.idx, to: t.to, set: t.set, step: t.step - 1, option: i, good, ...rp, next });
  return t.step >= S.steps.length;
}
// The talk is over: Time, Motivation, grief, hearts (it lands with TALK_LANDS fitting lines of 3).
function finishTalk(state, seat, events) {
  const t = seat.talk; seat.talk = null;
  const to = state.seats[t.to];
  const S = LISTEN_SETS[t.set];
  // picks from an older save may also carry `reaction`; `good` is always there
  const fits = t.picks.filter((x) => x.good).length;
  applyDelta(state, seat, { time: -RULES.listen.listener.time }, "listen", events);
  const landed = fits >= TALK_LANDS;
  const perfect = fits === t.picks.length;
  const close = bondOf(state, seat.idx, to.idx) >= RULES.bond.close;
  const L = RULES.listen;
  let gain = landed ? Math.max(1, L.talker.ability + (close ? L.closeBonus : 0) + (byHumans(state).listenBonus || 0)) : 1;
  if (isDrained(state, seat)) gain = Math.floor(gain * (RULES.drained?.give ?? 1));
  const wasGrieving = isGrieving(to);
  const cause = to.grief.cause;
  if (gain) applyDelta(state, to, { ability: gain }, "listened", events);
  if (landed && byHumans(state).listenerBonus) applyDelta(state, seat, { ability: byHumans(state).listenerBonus }, "listened", events);
  if (landed && wasGrieving) { to.grief = { left: 0, cause: null }; events.push({ type: "grief_end", seat: to.idx, by: seat.idx }); }
  seat.stats.listened += 1; to.stats.listenedTo += 1;
  seat.stats.talks.n += 1; if (landed) seat.stats.talks.landed += 1; if (perfect) seat.stats.talks.perfect += 1;
  const close2 = landed ? S.close.warm : S.close.flat;
  events.push({ type: "listen", from: seat.idx, to: to.idx, good: fits, perfect, landed, wasGrieving, choices: t.picks.map((x) => x.option), set: t.set, gain, close: close2 });
  moment(state, { type: "listen", from: seat.idx, to: to.idx, landed, perfect, wasGrieving, cause });
  if (landed) bond(state, seat.idx, to.idx, 1, events);
}

// Pick-by-pick Listen for the server and the UI: listenStart opens the talk (no action spent yet), listenPick answers one step
// (returns that step's reply event; the third pick finishes the talk and spends the action). Same as act() with
// {type:"talk", to} and {type:"pick", option}. The one-shot {type:"listen", to, choices} also works (bots, sims).
export const listenStart = (state, idx, to) => act(state, idx, { type: "talk", to });
export const listenPick = (state, idx, option) => act(state, idx, { type: "pick", option });

// ---------- actions ----------
// act(state, seatIdx, action) -> events. Validates everything before changing anything; throws EngineError when the seat
// may not act now, has no actions left, or the action is not legal. The short form act(state, action) acts for state.turn.
// {type:"end"} is the same as endTurn(). The turn ends by itself when the last action is spent.
// Free moves: {type:"talk", to} and the first two {type:"pick", option}.
export function act(state, seatIdx, action) {
  if (typeof seatIdx === "object" && seatIdx !== null) { action = seatIdx; seatIdx = state.turn; }
  if (state.phase !== "play") fail("over", "The game is over.");
  if (!action || typeof action.type !== "string") fail("bad_action", "No action.");
  if (action.type === "end") return endTurn(state, seatIdx);
  const seat = state.seats[seatIdx];
  if (!seat) fail("seat", "No such seat.");
  if (!canAct(state, seatIdx)) fail(seat.human && seat.ended && !seat.frozen && state.turnPhase === "humans" ? "ended" : "not_your_turn", `${seat.name} can't act right now.`);
  if (seat.talk && action.type !== "pick") fail("talking", "Finish the conversation first.");
  const events = [];
  const legal = legalActions(state, seatIdx);
  const ok = (type, pred = () => true) => legal.some((l) => l.type === type && l.ok && pred(l));
  const no = (what) => fail("illegal", `${what} is not allowed right now.`);
  const toIdx = Number.isInteger(action.to) ? action.to : -1;
  const before = resSnap(state);
  let logged = { what: action.type, who: seatIdx };
  switch (action.type) {
    case "draw": {
      if (RULES.dealtCard) fail("illegal", "Your Event card is dealt at the start of your turn.");
      if (!ok("draw")) no("Event card");
      dealCard(state, seat, events);
      break;
    }
    case "support": {
      const kind = action.kind;
      if (!SUPPORT[kind]) fail("bad_action", "Unknown help " + kind);
      if (!ok("support", (l) => l.kind === kind && l.to.includes(toIdx))) no(SUPPORT[kind].title);
      const plan = supportPlan(state, seatIdx, kind, toIdx, typeof action.sink === "string" ? action.sink : undefined);
      if (!plan.ok) fail("illegal", plan.why);
      doSupport(state, seat, plan, events);
      logged = { what: "support", kind, who: seatIdx, whom: toIdx };
      break;
    }
    case "talk": {
      if (!ok("listen", (l) => l.to.includes(toIdx))) no("Listen");
      startTalk(state, seat, toIdx, events);
      return events;   // free until the last pick
    }
    case "pick": {
      if (!seat.talk) fail("illegal", "No conversation to answer.");
      if (!pickTalk(state, seat, Number.isInteger(action.option) ? action.option : 0, events)) return events;
      logged = { what: "listen", who: seatIdx, whom: seat.talk.to };
      finishTalk(state, seat, events);
      action = { type: "listen" };
      break;
    }
    case "listen": {
      if (!ok("listen", (l) => l.to.includes(toIdx))) no("Listen");
      startTalk(state, seat, toIdx, events);
      const raw = Array.isArray(action.choices) ? action.choices : [];
      for (let i = 0; seat.talk && seat.talk.step < LISTEN_SETS[seat.talk.set].steps.length; i++) pickTalk(state, seat, raw[i], events);
      logged = { what: "listen", who: seatIdx, whom: toIdx };
      finishTalk(state, seat, events);
      break;
    }
    case "community": {
      if (!ok("community", (l) => l.card === action.card)) no("That get-together");
      const c = COMMUNITY[action.card];
      const l = legal.find((x) => x.type === "community" && x.card === action.card && x.ok);
      const hostPays = !!action.hostPays;
      if (hostPays && !l.hostPays) fail("illegal", "Nobody needs you to pay for them, or you can't cover everyone.");
      const guests = (hostPays ? l.hostPays.guests : l.guests).map((i) => state.seats[i]);
      const d = {};
      for (const [k, v] of Object.entries(c.cost)) d[k] = -v;
      for (const [k, v] of Object.entries(c.gain)) d[k] = (d[k] || 0) + v;
      const gd = hostPays ? { ...d, money: (d.money || 0) + (c.cost.money || 0) } : d;
      if (gd.money === 0) delete gd.money;
      events.push({ type: "community", seat: seat.idx, card: c.id, guests: guests.map((o) => o.idx), hostPays });
      applyDelta(state, seat, d, `community:${c.id}`, events);
      if (hostPays) { const extra = (c.cost.money || 0) * guests.length; applyDelta(state, seat, { money: -extra }, `community:${c.id}:host`, events); seat.stats.hostPaid += guests.length; }
      for (const g of guests) applyDelta(state, g, gd, `community:${c.id}`, events);
      for (const g of guests) { bond(state, seat.idx, g.idx, c.bond || 1, events); g.stats.joined += 1; }   // c.bond: hearts per guest
      seat.stats.hosted += 1;
      moment(state, { type: "community", seat: seat.idx, card: c.id, guests: guests.map((o) => o.idx), hostPays });
      logged = { what: "community", who: seatIdx, id: c.id, whom: guests.map((o) => o.idx), hostPays: hostPays || undefined };
      break;
    }
    case "meditate": {
      if (!ok("meditate")) no("Meditation");
      applyDelta(state, seat, { time: -seat.meditationCost, health: RULES.meditation.health }, "meditate", events);
      seat.stats.meditations += 1;
      events.push({ type: "meditate", seat: seat.idx });
      break;
    }
    case "activity": {
      if (!ok("activity", (l) => l.card === action.card)) no("That activity");
      const a = ACTIVITIES[action.card];
      const d = {};
      for (const [k, v] of Object.entries(a.cost)) d[k] = -(v);
      for (const [k, v] of Object.entries(a.gain || {})) d[k] = (d[k] || 0) + v;
      applyDelta(state, seat, d, `activity:${a.id}`, events);
      if (a.salary) seat.salaryBonus += a.salary;
      events.push({ type: "activity", seat: seat.idx, card: a.id, salary: a.salary || 0 });
      logged = { what: "activity", who: seatIdx, id: a.id };
      break;
    }
    case "rest": {
      if (!ok("rest")) no("Rest");
      applyDelta(state, seat, { ...RULES.rest.gain }, "rest", events);
      seat.rest.cooldown = RULES.rest.cooldown + 1;   // counted down at the start of every round (one turn each)
      seat.stats.rests += 1;
      events.push({ type: "rest", seat: seat.idx });
      break;
    }
    case "revive": {
      if (!ok("revive", (l) => l.to === toIdx)) no("Bringing them back");
      const to = state.seats[toIdx];
      const share = reviveShare(seat);
      seat.res.health -= share.health; seat.res.ability -= share.ability; seat.res.time -= RULES.revive.time;
      to.res.health += share.health; to.res.ability += share.ability;
      to.frozen = false; to.revivedOnce = true; to.rescueLeft = 0; to.rescueBy = []; to.stats.revivedBy = seat.idx;
      seat.hasRevived = true; seat.stats.revived += 1;
      seat.stats.gave.ability += share.ability; to.stats.received.ability += share.ability;
      events.push({ type: "revive", from: seat.idx, to: to.idx, share });
      moment(state, { type: "revive", from: seat.idx, to: to.idx, share });
      bond(state, seat.idx, to.idx, 2, events);
      // the one brought back sits out the rest of this phase (a townsperson revived in the human phase still plays in theirs)
      to.actionsLeft = 0; to.ended = true; to.used = {};
      logged = { what: "revive", who: seatIdx, whom: toIdx };
      break;
    }
    case "give": case "medicine": fail("illegal", "v5 has no Give: use a support action (meal, groceries, bill, ride, fix, gift).");
    // eslint-disable-next-line no-fallthrough
    default: fail("bad_action", "Unknown action " + action.type);
  }
  logPush(state, { ...logged, d: diffRes(state, before) });
  seat.used[action.type] = (seat.used[action.type] || 0) + 1;
  state.turnCount += 1;
  if (state.phase === "over") { sync(state); return events; }
  if (!seat.frozen) {
    seat.actionsLeft -= 1;
    events.push({ type: "acted", seat: seat.idx, action: action.type, actionsLeft: seat.actionsLeft });
    if (seat.actionsLeft <= 0) closeTurn(state, seat, events);
  }
  sync(state);
  return events;
}

function doSupport(state, giver, plan, events) {
  const S = SUPPORT[plan.kind];
  const to = state.seats[plan.to];
  const self = giver === to;
  // tone (support_lines.js): help they needed -> "plus"; unneeded help from someone they barely know -> "minus"; otherwise "zero"
  const tone = self ? "zero" : plan.cond || isShort(state, to) ? "plus" : bondOf(state, giver.idx, to.idx) < 1 ? "minus" : "zero";
  const cost = {};
  if (plan.cost.money) cost.money = -plan.cost.money;
  if (plan.cost.time) cost.time = -plan.cost.time;
  if (Object.keys(cost).length) applyDelta(state, giver, cost, `support:${plan.kind}`, events);
  const sink = plan.sink ? to.sinks.find((k) => k.id === plan.sink) : null;
  if (sink && plan.pay) sink.covered = (sink.covered || 0) + plan.pay;
  // Motivation to the one helped: the kind's own, cut when the giver is drained
  let mot = S.motivation || 0;
  if (mot > 0 && isDrained(state, giver)) mot = Math.floor(mot * (RULES.drained?.give ?? 1));
  const gain = {};
  if (mot) gain.ability = mot;
  if (S.time) gain.time = S.time;
  if (plan.cond) gain.health = RULES.medicine.health;
  if (Object.keys(gain).length) applyDelta(state, to, gain, `supported:${plan.kind}`, events);
  if (S.giverMotivation && !self) applyDelta(state, giver, { ability: S.giverMotivation }, `support:${plan.kind}`, events);
  if (plan.cond) {
    to.condition = null;
    removeSink(state, to, sink.id, events, giver.idx);
    events.push({ type: "condition_end", seat: to.idx, id: plan.cond, by: giver.idx });
    giver.stats.cared += 1; to.stats.caredFor += 1;
  } else if (S.removes && sink) removeSink(state, to, sink.id, events, giver.idx);
  const st = giver.stats.support[plan.kind];
  if (!self) {
    st.n += 1;
    to.stats.supported += 1;
    giver.stats.paidFor += plan.pay || (plan.cond ? plan.cost.money : 0);
  }
  const line = supportLine(plan.kind, to.archetype, self, tone);   // per neighbor × kind (support_lines.js)
  events.push({ type: "support", from: giver.idx, to: to.idx, kind: plan.kind, sink: plan.sink, label: sink ? sink.label : null, pay: plan.pay, cost: plan.cost, line, self });
  moment(state, { type: "support", from: giver.idx, to: to.idx, kind: plan.kind, label: sink ? sink.label : null });
  if (!self) bond(state, giver.idx, to.idx, S.bond || 0, events);
}

export const townHealth = (state) => state.seats.reduce((a, s) => a + s.res.health, 0);

// ---------- what a viewer may see ----------
// A deep copy without deck order and the RNG state. viewer = their seat index (-1: a spectator); every seat sees the same.
// Also drops fields an older save may carry (state.hidden, state.guesses, seat.tells). Engine functions
// that a client calls (legalActions, needsFor, supportPlan) work on it.
export function publicView(state, viewer = -1) {
  const o = clone(state);
  delete o.rngState;
  delete o.hidden; delete o.guesses;
  for (const s of o.seats) { s.deck = s.deck.map(() => null); delete s.tells; }
  void viewer;
  return o;
}
// Events for a viewer: snapshots go through publicView.
export function publicEvents(events, viewer = -1) {
  return events.map((e) => (e.snap ? { ...e, snap: publicView(e.snap, viewer) } : e));
}
