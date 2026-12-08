// Balance sweep on paired seeds.
//   node tools/balance.mjs [--length short|standard|long] [--n 300] [--n4 120] [--levels L0,L1,L2,L3,L4] [--setups solo,duo,quad]
//                          [--checks nobody,spam] [--set '{"RULES.meditation.health":1}'] [--workers 8] [--json raw/balance.json]
//                          [--only table|checks] [--acts 1]
// --length (default short); levels by name (ladder.mjs policyByName: L1{"glow":0.6}, L3nocare, spam:X);
// the table includes Health lost to needs. The score counts outcomes only.
// Every config plays the same seeds (1000..1000+n-1), so differences between rows are paired.
// Rule overrides (--set) are applied inside every worker before any game, as {path: value}; a path walks the exported
// objects RULES, ARCHETYPES, ACTIVITIES, COMMUNITY, CHALLENGES, CONDITIONS, GENERAL, PERSONAL, NEUTRAL, TOWNSFOLK, CARE, SCORE;
// inside an array a segment may be a card id (e.g. "PERSONAL.white.promotion.salary"); "TOWNSFOLK.*.generosity" sets all.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const ARCH = ["white", "blue", "student", "elder"];
export const SETUPS = {
  solo: ARCH.map((a) => ({ id: `solo-${a}`, humans: [a] })),
  duo: [["white", "student"], ["blue", "elder"], ["white", "elder"], ["blue", "student"]].map((h) => ({ id: `duo-${h.join("+")}`, humans: h })),
  trio: ARCH.map((skip) => ({ id: `trio-no-${skip}`, humans: ARCH.filter((a) => a !== skip) })),
  quad: [{ id: "quad", humans: ARCH }],
};

export async function applyOverrides(set) {
  if (!set || !Object.keys(set).length) return;
  const R = await import("../web/js/engine/rules.js");
  const AI = await import("../web/js/engine/ai.js");
  const S = await import("../web/js/engine/score.js");
  const C = await import("../web/js/engine/cards.js");
  const roots = { LENGTHS: R.LENGTHS, SINKS: R.SINKS, SUPPORT: R.SUPPORT, RULES: R.RULES, ARCHETYPES: R.ARCHETYPES, ACTIVITIES: R.ACTIVITIES, COMMUNITY: R.COMMUNITY, CHALLENGES: R.CHALLENGES,
    CONDITIONS: R.CONDITIONS, GENERAL: C.GENERAL, PERSONAL: C.PERSONAL, NEUTRAL: C.NEUTRAL, TOWNSFOLK: AI.TOWNSFOLK, CARE: AI.CARE, SCORE: S.SCORE };
  for (const [path, value] of Object.entries(set)) {
    const segs = path.split(".");
    const walk = (obj, i) => {
      const k = segs[i];
      if (k === "*") { for (const v of Object.values(obj)) walk(v, i + 1); return; }
      let key = k;
      if (Array.isArray(obj) && !/^\d+$/.test(k)) { const j = obj.findIndex((x) => x.id === k); if (j < 0) throw new Error("no id " + k + " in " + path); key = j; }
      if (i === segs.length - 1) { if (value === null) delete obj[key]; else obj[key] = value; return; }
      if (obj[key] === undefined) obj[key] = {};
      walk(obj[key], i + 1);
    };
    walk(roots[segs[0]], 1);
  }
}

