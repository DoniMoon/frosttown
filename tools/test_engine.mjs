import assert from "node:assert/strict";
import { createGame, nextStep, advance, act, endTurn, awaitingSeats, actionsLeft, playTurn, legalActions, needsFor, RULES, townHealth, LISTEN_SETS, EngineError } from "../web/js/engine/state.js";
import * as E from "../web/js/engine/state.js";
import { aiDecide } from "../web/js/engine/ai.js";
import { scoreOf, scoreBreakdown } from "../web/js/engine/score.js";
const seats = [{ archetype: "white", human: true }, { archetype: "blue" }, { archetype: "student" }, { archetype: "elder" }];
const AP = RULES.actionsPerTurn;
const TPT = RULES.timePerTurn || 0;                           // Time every living seat gets as its turn opens
const go = (s) => advance(s, aiDecide);                       // run townsfolk + round ends until a human decides
const draws = () => ({ type: "draw" });
const drawPolicy = (s, i) => (legalActions(s, i).find((l) => l.type === "draw" && l.ok) ? { type: "draw" } : { type: "end" });
const rejects = (fn, code) => assert.throws(fn, (e) => e instanceof EngineError && (!code || e.code === code));
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
// finish the human's turn (if any) then let the town play until the human is up again
const nextHumanTurn = (s, i = 0) => { if (awaitingSeats(s).includes(i)) endTurn(s, i); return go(s); };

assert.equal(AP, 2);
// The rule tests below use the Event card as a chosen action ("draw"); the dealt card (RULES.dealtCard)
// is switched off for them and tested on its own further down, where it is switched back on for the full games and replays.
const DEALT = RULES.dealtCard; RULES.dealtCard = false;
const SP0 = RULES.sinkProfile; RULES.sinkProfile = "flat";   // the rule checks below use the flat Money totals (the default profile is per archetype)
// ---- round start: salary for everyone, then the human phase
let s = createGame({ seed: 7, seats });
let ev = go(s);
assert.deepEqual(awaitingSeats(s), [0]); assert.equal(s.needAction, true); assert.equal(s.turn, 0); assert.equal(actionsLeft(s, 0), AP);
assert.equal(s.seats[0].res.money, 35, "salary paid at round start");
assert.equal(s.seats[1].res.money, 28, "townsfolk paid at round start too");
assert.equal(TPT, 1);
assert.deepEqual(s.seats.map((x) => x.res.time), [10 + TPT, 10 + TPT, 15 + TPT, 20 + TPT], "every seat gets its turn's Time at round start");
assert.ok(ev.some((e) => e.type === "res" && e.reason === "turn_time" && e.seat === 2 && e.delta.time === TPT), "a turn_time event per seat (the Student has no salary)");
{ const f = createGame({ seed: 7, seats }); f.seats[3].frozen = true; f.seats[3].res.health = 0; nextStep(f);
  assert.equal(f.seats[3].res.time, 20, "a frozen seat gets no Time"); assert.equal(f.seats[0].res.time, 10 + TPT); }
assert.ok(ev.some((e) => e.type === "phase" && e.phase === "humans"));
// ---- 2 actions: one Event card, then something else; the turn ends by itself after the second
ev = act(s, 0, draws());
assert.ok(ev.some((e) => e.type === "card")); assert.equal(actionsLeft(s, 0), 1); assert.deepEqual(awaitingSeats(s), [0]);
assert.equal(legalActions(s, 0).find((l) => l.type === "draw").ok, false, "one Event card a turn");
let snapshot = JSON.stringify(s);
rejects(() => act(s, 0, draws()), "illegal");
assert.equal(JSON.stringify(s), snapshot, "illegal act changes nothing");
rejects(() => act(s, 1, draws()), "not_your_turn");
rejects(() => act(s, 0, { type: "fly" }), "bad_action");
rejects(() => act(s, 0, { type: "give", to: 0, amounts: { money: 1 } }), "illegal");
assert.equal(JSON.stringify(s), snapshot);
ev = act(s, 0, { type: "meditate" });
assert.ok(ev.some((e) => e.type === "turn_end" && e.seat === 0), "turn ends after the last action");
assert.deepEqual(awaitingSeats(s), []); rejects(() => act(s, 0, { type: "meditate" }));
rejects(() => endTurn(s, 0));
// ---- neighbor phase: townsfolk in seat order, AP actions each (or fewer), then the round ends
ev = go(s);
assert.equal(s.round, 2);
const starts = ev.filter((e) => e.type === "turn_start").map((e) => e.seat);
assert.deepEqual(starts.slice(0, 3), [1, 2, 3], "neighbors in seat order");
for (const i of [1, 2, 3]) {
  const n = ev.filter((e) => e.type === "acted" && e.seat === i).length;
  assert.ok(n >= 1 && n <= AP, `seat ${i} took ${n} actions`);
}
const ord = ev.map((e) => e.type);
assert.ok(ord.indexOf("round_end") > ord.lastIndexOf("acted"), "round end after the neighbors");
for (const x of s.seats) assert.ok(x.res.money >= 0 && x.res.time >= 0);
// ---- early end: End turn after one action
ev = act(s, 0, { type: "support", kind: "gift", to: 2 });
assert.equal(s.seats[0].stats.support.gift.n, 1); assert.equal(actionsLeft(s, 0), 1);
ev = endTurn(s, 0);
assert.equal(ev[0].type, "turn_end"); assert.equal(ev[0].early, 1); assert.deepEqual(awaitingSeats(s), []);
// end turn without acting at all
go(s); assert.equal(s.round, 3);
ev = act(s, 0, { type: "end" }); assert.equal(ev[0].early, AP);
// ---- rest: one action, cooldown counts rounds (one turn each), no second rest in the same turn
go(s);
const t0 = s.seats[0].res.time; act(s, 0, { type: "rest" });
assert.equal(s.seats[0].res.time, t0 + RULES.rest.gain.time);
assert.equal(legalActions(s, 0).find((l) => l.type === "rest").ok, false, "no second rest this turn");
for (let k = 1; k <= RULES.rest.cooldown; k++) {
  nextHumanTurn(s);
  assert.equal(s.seats[0].rest.cooldown, RULES.rest.cooldown + 1 - k);
  assert.equal(legalActions(s, 0).find((l) => l.type === "rest").ok, false, `rest still cooling down after ${k} turns`);
}
nextHumanTurn(s); assert.equal(legalActions(s, 0).find((l) => l.type === "rest").ok, true, "rest back after the cooldown");
// ---- challenge arrives at round 4 and lasts 3 rounds; recovery follows
s = createGame({ seed: 7, seats });
let guard = 0;
while (s.round < 4 && guard++ < 50) playTurn(s, aiDecide);
assert.ok(s.challenge, "challenge active at round 4"); assert.equal(s.challenge.left, 3);
while (s.round < 7 && s.phase === "play" && guard++ < 500) playTurn(s, aiDecide);
assert.equal(s.challenge, null); assert.equal(s.challengesDone, 1);

