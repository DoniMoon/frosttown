// Quick headless sweep: node tools/sim.mjs [games] [mode]   mode = coop | selfish | human-draw | human-sensible | human-helper
// For balance sweeps use tools/balance.mjs (bot ladder L0-L4, paired seeds, parallel).
// Each seat takes RULES.actionsPerTurn actions a turn; policies are called once per action ({type:"end"} ends early).
import { createGame, advance, act, endTurn, awaitingSeats, legalActions, townHealth, shortfall, isGrieving, EngineError } from "../web/js/engine/state.js";
import { scoreOf } from "../web/js/engine/score.js";
import { aiDecide } from "../web/js/engine/ai.js";
import { RULES } from "../web/js/engine/rules.js";
if (process.env.NEEDS) { const [m,a]=process.env.NEEDS.split(",").map(Number); Object.assign(RULES.needs,{money:m,ability:a}); }
const HUMAN = process.env.HUMAN || "white";
import { TOWNSFOLK } from "../web/js/engine/ai.js";
if (process.env.GEN) for (const k of Object.keys(TOWNSFOLK)) TOWNSFOLK[k].generosity = +process.env.GEN;
if (process.env.REC) { const [t,m,a]=process.env.REC.split(",").map(Number); Object.assign(RULES.recover,{time:t,money:m,ability:a}); }
const N = +(process.argv[2] || 200);
const mode = process.argv[3] || "coop";
const seatsOf = () => ["white","blue","student","elder"].map((a)=>({ archetype: a, human: a===HUMAN }));

function humanPolicy(state, idx) {
  if (mode === "human-helper") return aiDecide(state, idx);
  // a passive first-timer: draws every turn, meditates when hurting
  const seat = state.seats[idx];
  const legal = legalActions(state, idx);
  const rev = legal.find((l) => l.type === "revive" && l.ok);
  if (rev) return { type: "revive", to: rev.to };
  if (seat.res.health <= 4 && legal.find((l) => l.type === "meditate" && l.ok)) return { type: "meditate" };
  if (mode === "human-sensible") {
    const sf = shortfall(state, idx === undefined ? seat : seat);
    if ((Object.keys(sf).length || seat.res.health <= 6) && legal.find((l) => l.type === "rest" && l.ok)) return { type: "rest" };
    if (seat.res.health <= 6 && legal.find((l) => l.type === "meditate" && l.ok)) return { type: "meditate" };
  }
  if (legal.find((l) => l.type === "draw" && l.ok)) return { type: "draw" };
  return { type: "end" };
}

const agg = { humanFrozen: 0, wins: 0, losses: 0, rounds: 0, townHealth: 0, freezes: 0, gifts: 0, listens: 0, revives: 0, humanAsked: 0, humanOpp: 0, byArch: {}, lossReasons: {} };
for (let g = 0; g < N; g++) {
  const seed = 1000 + g;
  const seats = seatsOf();
  const state = createGame({ seed, seats });
  let humanOpp = 0, humanOppRounds = new Set();
  const ai = (st, i) => aiDecide(st, i, { selfish: mode === "selfish" });
  for (let guard = 0; guard < 3000 && state.phase === "play"; guard++) {
    advance(state, ai);
    for (const idx of awaitingSeats(state)) {
      const seat = state.seats[idx];
      // opportunity = someone else short or grieving while I act
      const need = state.seats.some((o) => o !== seat && !o.frozen && (Object.keys(shortfall(state, o)).length || isGrieving(o)));
      if (need) { humanOpp++; humanOppRounds.add(state.round); }
      while (!seat.ended && state.phase === "play") {
        const a = humanPolicy(state, idx);
        if (a.type === "end") { endTurn(state, idx); break; }
        try { act(state, idx, a); } catch (e) { if (!(e instanceof EngineError)) throw e; endTurn(state, idx); }
      }
    }
  }
  const r = state.result || { win: false, reason: "guard" };
  agg[r.win ? "wins" : "losses"]++;
  agg.rounds += state.round;
  agg.townHealth += r.win ? townHealth(state) : 0;
  agg.score = (agg.score || 0) + scoreOf(state);
  agg.freezes += state.album.filter((m) => m.type === "freeze").length;
  agg.gifts += state.album.filter((m) => m.type === "gift").length;
  agg.listens += state.album.filter((m) => m.type === "listen").length;
  agg.revives += state.album.filter((m) => m.type === "revive").length;
  for (const t of ["medicine", "community", "cover"]) agg[t] = (agg[t] || 0) + state.album.filter((m) => m.type === t).length;
  agg.helpedHuman = (agg.helpedHuman || 0) + state.album.filter((m) => ["gift", "listen", "medicine", "revive", "cover"].includes(m.type) && state.seats[m.to]?.human).length;
  agg.humanOpp += humanOppRounds.size;
  if (!r.win) agg.lossReasons[r.reason.replace(/^\w+ /, "X ")] = (agg.lossReasons[r.reason.replace(/^\w+ /, "X ")] || 0) + 1;
  if (state.seats.some((s) => s.human && (s.frozen || s.revivedOnce))) agg.humanFrozen++;
  for (const s of state.seats) {
    const a = (agg.byArch[s.archetype] ||= { frozen: 0, minH: 0, endH: 0, needsLoss: 0, endMoney: 0, endTime: 0 });
    if (s.frozen || s.revivedOnce) a.frozen++;
    a.endH += s.res.health; a.needsLoss += s.stats.healthLostToNeeds; a.endMoney += s.res.money; a.endTime += s.res.time;
  }
}
const f = (v) => (v / N).toFixed(2);
console.log(`gen=${TOWNSFOLK.white.generosity} needs=${JSON.stringify(RULES.needs)} human=${HUMAN} mode=${mode} games=${N} win=${f(agg.wins * 100)}% avgRound=${f(agg.rounds)} townHealth(wins)=${(agg.townHealth / Math.max(1, agg.wins)).toFixed(1)} score=${f(agg.score)}`);
console.log(`per game: freezes=${f(agg.freezes)} gifts=${f(agg.gifts)} listens=${f(agg.listens)} revives=${f(agg.revives)} care=${f(agg.medicine)} community=${f(agg.community)} covers=${f(agg.cover)} helpToHuman=${f(agg.helpedHuman)} roundsWithHumanOpportunity=${f(agg.humanOpp)} humanFroze=${f(agg.humanFrozen*100)}%`);
for (const [k, a] of Object.entries(agg.byArch)) console.log(`  ${k.padEnd(8)} frozen=${f(a.frozen * 100)}% endHealth=${f(a.endH)} needsLoss=${f(a.needsLoss)} endMoney=${f(a.endMoney)} endTime=${f(a.endTime)}`);
console.log("  losses:", agg.lossReasons);