async function runGames(task) {
  await applyOverrides(task.set);
  const { createGame, advance } = await import("../web/js/engine/state.js");
  const { aiDecide } = await import("../web/js/engine/ai.js");
  const { scoreBreakdown } = await import("../web/js/engine/score.js");
  const B = await import("./bots/ladder.mjs");
  const human = await B.policyByName(task.policy, task.L4opts || {});
  // the townsfolk: aiDecide (selfish for the never-help town)
  const ai = task.aiSelfish ? (s, i) => aiDecide(s, i, { selfish: true }) : aiDecide;
  const out = [];
  for (let seed = task.from; seed < task.to; seed++) {
    const seats = ARCH.map((a) => ({ archetype: a, human: task.humans.includes(a) }));
    const st = createGame({ seed, seats, length: task.length || "short" });
    const stats = { passes: 0 };
    const acts = {};
    const wrapped = (s, i) => { const a = human(s, i); const k = a ? a.type + (a.card ? ":" + a.card : a.kind ? ":" + a.kind : "") : "end"; acts[k] = (acts[k] || 0) + 1; return a; };
    for (let g = 0; g < 4000 && st.phase === "play"; g++) {
      const ev = advance(st, ai);
      stats.passes += ev.filter((e) => e.type === "pass").length;
      B.humanTurns(st, wrapped, stats);
    }
    const b = scoreBreakdown(st);
    const hum = st.seats.filter((s) => s.human);
    const byHuman = (m) => hum.some((h) => h.idx === m.from);
    const helpish = (m) => m.type === "support" || m.type === "revive" || (m.type === "listen" && m.landed);
    for (const m of st.album) if (m.type === "community") { const k = "host:" + m.card + (m.hostPays ? "$" : ""); acts[k] = (acts[k] || 0) + 1; }
    out.push({
      seed, win: !!st.result?.win, score: b.total, parts: Object.fromEntries(b.parts.map((p) => [p.key, p.value])),
      round: st.round, freezes: st.album.filter((m) => m.type === "freeze").length,
      humanFroze: hum.some((h) => h.frozen || h.revivedOnce) ? 1 : 0,
      helps: st.album.filter((m) => byHuman(m) && helpish(m)).length,
      helpsAll: st.album.filter((m) => helpish(m) || m.type === "community").length,
      toHuman: st.album.filter((m) => (helpish(m) || m.type === "cover") && hum.some((h) => h.idx === m.to) && !byHuman(m)).length,
      passes: stats.passes,
      hLost: hum.reduce((a, h) => a + h.stats.healthLostToNeeds, 0) / Math.max(1, hum.length), acts,
    });
  }
  return out;
}

