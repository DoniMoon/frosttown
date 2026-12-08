// Diagnostic: what each archetype does and ends with under a policy. node tools/bots/diag.mjs <policy> <humans csv|none> [n] [aiSelfish]
import { createGame, advance, act, endTurn, awaitingSeats, EngineError } from "../../web/js/engine/state.js";
import { aiDecide } from "../../web/js/engine/ai.js";
import * as B from "./ladder.mjs";
import { makeL4 } from "./l4.mjs";
const [polName = "L3s", humansArg = "white,blue,student,elder", nArg = "200", aiS = "0"] = process.argv.slice(2);
const pol = await B.policyByName(polName);
const humans = humansArg === "none" ? [] : humansArg.split(",");
const ai = aiS === "1" ? (s, i) => aiDecide(s, i, { selfish: true }) : aiDecide;
const ARCH = ["white", "blue", "student", "elder"];
const acts = {}, endRes = {}, lossBy = {}; let wins = 0; const N = +nArg;
for (let seed = 1000; seed < 1000 + N; seed++) {
  const st = createGame({ seed, seats: ARCH.map((a) => ({ archetype: a, human: humans.includes(a) })), length: process.env.FT_LEN || "short" });
  const wrap = (p) => (s, i) => { const a = p(s, i); const k = s.seats[i].archetype + ":" + (a?.type || "end") + (a?.card ? ":" + a.card : a?.kind ? ":" + a.kind : ""); acts[k] = (acts[k] || 0) + 1; return a; };
  const aiW = wrap(ai), hW = wrap(pol);
  for (let g = 0; g < 4000 && st.phase === "play"; g++) {
    advance(st, aiW);
    B.humanTurns(st, hW);
  }
  if (st.result.win) wins++;
  for (const s of st.seats) { const e = (endRes[s.archetype] ||= { time: 0, money: 0, ability: 0, health: 0, needsLoss: 0, frozen: 0 }); for (const k of ["time", "money", "ability", "health"]) e[k] += s.res[k]; e.needsLoss += s.stats.healthLostToNeeds; e.frozen += s.frozen || s.revivedOnce ? 1 : 0; }
  for (const m of st.album) if (m.type === "community") { const k = st.seats[m.seat].archetype + ":hosted:" + m.card + "(+" + m.guests.length + ")"; }
  const fr = st.album.filter((m) => m.type === "freeze").map((m) => st.seats[m.seat].archetype); for (const a of fr) lossBy[a] = (lossBy[a] || 0) + 1;
}
console.log(`win ${(100 * wins / N).toFixed(0)}%  freezes by archetype`, lossBy);
for (const a of ARCH) {
  console.log(a.padEnd(8), Object.entries(endRes[a]).map(([k, v]) => `${k}=${(v / N).toFixed(1)}`).join(" "));
  console.log("   ", Object.entries(acts).filter(([k]) => k.startsWith(a)).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k.slice(a.length + 1)}=${(v / N).toFixed(1)}`).join(" "));
}