// ---- the human phase waits for every living human; order of their actions is free
const two = [{ archetype: "white", human: true }, { archetype: "blue", human: true }, { archetype: "student" }, { archetype: "elder" }];
s = createGame({ seed: 21, seats: two });
go(s);
assert.deepEqual(awaitingSeats(s), [0, 1]);
act(s, 1, draws()); act(s, 0, { type: "meditate" }); act(s, 1, { type: "meditate" });
assert.deepEqual(awaitingSeats(s), [0], "seat 1 done after two actions, seat 0 still deciding");
ev = go(s); assert.deepEqual(ev, [], "nothing automatic happens while a human decides");
assert.equal(nextStep(s, aiDecide).length, 0);
assert.ok(!s.seats.slice(2).some((x) => !x.ended), "townsfolk wait");
act(s, 0, draws());
assert.deepEqual(awaitingSeats(s), []);
ev = go(s); assert.equal(s.round, 2); assert.deepEqual(awaitingSeats(s), [0, 1]);
// 4 humans, no townsfolk
s = createGame({ seed: 22, seats: seats.map((x) => ({ ...x, human: true })) });
go(s); assert.deepEqual(awaitingSeats(s), [0, 1, 2, 3]);
for (const i of [3, 1, 0, 2]) endTurn(s, i);
go(s); assert.equal(s.round, 2); assert.deepEqual(awaitingSeats(s), [0, 1, 2, 3]);
// 0 humans: the whole game runs on its own
s = createGame({ seed: 23, seats: seats.map((x) => ({ ...x, human: false })) });
go(s); assert.equal(s.phase, "over");

// ---- freeze + revive (revive is one action; the one brought back sits out the rest of the phase)
s = createGame({ seed: 11, seats });
go(s);
s.seats[1].res.health = 1; s.seats[1].res.time = 0; s.seats[1].res.money = 0; s.seats[1].res.ability = 0; s.seats[1].baseSalary = 0;
endTurn(s, 0); advance(s, drawPolicy);
assert.equal(s.seats[1].frozen, true, "blue froze at round end");
assert.equal(s.phase, "play", "rescue window open"); assert.deepEqual(s.seats[1].rescueBy, [0, 2, 3]);
const rev = legalActions(s, 0).find((l) => l.type === "revive" && l.ok); assert.ok(rev && rev.to === 1);
const h = s.seats[0].res.health;
act(s, 0, { type: "revive", to: 1 });
assert.equal(s.seats[1].frozen, false); assert.equal(s.seats[1].res.health, Math.floor(h / 2)); assert.equal(s.seats[0].res.health, h - Math.floor(h / 2));
assert.equal(s.seats[1].revivedOnce, true); assert.equal(s.seats[0].hasRevived, true); assert.equal(actionsLeft(s, 0), 1);
ev = act(s, 0, draws());
ev = advance(s, drawPolicy);
assert.ok(ev.some((e) => e.type === "turn_start" && e.seat === 1), "a townsperson brought back in the human phase still plays its turn");
// nobody comes: loss once every other neighbor has had a turn
s = createGame({ seed: 12, seats });
go(s); s.seats[1].res = { time: 0, money: 0, ability: 0, health: 1 }; s.seats[1].baseSalary = 0;
s.seats[1].deck = ["quiet", ...s.seats[1].deck.filter((id) => id !== "quiet")];   // freezes at the round end, not at a card
endTurn(s, 0); advance(s, drawPolicy);
assert.equal(s.seats[1].frozen, true);
endTurn(s, 0); assert.equal(s.phase, "play"); assert.deepEqual(s.seats[1].rescueBy, [2, 3]);
advance(s, drawPolicy);
assert.equal(s.phase, "over"); assert.equal(s.result.win, false); assert.match(s.result.reason, /nobody came/);
assert.equal(s.round, 2, "lost during round 2, after the last neighbor's turn");
// a human who freezes mid-turn drops out of the human phase
s = createGame({ seed: 24, seats: two }); go(s);
s.seats[0].res.health = 1;
const sc = s.seats[0].deck; s.seats[0].deck = ["accident", ...sc.filter((id) => id !== "accident")];
ev = act(s, 0, draws());
assert.equal(s.seats[0].frozen, true); assert.deepEqual(awaitingSeats(s), [1]);
assert.ok(ev.some((e) => e.type === "turn_end" && e.seat === 0 && e.skipped === "frozen"));
assert.ok(legalActions(s, 1).find((l) => l.type === "revive" && l.ok && l.to === 0));

// ---- listen on a grieving neighbor ends grief when the lines land
s = createGame({ seed: 13, seats }); go(s);
s.seats[1].grief = { left: 3, cause: "divorce" };   // option 0 is the fitting line of every step
const ab13 = s.seats[1].res.ability;
act(s, 0, { type: "listen", to: 1, choices: [0, 0, 0] });
assert.equal(s.seats[1].grief.left, 0); assert.equal(s.seats[1].res.ability, ab13 + RULES.listen.talker.ability);
assert.equal(s.bonds[0][1], 1); assert.equal(s.seats[0].res.time, 10 + TPT - RULES.listen.listener.time);
s = createGame({ seed: 13, seats }); go(s); s.seats[1].grief = { left: 3, cause: "divorce" };
{ const a0 = s.seats[1].res.ability;
  ev = act(s, 0, { type: "listen", to: 1, choices: [2, 1, 0] });   // two misses and one fit: the talk does not land
  const li = ev.find((e) => e.type === "listen");
  assert.equal(li.set, "divorce_blue"); assert.equal(li.good, 1); assert.equal(li.landed, false);
  assert.equal(s.seats[1].grief.left, 3); assert.equal(s.seats[1].res.ability, a0 + 1, "a talk that did not land still gives 1"); assert.equal(s.bonds[0][1], 0); }
s = createGame({ seed: 13, seats }); go(s); s.seats[1].grief = { left: 3, cause: "divorce" };
{ const a0 = s.seats[1].res.ability;
  ev = act(s, 0, { type: "listen", to: 1, choices: [0, 2, 0] });   // two fits of three: it lands (TALK_LANDS), not a perfect talk
  const li = ev.find((e) => e.type === "listen"); assert.equal(li.landed, true); assert.equal(li.perfect, false); assert.equal(E.TALK_LANDS, 2);
  assert.equal(s.seats[1].grief.left, 0); assert.equal(s.seats[1].res.ability, a0 + RULES.listen.talker.ability, "the same gain whether two or three lines fit"); }