if (!isMainThread && workerData?.lib) { /* imported as a library */ }
else if (!isMainThread) {
  parentPort.on("message", async (task) => { parentPort.postMessage({ id: task.id, res: await runGames(task) }); });
} else if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith("--") ? [...a, [v.slice(2), arr[i + 1] === undefined || arr[i + 1].startsWith("--") ? "1" : arr[i + 1]]] : a), []));
  const SEED0 = +(args.seed0 || 1000);
  const N = +(args.n || 300), N4 = +(args.n4 || Math.min(N, 120));
  const levels = (args.levels || "L0,L1,L2,L3,L4").split(/[,;](?![^{]*})/);
  const setups = (args.setups || "solo,duo,quad").split(",");
  const checks = (args.checks ?? "nobody,spam").split(",").filter(Boolean);
  const set = args.set ? JSON.parse(args.set) : {};
  const nW = +(args.workers || 8);
  const LEN = args.length || "short";
  const L4opts = args.l4 ? JSON.parse(args.l4) : {};
  const configs = [];
  if (args.only !== "checks") for (const su of setups) for (const s of SETUPS[su]) for (const lv of levels)
    configs.push({ key: `${s.id}|${lv}`, setup: s.id, humans: s.humans, policy: lv, n: lv.startsWith("L4") ? N4 : N });
  if (args.only !== "table") {
    if (checks.includes("nobody")) {
      // everyone (humans and townsfolk alike) plays the townsfolk's plan with helping switched off: the strongest selfish town
      configs.push({ key: "nobody|everyone plays well, never helps", setup: "nobody", humans: [], policy: "L1", aiSelfish: true, n: N });
      configs.push({ key: "nobody|4 first-timers (L1)", setup: "nobody", humans: ARCH, policy: "L1", n: N });
      configs.push({ key: "nobody|4 townsfolk, all helping", setup: "nobody", humans: [], policy: "L1", n: N });
      // the same never-help town at each table size (the human-count rules apply): humans and townsfolk all play selfishly
      for (const su of setups) for (const st of SETUPS[su]) configs.push({ key: `nobody|${st.id} never helps`, setup: "nobody", humans: st.humans, policy: "L3s", aiSelfish: true, n: Math.min(N, 200) });
    }
    if (checks.includes("nodraw")) for (const a of ARCH) configs.push({ key: `nodraw|solo-${a}`, setup: "nodraw", humans: [a], policy: "L3nd", n: N });
    if (checks.includes("spam")) {
      const B = await import("./bots/ladder.mjs");
      for (const a of ARCH) for (const sp of B.SPAMS) { const pre = "spam";
        configs.push({ key: `spam|solo-${a}|${pre}:${sp}`, setup: `spam-${a}`, humans: [a], policy: `${pre}:${sp}`, n: Math.min(N, 200) });
      }
      if (!levels.includes("L2") || !setups.includes("solo")) for (const a of ARCH) configs.push({ key: `solo-${a}|L2`, setup: `solo-${a}`, humans: [a], policy: "L2", n: N });
    }
  }
  const chunk = (c) => (c.policy.startsWith("L4") ? 4 : 50);
  const tasks = [];
  for (const c of configs) for (let f = 0; f < c.n; f += chunk(c)) tasks.push({ id: tasks.length, key: c.key, humans: c.humans, policy: c.policy, aiSelfish: !!c.aiSelfish, length: LEN, from: SEED0 + f, to: SEED0 + Math.min(c.n, f + chunk(c)), set, L4opts });
  // L4 tasks first (longest)
  tasks.sort((a, b) => (b.policy.startsWith("L4")) - (a.policy.startsWith("L4")));
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const results = {};
  const t0 = Date.now();
  let done = 0;
  await new Promise((resolve, reject) => {
    let next = 0, live = 0;
    const workers = Array.from({ length: Math.min(nW, tasks.length) }, () => new Worker(new URL(import.meta.url)));
    const feed = (w) => {
      if (next >= tasks.length) { w.terminate(); if (--live === 0) resolve(); return; }
      w.postMessage(tasks[next++]);
    };
    for (const w of workers) {
      live++;
      w.on("message", (m) => {
        const t = byId.get(m.id);
        (results[t.key] ||= []).push(...m.res);
        done++;
        if (done % 20 === 0 || done === tasks.length) process.stderr.write(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${done}/${tasks.length} tasks\n`);
        feed(w);
      });
      w.on("error", reject);
      feed(w);
    }
  });
  const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
  const agg = {};
  for (const [k, rs] of Object.entries(results)) {
    rs.sort((a, b) => a.seed - b.seed);
    const sc = rs.map((r) => r.score);
    agg[k] = { n: rs.length, win: mean(rs.map((r) => +r.win)), score: mean(sc), sd: sd(sc), freezes: mean(rs.map((r) => r.freezes)),
      humanFroze: mean(rs.map((r) => r.humanFroze)), helps: mean(rs.map((r) => r.helps)), helpsAll: mean(rs.map((r) => r.helpsAll)),
      toHuman: mean(rs.map((r) => r.toHuman)), passes: mean(rs.map((r) => r.passes)), round: mean(rs.map((r) => r.round)),
      hLost: mean(rs.map((r) => r.hLost)),
      acts: (() => { const t = {}; for (const r of rs) for (const [k, v] of Object.entries(r.acts)) t[k] = (t[k] || 0) + v / rs.length; return t; })(),
      parts: Object.fromEntries(["rounds", "win", "health", "unpaid", "freezes"].map((p) => [p, mean(rs.map((r) => r.parts[p] || 0))])) };
  }
  // paired gap between consecutive levels (same seeds)
  const paired = (ka, kb) => {
    const A = results[ka], Bv = results[kb]; if (!A || !Bv) return null;
    const m = new Map(A.map((r) => [r.seed, r.score]));
    const d = Bv.filter((r) => m.has(r.seed)).map((r) => r.score - m.get(r.seed));
    return { d: mean(d), se: sd(d) / Math.sqrt(Math.max(1, d.length)), n: d.length };
  };
  const pct = (v) => (100 * v).toFixed(0).padStart(3) + "%";
  const lines = [];
  lines.push(`length ${LEN} seeds ${SEED0}..${SEED0 + N - 1} set=${JSON.stringify(set)} n=${N} n4=${N4} l4=${JSON.stringify(L4opts)} elapsed=${((Date.now() - t0) / 1000).toFixed(0)}s`);
  lines.push("setup               level  win   score ± sd     gap(prev) ± se   frz  hFroze helps(h) toHum pass  hpLost");
  for (const su of setups) for (const s of SETUPS[su]) {
    if (args.only === "checks") break;
    let prev = null;
    for (const lv of levels) {
      const k = `${s.id}|${lv}`; const a = agg[k]; if (!a) continue;
      const g = prev ? paired(prev, k) : null;
      lines.push(`${s.id.padEnd(19)} ${lv.padEnd(5)} ${pct(a.win)} ${a.score.toFixed(0).padStart(6)} ± ${a.sd.toFixed(0).padEnd(4)} ${g ? (g.d >= 0 ? "+" : "") + g.d.toFixed(0).padStart(4) + " ± " + g.se.toFixed(0).padEnd(3) : "            "}  ${a.freezes.toFixed(2).padStart(5)} ${pct(a.humanFroze).padStart(6)} ${a.helps.toFixed(1).padStart(7)} ${a.toHuman.toFixed(1).padStart(5)} ${a.passes.toFixed(1).padStart(4)} ${a.hLost.toFixed(1).padStart(6)}`);
      prev = k;
    }
    const l1 = agg[`${s.id}|L1`], l4 = agg[`${s.id}|L4`] || agg[`${s.id}|L3`];
    if (l1 && l4) lines.push(`${"".padEnd(19)} learning curve (L1→${agg[`${s.id}|L4`] ? "L4" : "L3"}) = ${(l4.score - l1.score).toFixed(0)} = ${(100 * (l4.score - l1.score) / l4.score).toFixed(0)}% of top`);
  }
  const ckeys = Object.keys(agg).filter((k) => k.startsWith("nobody|"));
  if (ckeys.length) { lines.push("", "town checks                               win   score  freezes"); for (const k of ckeys) lines.push(`${k.padEnd(40)} ${pct(agg[k].win)} ${agg[k].score.toFixed(0).padStart(6)} ${agg[k].freezes.toFixed(2).padStart(6)}`); }
  const nkeys = Object.keys(agg).filter((k) => k.startsWith("nodraw|"));
  if (nkeys.length) { lines.push("", "never draw an Event card (L3 without draws) vs L3 / L4, paired"); for (const k of nkeys) { const su = k.split("|")[1]; const g3 = paired(`${su}|L3`, k), g4 = paired(`${su}|L4`, k); lines.push(`  ${su.padEnd(14)} ${pct(agg[k].win)} ${agg[k].score.toFixed(0).padStart(5)}  vs L3 ${g3 ? (g3.d >= 0 ? "+" : "") + g3.d.toFixed(0) + " ± " + g3.se.toFixed(0) : "?"}  vs L4 ${g4 ? (g4.d >= 0 ? "+" : "") + g4.d.toFixed(0) + " ± " + g4.se.toFixed(0) + " (n " + g4.n + ")" : "?"}`); } }
  const skeys = Object.keys(agg).filter((k) => k.startsWith("spam|"));
  if (skeys.length) {
    lines.push("", "spam checks (solo): best spam per archetype vs L2 (paired)");
    for (const a of ARCH) {
      const l2 = agg[`solo-${a}|L2`];
      const mine = skeys.filter((k) => k.includes(`solo-${a}|`)).sort((x, y) => agg[y].score - agg[x].score);
      lines.push(`  ${a.padEnd(8)} L2 ${l2 ? l2.score.toFixed(0) : "?"} (${l2 ? pct(l2.win) : ""})  top spams: ` + mine.slice(0, 4).map((k) => `${k.split("|")[2]} ${agg[k].score.toFixed(0)} (${pct(agg[k].win).trim()})`).join(", "));
      const beat = mine.filter((k) => l2 && agg[k].score >= l2.score);
      if (l2 && mine[0]) { const g = paired(`solo-${a}|L2`, mine[0]); lines.push(`    best spam − L2 = ${g.d.toFixed(0)} ± ${g.se.toFixed(0)} (paired)`); }
      if (beat.length) lines.push(`    !! beats L2: ${beat.map((k) => k.split("|")[2]).join(", ")}`);
    }
  }
  console.log(lines.join("\n"));
  if (args.acts) { lines.push("", "actions per game (human seats)"); for (const [k, a] of Object.entries(agg)) if (!k.startsWith("spam|")) lines.push(`  ${k.padEnd(34)} ` + Object.entries(a.acts).sort((x, y) => y[1] - x[1]).slice(0, 12).map(([x, v]) => `${x}=${v.toFixed(1)}`).join(" ")); }
  if (args.json) { mkdirSync(dirname(args.json), { recursive: true }); writeFileSync(args.json, JSON.stringify({ set, agg, games: Object.fromEntries(Object.entries(results).map(([k, rs]) => [k, rs.map((r) => [r.seed, +r.win, r.score, r.round, r.freezes, r.parts])])) })); }
}
