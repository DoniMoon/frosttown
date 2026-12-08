// Where L4 overrides L3: counts of (L3 choice -> L4 choice). node tools/bots/disagree.mjs <humans csv> [games]
import { createGame, advance, act, endTurn, awaitingSeats, EngineError } from "../../web/js/engine/state.js";
import { aiDecide } from "../../web/js/engine/ai.js";
import { L3 } from "./ladder.mjs";
import { makeL4 } from "./l4.mjs";
const [humansArg = "white", nArg = "20"] = process.argv.slice(2);
const humans = humansArg.split(","); const L4 = makeL4();
const ARCH = ["white", "blue", "student", "elder"]; const pairs = {}; let total = 0;
const tag = (a) => a.type + (a.card ? ":" + a.card : "") + (a.to !== undefined ? (a.type === "give" ? `→${a.to}${JSON.stringify(a.amounts)}` : `→${a.to}`) : "");
for (let seed = 2000; seed < 2000 + +nArg; seed++) {
  const st = createGame({ seed, seats: ARCH.map((a) => ({ archetype: a, human: humans.includes(a) })) });
  for (let g = 0; g < 4000 && st.phase === "play"; g++) {
    advance(st, aiDecide);
    for (const i of awaitingSeats(st)) for (let k = 0; k < 6 && !st.seats[i].ended && st.phase === "play"; k++) {
      const b = L3(st, i); const a = L4(st, i); total++;
      const ka = b.type + (b.card ? ":" + b.card : ""), kb = a.type + (a.card ? ":" + a.card : "");
      if (JSON.stringify(a) !== JSON.stringify(b)) { const key = `r${st.round <= 6 ? "1-6" : st.round <= 12 ? "7-12" : "13-18"} ${ka} -> ${kb}`; pairs[key] = (pairs[key] || 0) + 1; }
      if (!a || a.type === "end") { endTurn(st, i); break; }
      try { act(st, i, a); } catch (e) { if (!(e instanceof EngineError)) throw e; endTurn(st, i); }
    }
  }
}
console.log("decisions", total);
for (const [k, v] of Object.entries(pairs).sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(String(v).padStart(4), k);
