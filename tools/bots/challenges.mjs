// How hard each challenge lands: town Health and unpaid needs during its 3 rounds, freezes it causes, win rate when it shows up.
// node tools/bots/challenges.mjs <policy L1|L3> [humans csv] [games]
import { createGame, advance, act, endTurn, awaitingSeats, EngineError } from "../../web/js/engine/state.js";
import { aiDecide } from "../../web/js/engine/ai.js";
import * as B from "./ladder.mjs";
const [polName = "L3", humansArg = "white", nArg = "400"] = process.argv.slice(2);
const pol = { L1: B.L1, L2: B.L2, L3: B.L3 }[polName]; const humans = humansArg.split(",");
const ARCH = ["white", "blue", "student", "elder"]; const agg = {}; const slot = {}; const byRound = Array(19).fill(0); let games = 0;
for (let seed = 1000; seed < 1000 + +nArg; seed++) {
  const st = createGame({ seed, seats: ARCH.map((a) => ({ archetype: a, human: humans.includes(a) })) });
  let prevUnpaid = 0, prevH = 0, cur = null;
  const health = () => st.seats.reduce((a, s) => a + s.res.health, 0);
  const unpaid = () => st.seats.reduce((a, s) => a + s.stats.healthLostToNeeds, 0);
  for (let g = 0; g < 4000 && st.phase === "play"; g++) {
    const ev = advance(st, aiDecide);
    for (const e of ev) {
      if (e.type === "challenge") { cur = e.id; prevUnpaid = unpaid(); prevH = health() - 0; const a = (agg[cur] ||= { n: 0, unpaid: 0, dH: 0, freezes: 0, wins: 0 }); a.n++; a._start = st.album.filter((m) => m.type === "freeze").length; a._slot = e.n; }
      if (e.type === "challenge_end" && cur) { const a = agg[cur]; const du = unpaid() - prevUnpaid; a.unpaid += du; a.freezes += st.album.filter((m) => m.type === "freeze").length - a._start; const sl = (slot[a._slot] ||= { n: 0, unpaid: 0, h: 0 }); sl.n++; sl.unpaid += du; sl.h += health(); cur = null; }
    }
    for (const i of awaitingSeats(st)) for (let k = 0; k < 6 && !st.seats[i].ended && st.phase === "play"; k++) {
      const a = pol(st, i); if (!a || a.type === "end") { endTurn(st, i); break; }
      try { act(st, i, a); } catch (e) { if (!(e instanceof EngineError)) throw e; endTurn(st, i); }
    }
  }
  if (cur) { const a = agg[cur]; a.unpaid += unpaid() - prevUnpaid; a.freezes += st.album.filter((m) => m.type === "freeze").length - a._start; }
  for (const id of st.challengesSeen) if (st.result.win) agg[id].wins++;
  for (const m of st.album) if (m.type === "freeze") byRound[Math.min(18, m.round)]++;
  games++;
}
console.log(`${polName} humans=${humansArg} games=${games}`);
for (const [id, a] of Object.entries(agg)) console.log(`  ${id.padEnd(10)} seen ${a.n}  unpaid needs during it ${(a.unpaid / a.n).toFixed(1)}  freezes during it ${(a.freezes / a.n).toFixed(2)}  win when seen ${(100 * a.wins / a.n).toFixed(0)}%`);
for (const [k, v] of Object.entries(slot)) console.log(`  challenge #${k}: unpaid needs ${(v.unpaid / v.n).toFixed(1)}, town Health after it ${(v.h / v.n).toFixed(1)}`);
console.log("  freezes by round:", byRound.slice(1).map((v, i) => `${i + 1}:${v}`).join(" "));
