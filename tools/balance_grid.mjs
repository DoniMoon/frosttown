// Balance search helper: runs tools/balance.mjs once per (config, length) and prints one compact line each.
//   node tools/balance_grid.mjs <grid.json> [--lengths short,standard,long] [--n 200] [--levels L0,L1,L2,L3] [--setups solo,duo,quad]
//                               [--out raw/pass5/grid] [--seed0 1000] [--workers 8]
// grid.json: {"name": {set overrides}, ...} (the --set of balance.mjs). Summaries only:  node tools/balance_grid.mjs --summary <dir>
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : d; };
const ARCH = ["white", "blue", "student", "elder"];
const pct = (v) => (v === undefined ? "  -" : String(Math.round(100 * v)).padStart(3));
const sc = (v) => (v === undefined ? "   -" : String(Math.round(v)).padStart(4));
export function summarize(file) {
  const { agg } = JSON.parse(readFileSync(file, "utf8"));
  const g = (k) => agg[k];
  const lv = [...new Set(Object.keys(agg).filter((k) => k.startsWith("solo-")).map((k) => k.split("|")[1]))];
  const parts = [];
  for (const l of lv) parts.push(`${l} ${ARCH.map((a) => pct(g(`solo-${a}|${l}`)?.win)).join("/")} ${sc(ARCH.reduce((s, a) => s + (g(`solo-${a}|${l}`)?.score || 0), 0) / 4)}`);
  const duo = Object.keys(agg).filter((k) => k.startsWith("duo-"));
  for (const l of ["L1", "L2"]) { const ks = duo.filter((k) => k.endsWith("|" + l)); if (ks.length) parts.push(`2p${l} ${ks.map((k) => pct(agg[k].win)).join("/")}`); }
  for (const l of ["L1", "L2", "L3"]) if (g(`quad|${l}`)) parts.push(`4p${l} ${pct(g(`quad|${l}`).win)}`);
  const nh = Object.keys(agg).filter((k) => k.startsWith("nobody|") && k.endsWith("never helps")).map((k) => agg[k].win);
  if (nh.length) parts.push(`nohelp ≤${pct(Math.max(...nh))}`);
  if (g("nobody|4 townsfolk, all helping")) parts.push(`AI ${pct(g("nobody|4 townsfolk, all helping").win)}`);
  const hp = (l) => ARCH.map((a) => (g(`solo-${a}|${l}`)?.hLost ?? 0).toFixed(0)).join("/");
  if (g("solo-white|L2")) parts.push(`hpLost L2 ${hp("L2")}`);
  return parts.join(" | ");
}
// Get-togethers and support by kind per game (L2 / L3).
export function gaps(file) {
  const { agg } = JSON.parse(readFileSync(file, "utf8"));
  const out = [];
  for (const l of ["L2", "L3"]) {
    const t = {};
    for (const [k, a] of Object.entries(agg)) if (/^solo-/.test(k) && k.endsWith("|" + l)) for (const [x, v] of Object.entries(a.acts || {})) if (/^(community|support|activity|host)/.test(x)) t[x] = (t[x] || 0) + v / 4;
    out.push(`${l} per game (solo human, mean of 4 seats): ` + Object.entries(t).sort((a, b) => b[1] - a[1]).map(([x, v]) => `${x.replace(/^(community|support|activity):/, "")}=${v.toFixed(1)}`).join(" "));
  }
  return out.join("\n");
}
// Markdown tables from a balance.mjs --json file: win % · mean score (paired gap to the level on the left ± se).
export function mdTables(file) {
  const { agg, games } = JSON.parse(readFileSync(file, "utf8"));
  const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
  const gap = (ka, kb) => { const A = games[ka], Bv = games[kb]; if (!A || !Bv) return null; const m = new Map(A.map((r) => [r[0], r[2]])); const d = Bv.filter((r) => m.has(r[0])).map((r) => r[2] - m.get(r[0])); return `${d.length && mean(d) >= 0 ? "+" : ""}${Math.round(mean(d))}±${Math.round(sd(d) / Math.sqrt(Math.max(1, d.length)))}`; };
  const LV = ["L0", "L1", "L2", "L3", "L4"];
  const rows = [`| Seat | ${LV.join(" | ")} |`, `|---|${LV.map(() => "---").join("|")}|`];
  const setups = [...new Set(Object.keys(agg).filter((k) => /^(solo|duo|trio|quad)/.test(k)).map((k) => k.split("|")[0]))];
  for (const su of setups) {
    let prev = null; const cells = [];
    for (const l of LV) {
      const k = `${su}|${l}`, a = agg[k];
      if (!a) { cells.push("–"); continue; }
      // L4 is compared with L3
      const ref = l === "L4" ? `${su}|L3` : prev;
      const g = ref && l !== "L0" ? gap(ref, k) : null;
      cells.push(`${Math.round(100 * a.win)}% · ${Math.round(a.score)}${g ? ` (${g})` : ""}`);
      if (l !== "L4") prev = k;
    }
    rows.push(`| ${su.replace("solo-", "").replace("duo-", "")} | ${cells.join(" | ")} |`);
  }
  return rows.join("\n");
}
if (argv[0] === "--md") { for (const f of argv.slice(1)) console.log(f, "\n" + mdTables(f)); }
else if (argv[0] === "--gaps") { for (const f of argv.slice(1)) console.log(f, "\n" + gaps(f)); }
else if (argv[0] === "--summary") {
  const dir = argv[1];
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) console.log(f.replace(/\.json$/, "").padEnd(28), summarize(`${dir}/${f}`));
} else {
  const grid = JSON.parse(readFileSync(argv[0], "utf8"));
  const out = opt("out", "raw/pass5/grid"); mkdirSync(out, { recursive: true });
  const lengths = opt("lengths", "short,standard,long").split(",");
  for (const [name, set] of Object.entries(grid)) for (const L of lengths) {
    const file = `${out}/${name}-${L}.json`;
    if (!existsSync(file)) execFileSync("node", ["tools/balance.mjs", "--n", opt("n", "200"), "--seed0", opt("seed0", "1000"), "--levels", opt("levels", "L0;L1;L2;L3"),
      "--setups", opt("setups", "solo,duo,quad"), "--checks", opt("checks", "nobody"), "--workers", opt("workers", "8"), "--length", L, "--set", JSON.stringify(set), "--json", file], { stdio: ["ignore", "ignore", "ignore"] });
    console.log(`${name}-${L}`.padEnd(28), summarize(file));
  }
}
