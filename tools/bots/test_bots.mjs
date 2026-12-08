// Bot sanity: no bot reads what a player can't see. Re-dealing it (deck
// order, challenge order and the public RNG state) leaves every decision unchanged for L0, L1, L2, L3, L4 and the townsfolk
// (aiDecide). A cheating diagnostic bot that reads its own next card must change somewhere (the test has teeth). Bots are
// deterministic; the townsfolk and L3 never ask for an illegal action.   node tools/bots/test_bots.mjs
import assert from "node:assert/strict";
import { createGame, advance, awaitingSeats } from "../../web/js/engine/state.js";
import { aiDecide } from "../../web/js/engine/ai.js";
import { makeRng } from "../../web/js/engine/rng.js";
import { L0, L1, L2, L3, humanTurns } from "./ladder.mjs";
import { makeL4 } from "./l4.mjs";
const ARCH = ["white", "blue", "student", "elder"];
const L4 = makeL4({ K1: 2, K2: 2, keep: 2 });
const clone = (s) => JSON.parse(JSON.stringify(s));
const J = JSON.stringify;
const decide = (B, st, i) => J(B(clone(st), i));
// diagnostic: peeks at its own next Event card (only to prove the permutation reaches something a cheater would read)
const Cheat = (st, i) => (st.seats[i].deck[0] && String(st.seats[i].deck[0]).length % 2 ? { type: "meditate" } : { type: "end" });
// a copy where everything a player can't see is re-dealt
function permuted(st, r) {
  const alt = clone(st);
  for (const s of alt.seats) s.deck = r.shuffle(s.deck); alt.challengeDeck = r.shuffle(alt.challengeDeck); alt.rngState = 1 + r.int(1e9);
  return alt;
}
let checked = 0, l4checked = 0, cheatMoved = 0, passes = 0;
for (const [seed, length] of [[11, "long"], [12, "short"], [13, "standard"], [14, "short"], [15, "standard"]]) {
  const st = createGame({ seed, seats: ARCH.map((a) => ({ archetype: a, human: a === "student" || a === "white" })), length });
  const r = makeRng(seed * 99);
  const aiChecked = (s, i) => {
    if (s.round % 2 === 0) for (let k = 0; k < 2; k++) assert.equal(J(aiDecide(permuted(s, r), i)), J(aiDecide(clone(s), i)), `townsfolk peeked (seed ${seed})`);
    return aiDecide(s, i);
  };
  for (let g = 0; g < 4000 && st.phase === "play"; g++) {
    const ev = advance(st, aiChecked);
    passes += ev.filter((e) => e.type === "pass").length;
    for (const i of awaitingSeats(st)) {
      for (const B of [L0, L1, L2, L3, Cheat]) {
        assert.equal(decide(B, st, i), decide(B, st, i), "deterministic");
        for (let k = 0; k < 3; k++) {
          const alt = permuted(st, r);
          if (B === Cheat) { if (decide(B, alt, i) !== decide(B, st, i)) cheatMoved++; continue; }
          assert.equal(decide(B, alt, i), decide(B, st, i), `${B.name} peeked (seed ${seed}, round ${st.round}, seat ${i})`);
          checked++;
        }
      }
      if ([2, 5].includes(st.round) && i === 0) {
        assert.equal(decide(L4, permuted(st, r), i), decide(L4, st, i), `L4 peeked (seed ${seed}, round ${st.round})`);
        l4checked++;
      }
    }
    humanTurns(st, L3, { get passes() { return 0; }, set passes(v) { assert.fail("L3 asked for an illegal action"); } });
  }
  assert.equal(st.phase, "over");
}
assert.equal(passes, 0, "townsfolk asked for an illegal action");
assert.ok(cheatMoved > 0, "the cheating bot never changed: the permutation test has no teeth");
// no personality traces in what bots leave behind
{
  const st = createGame({ seed: 5, seats: ARCH.map((a) => ({ archetype: a, human: a === "elder" })), length: "short" });
  for (let g = 0; g < 4000 && st.phase === "play"; g++) { advance(st, aiDecide); humanTurns(st, L2); }
  assert.equal(st.phase, "over"); assert.equal(st.guesses, undefined); assert.equal(st.hidden, undefined);
}
console.log(`bot tests ok (${checked} no-peek checks for L0-L3, ${l4checked} for L4, townsfolk every other round; cheat bot moved ${cheatMoved}×)`);