// ---- Time is not a round cost and cannot be given
s = createGame({ seed: 14, seats }); go(s);
assert.equal(needsFor(s).time, undefined); assert.equal(needsFor(s, s.seats[0]).time, undefined);
rejects(() => act(s, 0, { type: "give", to: 1, amounts: { time: 5, money: 2 } }), "illegal");
endTurn(s, 0); advance(s, drawPolicy);
for (const x of s.seats) assert.ok(x.res.time >= 5, "nobody paid Time at round end");
// ---- "Pay a bill" on a doctor's bill ends a condition
const sick = (seat, id) => { seat.condition = { id, left: 3 }; seat.sinks.push({ id: "cond_" + id, label: "Physio", kind: "medical", amount: 1, src: "condition", covered: 0, cond: id }); };
s = createGame({ seed: 15, seats }); go(s);
sick(s.seats[2], "leg"); s.seats[2].res.health = 10;
{ const bill = legalActions(s, 0).find((l) => l.type === "support" && l.kind === "bill");
  assert.ok(bill.ok && bill.to.includes(2) && bill.plans[2].cond === "leg");
  assert.ok(!bill.to.includes(1), "nobody else has a medical or heating bill"); }
const m0 = s.seats[0].res.money;
act(s, 0, { type: "support", kind: "bill", to: 2 });
assert.equal(s.seats[2].condition, null); assert.equal(s.seats[2].res.health, 10 + RULES.medicine.health); assert.equal(s.seats[0].res.money, m0 - RULES.medicine.money);
assert.ok(!s.seats[2].sinks.some((k) => k.cond), "the bill is gone");
// untreated condition costs 1 Health a round
s = createGame({ seed: 15, seats }); go(s); sick(s.seats[0], "flu");
endTurn(s, 0); advance(s, drawPolicy);
assert.ok(s.seats[0].res.health <= 19);
// ---- community activity, everyone who can pay joins and gains
s = createGame({ seed: 16, seats }); go(s);
s.seats[3].res.money = 0;
const ab = s.seats.map((x) => x.res.ability);
ev = act(s, 0, { type: "community", card: "picnic" });
assert.deepEqual(ev.find((e) => e.type === "community").guests, [1, 2]);
assert.equal(s.seats[0].res.ability, ab[0] + 2); assert.equal(s.seats[1].res.ability, ab[1] + 2); assert.equal(s.seats[3].res.ability, ab[3]);
assert.equal(s.bonds[0][1], 1); assert.equal(s.bonds[0][3], 0);
// ---- close neighbors cover one missing need at round end
s = createGame({ seed: 17, seats }); go(s);
s.bonds[0][2] = s.bonds[2][0] = 2; const h2 = s.seats[2].res.health;
endTurn(s, 0);
ev = [];
while (s.round === 1) { const e = nextStep(s, (st, i) => ({ type: "end" })); if (e.some((x) => x.type === "phase" && x.phase === "neighbors")) s.seats[2].res.money = RULES.needs.money - 1; ev.push(...e); }
assert.ok(ev.some((e) => e.type === "cover" && e.from === 0 && e.to === 2)); assert.ok(s.seats[2].res.health >= h2);

// ---- the Event card is dealt free at the start of every turn; "draw" is not a chosen action
RULES.dealtCard = DEALT;
RULES.sinkProfile = SP0;
if (RULES.dealtCard) {
  s = createGame({ seed: 41, seats }); ev = go(s);
  const cardEv = ev.filter((e) => e.type === "card");
  assert.deepEqual(cardEv.map((e) => e.seat), [0], "the human's card is dealt when the human phase opens");
  assert.ok(ev.findIndex((e) => e.type === "card") > ev.findIndex((e) => e.type === "turn_start" && e.seat === 0), "after their turn_start");
  assert.equal(s.seats[0].stats.drew, 1); assert.equal(actionsLeft(s, 0), AP, "the card costs no action");
  assert.ok(!legalActions(s, 0).some((l) => l.type === "draw"), "draw is not offered");
  rejects(() => act(s, 0, draws()), "illegal");
  act(s, 0, { type: "meditate" }); act(s, 0, { type: "support", kind: "gift", to: 2 });
  assert.deepEqual(awaitingSeats(s), [], "two chosen actions, then the turn ends");
  ev = go(s);
  for (const i of [1, 2, 3]) {
    const t = ev.findIndex((e) => e.type === "turn_start" && e.seat === i);
    assert.equal(ev[t + 1].type === "card" || ev[t + 1].type === "reshuffle", true, `seat ${i}'s card comes with its turn`);
    assert.equal(s.seats[i].stats.drew, 1);
  }
  // a frozen seat is dealt nothing; a card that freezes its holder ends that holder's turn
  s = createGame({ seed: 44, seats: two }); go(s); endTurn(s, 0); endTurn(s, 1);
  s.seats[1].res.health = 1; s.seats[1].deck = ["accident", ...s.seats[1].deck.filter((id) => id !== "accident")];
  ev = go(s);
  assert.equal(s.seats[1].frozen || s.phase === "over", true, "the accident froze seat 1 at its card");
  if (s.phase === "play") {
    assert.ok(!awaitingSeats(s).includes(1), "seat 1's turn ended with its freeze");
    // nobody brings them back: they stay frozen and are not dealt a card in the neighbor phase or later
    const d = s.seats[1].stats.drew; endTurn(s, 0); advance(s, () => ({ type: "end" }));
    assert.equal(s.seats[1].stats.drew, d, "frozen seats are not dealt cards");
  }
}
// ---- the number of people at the table changes round needs (RULES.byHumans)
{
  const one = createGame({ seed: 43, seats }), four = createGame({ seed: 43, seats: seats.map((x) => ({ ...x, human: true })) });
  const d = (RULES.byHumans?.[4]?.needs?.money) || 0;
  assert.equal(needsFor(four).money, needsFor(one).money + d);
}
// ---- determinism: replaying the recorded (seat, move) log on the same seed gives the same game
function recordGame(seed, seatsSpec, pick) {
  const g = createGame({ seed, seats: seatsSpec }); const log = [];
  for (let k = 0; k < 2000 && g.phase === "play"; k++) {
    go(g);
    const aw = awaitingSeats(g); if (!aw.length) continue;
    const idx = aw[(k * 7 + g.round) % aw.length];          // interleave the humans
    let a = pick(g, idx, k);
    try { act(g, idx, a); } catch (e) { if (!(e instanceof EngineError)) throw e; a = { type: "end" }; endTurn(g, idx); }
    log.push([idx, a]);
  }
  return { g, log };
}
function replay(seed, seatsSpec, log) {
  const g = createGame({ seed, seats: seatsSpec });
  let g2 = g;
  for (const [idx, a] of log) {
    g2 = JSON.parse(JSON.stringify(g2));                       // the server may persist / clone between moves
    go(g2); if (a.type === "end") endTurn(g2, idx); else act(g2, idx, a);
  }
  go(g2); return g2;
}
const mixed = (g, idx, k) => (k % 5 === 4 ? { type: "end" } : aiDecide(g, idx));
for (const [seed, spec] of [[31, two], [32, seats], [33, seats.map((x) => ({ ...x, human: true }))]]) {
  const { g, log } = recordGame(seed, spec, mixed);
  assert.equal(g.phase, "over");
  same(replay(seed, spec, log), g);
  same(JSON.parse(JSON.stringify(g)), g);                    // plain JSON all the way down
}

