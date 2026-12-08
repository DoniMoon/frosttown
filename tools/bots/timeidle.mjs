// Diagnostic: how often a seat starts its chosen actions with no Time, and with nothing to choose.
//   node tools/bots/timeidle.mjs [policy=L1] [humans csv|none=white] [n=200] [seed0=1000]
//   FT_SET='{"RULES.timePerTurn":0}' node --import ./tools/bots/apply-set.mjs tools/bots/timeidle.mjs L1 white   (no Time per turn)
// Measured at every chosen action the seat is asked for (after salary, the turn's Time and the dealt card): "1st" is the first
// action of a turn, "2nd" the second (asked only when the seat did not end after one).
//   time0:   the seat has 0 Time.
//   noTime:  no action that costs Time is affordable (Listen, Meditate, an activity, a get-together).
//   stuck:   noTime and no Rest either: the only things left are giving away Money/Energy, paying for care, or End turn.
//   none:    no legal chosen action at all (only End turn).
import { createGame, advance, act, endTurn, awaitingSeats, legalActions, EngineError } from "../../web/js/engine/state.js";
import { aiDecide } from "../../web/js/engine/ai.js";
import { RULES } from "../../web/js/engine/rules.js";
import * as B from "./ladder.mjs";
const [polName = "L1", humansArg = "white", nArg = "200", s0 = "1000"] = process.argv.slice(2);
const pol = await B.policyByName(polName);
const humans = humansArg === "none" ? [] : humansArg.split(",");
const ARCH = ["white", "blue", "student", "elder"];
const TIME_ACTS = ["listen", "meditate", "activity", "community"];   // (support: meal and fix also cost Time)
const tally = {}; const N = +nArg; let wins = 0;
const look = (st, i, who) => {
  const s = st.seats[i];
  const slot = s.actionsLeft === RULES.actionsPerTurn ? "1st" : "2nd";
  const ok = legalActions(st, i).filter((l) => l.ok);
  const noTime = !ok.some((l) => TIME_ACTS.includes(l.type));
  const t = (tally[`${who}:${s.archetype}:${slot}`] ||= { turns: 0, time0: 0, noTime: 0, stuck: 0, none: 0 });
  t.turns++; if (s.res.time === 0) t.time0++; if (noTime) t.noTime++; if (noTime && !ok.some((l) => l.type === "rest")) t.stuck++; if (!ok.length) t.none++;
};
for (let seed = +s0; seed < +s0 + N; seed++) {
  const st = createGame({ seed, seats: ARCH.map((a) => ({ archetype: a, human: humans.includes(a) })), length: process.env.FT_LEN || "short" });
  const ai = (s, i) => { look(s, i, "ai"); return aiDecide(s, i); };
  for (let g = 0; g < 4000 && st.phase === "play"; g++) {
    advance(st, ai);
    for (const i of awaitingSeats(st)) for (let k = 0; k < 6 && !st.seats[i].ended && st.phase === "play"; k++) {
      look(st, i, "human");
      const a = pol(st, i); if (!a || a.type === "end") { endTurn(st, i); break; }
      try { act(st, i, a); } catch (e) { if (!(e instanceof EngineError)) throw e; endTurn(st, i); }
    }
  }
  if (st.result?.win) wins++;
}
const pct = (a, b) => `${(100 * a / Math.max(1, b)).toFixed(1)}%`;
console.log(`policy ${polName} humans ${humansArg} n ${N} timePerTurn ${RULES.timePerTurn ?? 0} win ${pct(wins, N)}`);
const T = { "1st": { turns: 0, time0: 0, noTime: 0, stuck: 0, none: 0 }, "2nd": { turns: 0, time0: 0, noTime: 0, stuck: 0, none: 0 } };
for (const [k, t] of Object.entries(tally).sort()) {
  console.log(`  ${k.padEnd(20)} asks  ${String(t.turns).padStart(5)}  0 Time ${pct(t.time0, t.turns).padStart(6)}  nothing costing Time affordable ${pct(t.noTime, t.turns).padStart(6)}  + no Rest ${pct(t.stuck, t.turns).padStart(6)}  nothing legal ${pct(t.none, t.turns).padStart(6)}`);
  const A = T[k.split(":")[2]]; for (const x of Object.keys(A)) A[x] += t[x];
}
for (const [sl, A] of Object.entries(T)) console.log(`  ${("all " + sl).padEnd(20)} asks ${String(A.turns).padStart(5)}  0 Time ${pct(A.time0, A.turns).padStart(6)}  nothing costing Time affordable ${pct(A.noTime, A.turns).padStart(6)}  + no Rest ${pct(A.stuck, A.turns).padStart(6)}`);
