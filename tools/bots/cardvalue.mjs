// Value of each Event card for the one who draws it: paired seeds, the human (L3) is dealt card X as their round-R draw,
// versus Quiet Day in the same spot. FT_SET='{...}' node --import ./tools/bots/apply-set.mjs tools/bots/cardvalue.mjs [games] [round,round]
import { buildDeck } from "../../web/js/engine/cards.js";
import { createGame, nextStep, advance, act, endTurn, awaitingSeats, EngineError } from "../../web/js/engine/state.js";
import { aiDecide } from "../../web/js/engine/ai.js";
import { scoreOf } from "../../web/js/engine/score.js";
import { L3, humanTurns } from "./ladder.mjs";
const args = process.argv.slice(2);
const N = +(args[0] || 200); const rounds = (args[1] || "3,10").split(",").map(Number);
const ARCH = ["white", "blue", "student", "elder"];
function play(seed, arch, card, R) {
  const st = createGame({ seed, seats: ARCH.map((a) => ({ archetype: a, human: a === arch })), length: process.env.FT_LEN || "long" });
  const me = st.seats.find((s) => s.human);
  let forced = false;
  for (let g = 0; g < 4000 && st.phase === "play"; g++) {
    // the card is dealt when round R's human phase opens: put it on top of the deck just before
    if (!forced && st.round === R && st.turnPhase === "start") {
      me.deck = [card, ...me.deck.filter((id) => id !== card)]; me.discard = me.discard.filter((id) => id !== card); forced = true;
    }
    if (awaitingSeats(st).length === 0) { nextStep(st, aiDecide); continue; }
    humanTurns(st, L3);
  }
  return scoreOf(st);
}
for (const arch of (process.env.FT_ARCH ? process.env.FT_ARCH.split(",") : ARCH)) {
  const ids = [...new Set(buildDeck(arch).map((c) => c.id))];
  const rows = [];
  for (const id of ids) {
    let d = 0;
    for (const R of rounds) for (let s = 0; s < N; s++) d += play(5000 + s, arch, id, R) - play(5000 + s, arch, "quiet", R);
    rows.push([id, d / (N * rounds.length)]);
  }
  const mean = rows.reduce((a, r) => a + r[1], 0) / rows.length;
  console.log(`${arch}: deck mean vs Quiet Day ${mean.toFixed(1)}  ` + rows.sort((a, b) => a[1] - b[1]).map(([id, v]) => `${id} ${v.toFixed(0)}`).join(", "));
}