// ---- full games with AI everywhere end in 18 rounds or a loss, never throw, resources never negative
let wins = 0;
for (let seed = 1; seed <= 60; seed++) {
  s = createGame({ seed, seats });
  let k = 0;
  while (s.phase === "play" && k++ < 2000) playTurn(s, aiDecide);
  assert.equal(s.phase, "over", "game ends " + seed);
  for (const x of s.seats) for (const r of Object.values(x.res)) assert.ok(r >= 0);
  if (s.result.win) { wins++; assert.equal(s.round, 18); assert.equal(s.rounds, 18); assert.equal(s.challengesDone, 3); assert.equal(s.result.townHealth, townHealth(s)); }
  assert.ok(s.log.length <= RULES.logCap, "log capped");
  const b = scoreBreakdown(s);
  assert.ok(Number.isInteger(scoreOf(s)) && scoreOf(s) >= 0); assert.equal(b.total, scoreOf(s));
}
assert.ok(wins > 30, "the helping town mostly wins: " + wins);
// ---- score: the parts add up; a lost winter scores its rounds only, a won one always beats any lost one
{
  const { SCORE } = await import("../web/js/engine/score.js");
  let lost = null, won = null;
  for (let seed = 1; seed <= 200 && !(lost && won); seed++) {
    const g = createGame({ seed, seats: [{ archetype: "white", human: true }, { archetype: "blue" }, { archetype: "student" }, { archetype: "elder" }] });
    for (let k = 0; g.phase === "play" && k < 3000; k++) playTurn(g, seed % 2 ? aiDecide : drawPolicy, { aiPolicy: aiDecide });
    if (g.result.win) won ||= g; else lost ||= g;
  }
  for (const g of [lost, won].filter(Boolean)) { const b = scoreBreakdown(g); assert.equal(b.parts.reduce((a, p) => a + p.value, 0), b.total); }
  if (lost) { const b = scoreBreakdown(lost); assert.equal(b.parts.find((p) => p.key === "rounds").value, SCORE.round * (lost.round - 1), "a lost winter scores the rounds it got through");
    assert.deepEqual(b.parts.map((p) => p.key), ["rounds", "win"], "never health / unpaid"); }
  if (won) assert.ok(scoreOf(won) > SCORE.round * (RULES.rounds - 1), "a won winter beats any lost one");
}
// ---- every listening conversation has three steps with exactly one fitting option, replies and notes
for (const [id, set] of Object.entries(LISTEN_SETS)) {
  assert.equal(set.steps.length, 3, id);
  for (const st of set.steps) { assert.equal(st.options.filter((o) => o.good).length, 1); assert.ok(st.options[0].good, "the textbook line is stored first"); for (const o of st.options) { assert.ok(o.text && o.reply); assert.equal(o.tag, undefined, id + ": no personality move tags"); if (!o.good) assert.ok(o.why); } }
}


// ======================= lengths, sinks and support, talks, log, backstories, achievements =======================
{
  const { publicView, publicEvents, listenStart, listenPick, supportPlan, sinkTotal, LENGTHS, SUPPORT, SUPPORT_ORDER } = E;
  const { CHALLENGES, CHALLENGE_SINKS, SINKS } = await import("../web/js/engine/rules.js");
  const { evaluateAchievements, ACHIEVEMENTS, RETIRED_ACHIEVEMENTS } = await import("../web/js/engine/achievements.js");
  const { SCORE, SCORE_TEXT } = await import("../web/js/engine/score.js");
  const { BACKSTORIES } = await import("../web/js/engine/backstory.js");
  const { buildDeck } = await import("../web/js/engine/cards.js");
  const runAll = (g, pol = aiDecide) => { for (let k = 0; g.phase === "play" && k < 4000; k++) playTurn(g, pol, { aiPolicy: aiDecide }); return g; };

  // ---- lengths: 1/2/3 challenges, 8/12/18 rounds, the last challenge on the last three rounds; backstories only in Long
  for (const [len, R, C] of [["short", 8, 1], ["standard", 12, 2], ["long", 18, 3]]) {
    const g = createGame({ seed: 5, seats, length: len });
    assert.equal(g.length, len); assert.equal(g.rounds, R); assert.equal(g.challengesTotal, C); assert.equal(g.backstories, len === "long");
    assert.equal(g.challengeRounds.at(-1) + RULES.challengeLength - 1, R, "the last challenge ends the winter");
    let wonOnce = false;
    for (let seed = 1; seed <= 12; seed++) {
      const h = runAll(createGame({ seed, seats, length: len }));
      if (h.result.win) { wonOnce = true; assert.equal(h.round, R); assert.equal(h.challengesDone, C); assert.equal(h.challengesSeen.length, C); }
      else assert.ok(h.round <= R);
      if (len !== "long") assert.equal(h.album.filter((m) => m.type === "backstory").length, 0, "no backstories outside Long");
    }
    assert.ok(wonOnce, len + ": the town can win");
  }
  assert.throws(() => createGame({ seed: 1, seats, length: "epic" }));
  assert.equal(createGame({ seed: 1, seats }).length, "long", "default length = the v4 winter");

  // ---- Motivation: display name; drained halves what you give
  assert.equal(E.RES.includes("ability"), true);
  assert.equal((await import("../web/js/engine/rules.js")).resName("ability"), "Motivation");

  // (these checks use the flat profile; the per-archetype profile is checked after them)
  const SINK_PROFILE = RULES.sinkProfile; RULES.sinkProfile = "flat";
  // ---- sinks: itemized at the flat totals; a challenge adds its extra cost as a sink; needsFor(state, seat) = what is left to pay
  {
    const g = createGame({ seed: 3, seats });
    for (const x of g.seats) { assert.equal(sinkTotal(x), RULES.needs.money, x.archetype + " sinks add up to the v4 Money need"); assert.equal(needsFor(g, x).money, needsFor(g).money); }
    const four = createGame({ seed: 3, seats: seats.map((x) => ({ ...x, human: true })) });
    for (const x of four.seats) assert.equal(sinkTotal(x), needsFor(four).money, "table-size Money delta lands on a sink");
    // run to the first challenge: every seat gets a challenge sink = needsExtra.money + challengeExtra[0].money
    const h = createGame({ seed: 3, seats });
    while (!h.challenge && h.phase === "play") playTurn(h, aiDecide);
    const id = h.challenge.id; const extra = (CHALLENGES[id].needsExtra.money || 0) + ((RULES.challengeExtra[0] || {}).money || 0);
    for (const x of h.seats) { const k = x.sinks.find((y) => y.id === "challenge"); if (extra) { assert.ok(k, "challenge sink"); assert.equal(k.amount, extra); assert.equal(k.label, CHALLENGE_SINKS[id].label); } else assert.ok(!k); }
    while (h.challenge && h.phase === "play") playTurn(h, aiDecide);
    if (h.phase === "play") for (const x of h.seats) assert.ok(!x.sinks.some((y) => y.id === "challenge"), "gone when the challenge ends");
  }
  // round end pays the sinks less what neighbors covered; covers reset every round
  {
    const g = createGame({ seed: 4, seats }); go(g);
    const t = g.seats[2]; const m = t.res.money;
    const pl = supportPlan(g, 0, "groceries", 2); assert.ok(pl.ok); assert.equal(pl.pay, 2); assert.equal(pl.cost.money, 2);
    const m0 = g.seats[0].res.money;
    act(g, 0, { type: "support", kind: "groceries", to: 2 });
    assert.equal(g.seats[0].res.money, m0 - 2); assert.equal(needsFor(g, t).money, RULES.needs.money - 2);
    assert.equal(supportPlan(g, 0, "groceries", 2).ok, false, "nothing left on the groceries this round");
    endTurn(g, 0); const ev2 = advance(g, () => ({ type: "end" }));
    const nd = ev2.find((e) => e.type === "needs" && e.seat === 2);
    assert.equal(nd.paid.money, RULES.needs.money - 2); assert.ok(nd.sinks.find((k) => k.kind === "groceries").covered === 2);
    assert.ok(t.sinks.every((k) => !k.covered), "covers reset at the round end");
    void m;
  }
  // every support action: cost, effect, bond (help helps the same for everyone: no fit, no backfire)
  {
    const fresh = () => { const g = createGame({ seed: 8, seats }); go(g); return g; };
    // meal: 2 Money + 1 Time; covers 1 of their groceries; +2 Motivation to them, +1 to the giver
    let g = fresh();
    let a0 = g.seats[1].res.ability, me = { ...g.seats[0].res };
    ev = act(g, 0, { type: "support", kind: "meal", to: 1 });
    const sup = ev.find((e) => e.type === "support"); assert.equal(sup.reaction, undefined, "no reaction"); assert.equal(sup.pay, 1); assert.ok(sup.line);
    assert.equal(g.seats[1].res.ability, a0 + SUPPORT.meal.motivation);
    assert.equal(g.seats[0].res.money, me.money - 2); assert.equal(g.seats[0].res.time, me.time - 1); assert.equal(g.seats[0].res.ability, me.ability + 1);
    assert.equal(g.bonds[0][1], SUPPORT.meal.bond); assert.equal(g.seats[0].stats.support.meal.n, 1);
    assert.equal(g.seats[1].tells, undefined, "no observations");
    a0 = g.seats[2].res.ability;
    ev = act(g, 0, { type: "support", kind: "meal", to: 2 });
    assert.equal(g.seats[2].res.ability, a0 + SUPPORT.meal.motivation); assert.equal(g.bonds[0][2], SUPPORT.meal.bond);
    assert.equal(g.seats[2].sinks.find((k) => k.kind === "groceries").covered, 1);
    // ride: pays transport, +1 Time to them
    g = fresh();
    let t0 = g.seats[2].res.time; ev = act(g, 0, { type: "support", kind: "ride", to: 2 });
    assert.equal(g.seats[2].res.time, t0 + 1); assert.equal(needsFor(g, g.seats[2]).money, RULES.needs.money - 1);
    // bill on a heating / prescription bill (the Elder): pays it this round
    g = fresh();
    ev = act(g, 0, { type: "support", kind: "bill", to: 3 });
    assert.equal(needsFor(g, g.seats[3]).money, RULES.needs.money - 2);
    // groceries: no Motivation change for anyone helped
    g = fresh(); a0 = g.seats[1].res.ability;
    act(g, 0, { type: "support", kind: "groceries", to: 1 }); assert.equal(g.seats[1].res.ability, a0);
    // gift: 2 Money, +2 Motivation; drained givers give half
    g = fresh(); a0 = g.seats[1].res.ability;
    act(g, 0, { type: "support", kind: "gift", to: 1 }); assert.equal(g.seats[1].res.ability, a0 + 2);
    g = fresh(); a0 = g.seats[1].res.ability; g.seats[0].res.ability = 1;
    act(g, 0, { type: "support", kind: "gift", to: 1 }); assert.equal(g.seats[1].res.ability, a0 + Math.floor(2 * RULES.drained.give), "drained: half");
    // fix: only on a repair; removes it for good; Time-heavy; the Blue-Collar is quicker; you can fix your own
    g = fresh();
    assert.equal(legalActions(g, 0).find((l) => l.type === "support" && l.kind === "fix").ok, false, "nothing to fix");
    g.seats[1].sinks.push({ id: "furnace", label: "Broken furnace", kind: "repair", amount: 1, src: "event", covered: 0 });
    g.seats[0].sinks.push({ id: "roof", label: "Leaky roof", kind: "repair", amount: 1, src: "event", covered: 0 });
    me = { ...g.seats[0].res };
    ev = act(g, 0, { type: "support", kind: "fix", to: 1 });
    assert.equal(g.seats[0].res.time, me.time - SUPPORT.fix.cost.time); assert.equal(g.seats[0].res.money, me.money - SUPPORT.fix.cost.money);
    assert.ok(!g.seats[1].sinks.some((k) => k.id === "furnace"));
    ev = act(g, 0, { type: "support", kind: "fix", to: 0 }); assert.ok(!g.seats[0].sinks.some((k) => k.id === "roof"), "fixed your own");
    assert.equal(ev.find((e) => e.type === "support").self, true); assert.equal(g.seats[0].stats.support.fix.n, 1, "self-help is not counted as help");
    assert.equal(supportPlan(g, 1, "fix", 0).ok, false);
    const bl = createGame({ seed: 8, seats }); bl.seats[0].sinks.push({ id: "x", label: "x", kind: "repair", amount: 1, covered: 0 });
    assert.equal(supportPlan(bl, 1, "fix", 0).cost.time, SUPPORT.fix.cost.time + SUPPORT.fix.skill.blue.time, "the Blue-Collar fixes faster");
    // legality shape: one entry per kind
    g = fresh();
    const kinds = legalActions(g, 0).filter((l) => l.type === "support").map((l) => l.kind);
    assert.deepEqual(kinds, SUPPORT_ORDER);
    rejects(() => act(g, 0, { type: "support", kind: "bribe", to: 1 }), "bad_action");
    rejects(() => act(g, 0, { type: "support", kind: "gift", to: 0 }), "illegal");
  }
  // get-togethers: a guest who would go short stays home unless the host pays
  {
    const g = createGame({ seed: 16, seats }); go(g);
    g.seats[3].res.money = RULES.needs.money;   // can pay the picnic only by going short
    let l = legalActions(g, 0).find((x) => x.type === "community" && x.card === "picnic");
    assert.deepEqual(l.guests, [1, 2]); assert.deepEqual(l.hostPays.guests, [1, 2, 3]);
    const m = g.seats[0].res.money, m3 = g.seats[3].res.money;
    ev = act(g, 0, { type: "community", card: "picnic", hostPays: true });
    assert.deepEqual(ev.find((e) => e.type === "community").guests, [1, 2, 3]);
    assert.equal(g.seats[0].res.money, m - 4, "the host pays their own share and three guests'"); assert.equal(g.seats[3].res.money, m3, "the guest pays no Money");
    assert.equal(g.seats[0].stats.hostPaid, 3);
  }
  // bring-back: half your Health and half your Motivation, 1 Time
  {
    const g = createGame({ seed: 11, seats }); go(g);
    g.seats[1].res = { time: 0, money: 0, ability: 0, health: 1 }; g.seats[1].baseSalary = 0; g.seats[1].sinks.push({ id: "z", label: "z", kind: "rent", amount: 9, covered: 0 });
    endTurn(g, 0); advance(g, drawPolicy); assert.equal(g.seats[1].frozen, true);
    const me = { ...g.seats[0].res };
    act(g, 0, { type: "revive", to: 1 });
    assert.equal(g.seats[1].res.health, Math.floor(me.health / 2)); assert.equal(g.seats[1].res.ability, Math.floor(me.ability / 2));
    assert.equal(g.seats[0].res.time, me.time - RULES.revive.time); assert.equal(g.seats[0].res.money, me.money, "no Money changes hands");
  }
  // event sinks: a condition brings a bill; the furnace stays until fixed; Family Moves In takes the rent off for a while (cards.js)
  {
    const g = createGame({ seed: 24, seats: [{ archetype: "student", human: true }, { archetype: "blue" }, { archetype: "white" }, { archetype: "elder" }] });
    RULES.dealtCard = false; go(g);
    const deckFirst = (id) => { g.seats[0].deck = [id, ...g.seats[0].deck.filter((x) => x !== id)]; act(g, 0, { type: "draw" }); };
    deckFirst("furnace"); assert.ok(g.seats[0].sinks.some((k) => k.id === "furnace" && k.kind === "repair" && k.left === undefined));
    endTurn(g, 0); advance(g, drawPolicy);
    if (g.phase === "play") {
      deckFirst("family"); const rent = g.seats[0].sinks.find((k) => k.kind === "rent"); assert.equal(rent.off, (await import("../web/js/engine/cards.js")).GENERAL.find((c) => c.id === "family").dropSink.rounds); assert.equal(E.sinkDue(rent), 0);
      endTurn(g, 0); advance(g, drawPolicy);
      if (g.phase === "play") { deckFirst("flu"); assert.ok(g.seats[0].sinks.some((k) => k.cond === "flu" && k.kind === "medical")); }
    }
    RULES.dealtCard = DEALT;
  }

  RULES.sinkProfile = SINK_PROFILE;
  // the per-archetype profile is the default (White 8, Blue 6, Student 5, Elder 5 a round)
  {
    const g = createGame({ seed: 3, seats });
    const tot = Object.fromEntries(g.seats.map((x) => [x.archetype, sinkTotal(x)]));
    for (const x of g.seats) assert.equal(tot[x.archetype], SINKS[RULES.sinkProfile][x.archetype].reduce((a, k) => a + k.amount, 0));
    assert.ok(RULES.sinkProfile !== "archetype" || tot.student < tot.white, "the Student pays less than the White-Collar");
  }
  // ---- mixed cards
  {
    for (const a of ["white", "blue", "student", "elder"]) {
      const d = buildDeck(a);
      for (const c of d) assert.ok(["positive", "negative", "mixed", "neutral"].includes(c.type), c.id);
      assert.ok(d.some((c) => c.type === "mixed"), a + " has a mixed card");
    }
    assert.equal(buildDeck("white").find((c) => c.id === "baby").type, "mixed");
    const mixed = new Set(["white", "blue", "student", "elder"].flatMap((a) => buildDeck(a).filter((c) => c.type === "mixed" && c.id !== "baby").map((c) => c.id)));
    assert.ok(mixed.size >= 5 && mixed.size <= 8, "5-8 new mixed cards: " + [...mixed]);
  }

  // ---- a game holds no hidden fields; publicView only drops deck order and the RNG state
  {
    const a = createGame({ seed: 100, seats }), b = createGame({ seed: 100, seats });
    same(a, b);
    assert.equal(a.hidden, undefined); assert.equal(a.guesses, undefined); assert.ok(a.seats.every((x) => x.tells === undefined));
    const g = createGame({ seed: 9, seats: two }); go(g);
    rejects(() => act(g, 0, { type: "guess", to: 2, personality: "stoic" }), "bad_action");
    const v = publicView(g, 0);
    assert.equal(v.rngState, undefined); assert.ok(v.seats.every((x) => x.deck.every((c) => c === null)));
    same(publicView(g, 0), publicView(g, 1));
    assert.ok(legalActions(v, 0).length > 0); needsFor(v, v.seats[1]);
    g.wantSnaps = true; const evs = endTurn(g, 0); const pe = publicEvents(evs, 0);
    const sn = pe.find((e) => e.snap).snap; assert.equal(sn.rngState, undefined); assert.ok(sn.seats.every((x) => x.deck.every((c) => c === null)));
    g.wantSnaps = false;
    // nothing about personalities in the event stream, the log or the album of a whole game
    const h2 = createGame({ seed: 61, seats, length: "short" }); h2.wantSnaps = true; const all = [];
    for (let k = 0; h2.phase === "play" && k < 3000; k++) all.push(...playTurn(h2, aiDecide));
    assert.ok(!all.some((e) => e.type === "cue" || e.type === "guess"), "no cues or guesses");
    const pub = JSON.stringify(all) + JSON.stringify(h2.log) + JSON.stringify(h2.album);
    for (const w of ["personality", "reaction", "bristle", "tells", "hidden"]) assert.ok(!pub.includes(`"${w}"`), "leftover field: " + w);
  }
  // ---- an older save with extra fields (hidden, guesses, tells, a talk half-way with a picked `reaction`) loads and plays on
  {
    const { readFileSync } = await import("node:fs");
    const old = JSON.parse(readFileSync(new URL("./fixtures/v5.2.2-midtalk.json", import.meta.url), "utf8"));
    assert.ok(old.hidden && old.guesses && old.seats.some((x) => x.tells.length), "the fixture carries the old fields");
    const g = JSON.parse(JSON.stringify(old));
    const v = publicView(g, 1);
    assert.equal(v.hidden, undefined); assert.equal(v.guesses, undefined); assert.ok(v.seats.every((x) => x.tells === undefined), "publicView drops the old fields");
    assert.ok(g.seats[0].talk && g.seats[0].talk.picks.length === 1, "a talk half-way");
    const p1 = act(g, 0, { type: "pick", option: 0 }).find((e) => e.type === "talk_pick"); assert.equal(p1.good, true); assert.ok(p1.reply);
    const ev2 = act(g, 0, { type: "pick", option: 0 }); const li = ev2.find((e) => e.type === "listen");
    assert.ok(li); assert.equal(li.good, 2, "the old pick (a miss) and two fitting lines"); assert.equal(li.landed, true);
    const runOld = (st) => { for (let k = 0; st.phase === "play" && k < 4000; k++) { const w = awaitingSeats(st); if (w.length) { for (const i of w) { const a = aiDecide(st, i); try { if (!a || a.type === "end") endTurn(st, i); else act(st, i, a); } catch (e) { if (e.name !== "EngineError") throw e; endTurn(st, i); } } } else advance(st, aiDecide); } };
    runOld(g);
    assert.equal(g.phase, "over");
    const sb = (await import("../web/js/engine/score.js")).scoreBreakdown(g);
    assert.ok(Number.isFinite(sb.total)); assert.deepEqual(sb.parts.map((x) => x.key).filter((k) => k === "read" || k === "fit"), []);
    for (const i of [0, 1]) for (const id of evaluateAchievements(g, i)) assert.ok(ACHIEVEMENTS.some((x) => x.id === id));
  }

  // ---- which talk a Listen opens. Not the Bills talk at every door: the neighbor's own talk the first time,
  // then the everyday talks take turns with it, never the same set twice in a row for one listener while another fits.
  {
    let checked = 0;
    for (const length of ["short", "standard"]) for (let seed = 1; seed <= 40; seed++) {
      const g = createGame({ seed, seats, length }); go(g);
      const firstWith = {};
      let prev = null;
      for (let r = 0; r < 6 && g.phase === "play"; r++) {
        for (const to of [1, 2, 3]) {
          if (g.phase !== "play" || !awaitingSeats(g).includes(0) || g.seats[to].frozen) continue;
          const grieving = g.seats[to].grief.left > 0;
          const short = E.shortfall(g, g.seats[to]).money > 0;
          let e2; try { e2 = listenStart(g, 0, to); } catch (e) { continue; }
          const set = e2.find((e) => e.type === "talk_start").set;
          if (!grieving) {
            if (!(to in firstWith)) { firstWith[to] = set; assert.equal(set, g.seats[to].archetype, "first talk with a neighbor is their own"); }
            assert.notEqual(set, prev, `no back-to-back repeat (seed ${seed} ${length})`);
            if (set === "bills") assert.ok(short, "bills only when short of Money");
            checked++;
          }
          prev = set;
          for (let k = 0; k < 3; k++) listenPick(g, 0, 0);
        }
        if (awaitingSeats(g).includes(0)) endTurn(g, 0); go(g);
      }
    }
    assert.ok(checked > 300, "talk variety checks " + checked);
    // the mirror side: talks the townsfolk open with you do not repeat back to back either (seat.spoke)
    let mirror = 0;
    for (let seed = 1; seed <= 15; seed++) {
      const g = createGame({ seed, seats, length: "standard" }); const sets = []; let n = 0;
      const take = (evs) => { for (const e of evs) if (e.type === "talk_start" && e.to === 0) sets.push(e.set); };
      while (g.phase === "play" && n++ < 3000) { take(go(g)); for (const i of awaitingSeats(g)) { try { take(act(g, i, aiDecide(g, i))); } catch (e) { try { endTurn(g, i); } catch (e2) { /* over */ } } } }
      for (let i = 1; i < sets.length; i++) { mirror++; assert.notEqual(sets[i], sets[i - 1], `talks with you repeat (seed ${seed})`); }
    }
    assert.ok(mirror > 5, "mirror checks " + mirror);
    // the bots' planned lines read the same set the talk opens
    const g = createGame({ seed: 3, seats }); go(g);
    g.seats[0].heard = [{ to: 2, set: "student", r: 1 }, { to: 1, set: "tired", r: 1 }];
    const want = E.listenSetFor(g, 2, 0);
    assert.notEqual(want, "student"); assert.notEqual(want, "tired");
    const ts = listenStart(g, 0, 2).find((e) => e.type === "talk_start"); assert.equal(ts.set, want);
  }

  // ---- Listen pick by pick
  {
    const g = createGame({ seed: 13, seats: two }); go(g);
    const tc = g.turnCount, al = actionsLeft(g, 0), t0 = g.seats[0].res.time;
    ev = listenStart(g, 0, 2);
    const ts = ev.find((e) => e.type === "talk_start"); assert.ok(ts && ts.set && ts.prompt);
    assert.deepEqual(legalActions(g, 0).map((l) => l.type), ["pick"], "only picks while talking");
    rejects(() => act(g, 0, { type: "meditate" }), "talking");
    act(g, 1, { type: "meditate" });   // another human acts meanwhile
    assert.equal(g.turnCount, tc + 1, "starting a talk is free (the other human's move counted)");
    ev = listenPick(g, 0, 0);
    let pk = ev.find((e) => e.type === "talk_pick"); assert.equal(pk.good, true, "option 0 is the fitting line"); assert.ok(pk.reply && pk.beat && pk.next);
    assert.equal(pk.reply, LISTEN_SETS[ts.set].steps[0].options[0].reply, "the reply is the line's own team reply");
    assert.equal(actionsLeft(g, 0), al); assert.equal(g.turnCount, tc + 1, "picks are free until the last");
    ev = listenPick(g, 0, 1); assert.equal(ev.find((e) => e.type === "talk_pick").good, false, "a miss");
    ev = listenPick(g, 0, 0);
    const li = ev.find((e) => e.type === "listen"); assert.ok(li); assert.equal(li.choices.length, 3); assert.equal(li.good, 2); assert.equal(li.landed, true);
    assert.equal(actionsLeft(g, 0), al - 1); assert.equal(g.seats[0].res.time, t0 - 1); assert.equal(g.seats[0].talk, null);
    // one-shot and pick-by-pick give the same game
    const x = createGame({ seed: 14, seats }), y = createGame({ seed: 14, seats }); go(x); go(y);
    act(x, 0, { type: "listen", to: 3, choices: [1, 0, 2] });
    listenStart(y, 0, 3); listenPick(y, 0, 1); listenPick(y, 0, 0); listenPick(y, 0, 2);
    same(x, y);
    // ending the turn half-way drops the talk (nothing spent)
    const z = createGame({ seed: 15, seats }); go(z); const zt = z.seats[0].res.time;
    listenStart(z, 0, 1); ev = endTurn(z, 0);
    assert.ok(ev.some((e) => e.type === "talk_cancel")); assert.equal(z.seats[0].talk, null); assert.equal(z.seats[0].res.time, zt, "dropped before any reply: free");
    const z2 = createGame({ seed: 15, seats }); go(z2); const zt2 = z2.seats[0].res.time;
    listenStart(z2, 0, 1); listenPick(z2, 0, 0); endTurn(z2, 0);
    assert.equal(z2.seats[0].res.time, zt2 - RULES.listen.listener.time, "walking away after a reply still costs the Time");
    // the town finishing a seat's talk (a handed-over seat): aiDecide answers with picks
    const w = createGame({ seed: 16, seats }); go(w); listenStart(w, 0, 2);
    assert.equal(aiDecide(w, 0).type, "pick");
  }

  // ---- log: compact, capped, who / what / whom / deltas / cause
  {
    const g = createGame({ seed: 18, seats }); go(g);
    act(g, 0, { type: "support", kind: "gift", to: 2 });
    const e = g.log.at(-1); assert.equal(e.what, "support"); assert.equal(e.kind, "gift"); assert.equal(e.who, 0); assert.equal(e.whom, 2); assert.equal(e.d[0].money, -2); assert.ok(e.d[2].ability !== undefined);
    runAll(g);
    assert.ok(g.log.length <= RULES.logCap); assert.ok(g.log.some((x) => x.what === "round_end" && x.cause));
    assert.ok(g.log.some((x) => x.what === "card")); assert.ok(g.log.every((x) => Number.isInteger(x.r) && x.what));
  }

  // ---- backstories: chapters unlock in order in Long games, at most one a round; effects touch sinks
  {
    let seen = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const g = runAll(createGame({ seed, seats, length: "long" }));
      for (const x of g.seats) { const ids = BACKSTORIES[x.archetype].map((c) => c.id); assert.deepEqual(x.chapters, ids.slice(0, x.chapters.length), "in order"); seen += x.chapters.length; }
    }
    assert.ok(seen > 12, "chapters unlock: " + seen);
    for (const list of Object.values(BACKSTORIES)) for (const c of list) assert.equal(c.draft, true);
  }

  // ---- score: outcomes only, the same parts the end screen lists
  {
    assert.deepEqual(Object.keys(SCORE).sort(), ["freeze", "health", "round", "unpaid", "win"]);
    assert.equal(SCORE_TEXT.length, 3); for (const t of SCORE_TEXT) assert.ok(!/personalit|guess|fit/i.test(t), t);
    const g = runAll(createGame({ seed: 21, seats, length: "short" }));
    const { scoreBreakdown } = await import("../web/js/engine/score.js");
    const sb = scoreBreakdown(g);
    assert.deepEqual(sb.parts.map((x) => x.key), g.result.win ? ["rounds", "win", "health", "unpaid", "freezes"] : ["rounds", "win"]);
    assert.equal(sb.total, sb.parts.reduce((a, x) => a + x.value, 0));
  }

  // ---- achievements
  {
    assert.ok(ACHIEVEMENTS.length >= 8 && ACHIEVEMENTS.length <= 16); assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length);
    for (const id of RETIRED_ACHIEVEMENTS) assert.ok(!ACHIEVEMENTS.some((a) => a.id === id), "retired: " + id);
    for (const a of ACHIEVEMENTS) assert.ok(!/personalit|guess|named|suited/i.test(a.title + " " + a.text), "personality wording: " + a.id);
    const g = createGame({ seed: 19, seats, length: "short" });
    assert.deepEqual(evaluateAchievements(g, 0), [], "nothing before the end");
    runAll(g);
    const got = evaluateAchievements(g, 0);
    if ((g.seats[0].stats.talks.perfect || 0) >= 3) assert.ok(got.includes("good_listener"));
    if (g.result.win) { assert.ok(got.includes("survive_white")); assert.ok(!got.includes("long_winter")); }
    for (const id of got) assert.ok(ACHIEVEMENTS.some((a) => a.id === id), id);
    // also on the client's view of a finished game
    same(evaluateAchievements(publicView(g, 0), 0), got);
  }

  // ---- replay determinism with talks and picks
  {
    const rec = (seed, spec, length) => {
      const g = createGame({ seed, seats: spec, length }); const log = [];
      for (let k = 0; k < 4000 && g.phase === "play"; k++) {
        go(g);
        const aw = awaitingSeats(g); if (!aw.length) continue;
        const idx = aw[(k * 7 + g.round) % aw.length];
        let a = aiDecide(g, idx);
        if (k % 6 === 3 && !g.seats[idx].talk && legalActions(g, idx).some((l) => l.type === "listen" && l.ok)) a = { type: "talk", to: (idx + 2) % 4 };
        else if (k % 11 === 5 && !g.seats[idx].talk) a = { type: "end" };
        try { if (a.type === "end") endTurn(g, idx); else act(g, idx, a); } catch (e) { if (!(e instanceof EngineError)) throw e; a = { type: "end" }; endTurn(g, idx); }
        log.push([idx, a]);
      }
      return { g, log };
    };
    for (const [seed, spec, length] of [[31, two, "short"], [33, seats.map((x) => ({ ...x, human: true })), "standard"]]) {
      const { g, log } = rec(seed, spec, length);
      assert.equal(g.phase, "over");
      let r = createGame({ seed, seats: spec, length });
      for (const [idx, a] of log) { r = JSON.parse(JSON.stringify(r)); go(r); if (a.type === "end") endTurn(r, idx); else act(r, idx, a); }
      go(r); same(r, g);
    }
  }
}
console.log("engine tests ok");
