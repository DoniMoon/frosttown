// End of the winter: the debrief, then the memory photo booth.
//   - who you helped and how, who helped you, the kinds of help, how many of your talks landed
//   - looking after yourself vs helping, next to how often someone needed help you could give (help count is not altruism)
//   - the score breakdown, achievements earned, your best / the High Scores
// online.js calls renderAlbum(root, state, {onAgain, onTitle}) and adds its own server score box; local games pass local:true.
import { el, icon, charSrc, plural } from "./dom.js";
import { albumCaption, amounts, list } from "./text.js";
import { CHALLENGES, SUPPORT, SUPPORT_ORDER, LENGTHS, RES_NAME } from "../engine/rules.js";
import { ACHIEVEMENTS } from "../engine/achievements.js";
import { scoreBreakdown, SCORE } from "../engine/score.js";
import { achievementTile, recordAchievements } from "./achv.js";
import { audio } from "./audio.js";

const ICON = { gift: "gift", support: "gift", listen: "ear", medicine: "health", community: "people", close: "heart", cover: "heart", revive: "fire", freeze: "snow", grief: "cloud", challenge: "snow", survived: "star", win: "star", loss: "snow", backstory: "book" };
const times = (n) => `${n} time${n === 1 ? "" : "s"}`;
const MOT = RES_NAME.ability;

// what one seat did for each other seat, from the album (supports and talks) and the stats (get-togethers)
function helpBetween(state, from, to) {
  const out = [];
  for (const m of state.album || []) {
    if (m.from !== from || m.to !== to) continue;
    if (m.type === "support" && m.from !== m.to) out.push({ kind: m.kind });
    else if (m.type === "listen") out.push({ kind: "talk", landed: !!m.landed });
    else if (m.type === "revive") out.push({ kind: "revive" });
  }
  for (const m of state.album || []) if (m.type === "community" && m.seat === from && (m.guests || []).includes(to)) out.push({ kind: "together" });
  return out;
}
const KIND_LABEL = { ...Object.fromEntries(SUPPORT_ORDER.map((k) => [k, SUPPORT[k].title.toLowerCase()])), talk: "a talk", revive: "brought back", together: "a get-together" };
function helpPhrase(items) {
  const by = {};
  for (const x of items) { const b = (by[x.kind] ||= { n: 0, landed: 0 }); b.n++; if (x.landed) b.landed++; }
  return Object.entries(by).map(([k, b]) => {
    const tail = k === "talk" ? `${b.landed} landed` : "";
    return `${b.n > 1 ? `${b.n}× ` : ""}${KIND_LABEL[k] || k}${tail ? ` (${tail})` : ""}`;
  }).join(", ");
}

// The game-over line in the viewer's words: the engine's reason names the seat ("Larry froze and nobody could bring
// them back"), which a solo player only knows as "You"; and a neighbor brought back once who froze again says so.
function endReason(state, solo) {
  const raw = state.result?.reason || "";
  const f = state.seats.find((s) => s.frozen && raw.startsWith(s.name + " froze"));
  if (!f) return raw;
  const you = solo && f.human;
  const who = you ? "You" : f.name;
  if (f.revivedOnce) return you ? "You froze again. You can only be brought back once" : `${who} froze again. Each neighbor can only be brought back once`;
  if (/in time$/.test(raw)) return `${who} froze and nobody came in time`;
  return `${who} froze and nobody could bring ${you ? "you" : f.name} back`;
}

export function renderAlbum(root, state, opts = {}) {
  const { onAgain, onTitle, local = false, track = {}, best = null, onBoard = null } = opts;
  root.innerHTML = "";
  const win = !!state.result?.win;
  const S = (k) => state.seats[k];
  const humans = state.seats.filter((s) => s.human);
  const solo = humans.length === 1;
  const img = (k, mood) => el("img", { src: charSrc(S(k).animal, mood), alt: "" });
  const sections = [];

  // ---- score (local games; online.js adds the server's box) ----
  let scoreBox = null;
  if (local) {
    let b = null; try { b = scoreBreakdown(state); } catch (e) { b = null; }
    if (b) scoreBox = el("div", { class: "scorebox", id: "local-score" },
      el("div", { class: "sh" }, el("span", {}, "Score"), el("b", {}, String(b.total)),
        best ? el("span", { class: b.total > best.score ? "good" : "muted" }, b.total > best.score ? `New best (was ${best.score})` : `Your best: ${best.score}`) : el("span", { class: "muted" }, "Your first score on this length")),
      el("p", { class: "sub", id: "score-how" }, `The town's score: +${SCORE.round} for every round survived and +${SCORE.win} for making it through. If the town makes it, +${SCORE.health} for each Health left, −${-SCORE.unpaid} for each Health lost to unpaid costs and −${-SCORE.freeze} for each freeze.`),
      el("ul", { class: "parts" }, ...b.parts.map((p) => el("li", { class: p.value < 0 ? "neg" : "" }, el("span", {}, p.label, p.detail ? el("small", { class: "detail" }, p.detail) : null), el("b", {}, `${p.value > 0 ? "+" : ""}${p.value}`)))),
      onBoard ? el("button", { class: "btn small", id: "album-board", onclick: () => { audio.play("click"); onBoard(); } }, icon("trophy"), " High Scores") : null);
  }

  // ---- per person at this screen ----
  for (const h of humans) {
    const you = solo ? "You" : h.name; const your = solo ? "your" : `${h.name}'s`;
    const block = el("div", { class: "debrief", "data-seat": h.idx });
    if (!solo) block.append(el("h3", {}, h.name));
    // help given / received
    const others = state.seats.filter((t) => t.idx !== h.idx);
    const gave = others.map((t) => [t, helpBetween(state, h.idx, t.idx)]).filter(([, x]) => x.length);
    const got = others.map((t) => [t, helpBetween(state, t.idx, h.idx)]).filter(([, x]) => x.length);
    block.append(el("h4", {}, `${solo ? "Who you helped" : "Who they helped"}, and how`),
      gave.length ? el("ul", { class: "helplist" }, ...gave.map(([t, x]) => el("li", {}, el("b", {}, `${t.name}: `), helpPhrase(x)))) : el("p", { class: "muted" }, "Nobody this time."),
      el("h4", {}, `Who helped ${solo ? "you" : h.name}`),
      got.length ? el("ul", { class: "helplist" }, ...got.map(([t, x]) => el("li", {}, el("b", {}, `${t.name}: `), helpPhrase(x)))) : el("p", { class: "muted" }, "Nobody this time."));
    // talks, balance, opportunities
    const st = h.stats || {};
    const talks = st.talks || { n: 0, landed: 0 };
    const supN = st.support ? Object.values(st.support).reduce((a, v) => a + (v.n || 0), 0) : 0;
    const selfFix = (state.album || []).filter((m) => m.type === "support" && m.from === h.idx && m.to === h.idx).length;
    const selfCare = (st.rests || 0) + (st.meditations || 0) + selfFix;
    const helpN = supN + (talks.n || 0) + (st.hosted || 0) + (st.revived || 0);
    const tr = track[h.idx];
    const rows = [
      [`Talks that landed`, talks.n ? `${talks.landed || 0} of ${plural(talks.n, "talk")}` : "no talks"],
      [`Looking after ${solo ? "yourself" : "themselves"}`, `${plural(selfCare, "time")} (rest, meditation${selfFix ? ", fixing your own" : ""}) · helping others: ${plural(helpN, "time")}`],
      tr ? [`When help was needed`, `in ${tr.opps} of ${plural(tr.turns, "turn")} someone needed help ${solo ? "you" : "they"} could give. ${solo ? "You" : "They"} helped in ${tr.helped} of them.`] : null,
      [`Lost to short rounds`, `${st.healthLostToNeeds || 0} Health`],
    ].filter(Boolean);
    block.append(el("h4", {}, "The balance"), el("table", { class: "kv" }, el("tbody", {}, ...rows.map(([k, v]) => el("tr", {}, el("th", {}, k), el("td", {}, v))))),
      el("p", { class: "sub" }, `Helping more is not caring more. Some turns there was little to give. ${solo ? "Your" : "Their"} ${MOT} and Money set what was possible.`));
    // achievements
    // online: the server's list for your seat (final.achievements) when it sends one
    const fromServer = opts.final && Array.isArray(opts.final.achievements) && (opts.viewer === undefined || opts.viewer === h.idx) ? opts.final.achievements.map((x) => (typeof x === "string" ? x : x && x.id)).filter(Boolean) : null;
    const ach = (opts.achievements && opts.achievements[h.idx]) || (state.phase === "over" ? recordAchievements(state, h.idx, fromServer) : { earned: [], fresh: [] });
    if (ach.earned.length) block.append(el("h4", {}, "Achievements this winter"), el("div", { class: "achs" }, ...ach.earned.map((id) => ACHIEVEMENTS.find((a) => a.id === id)).filter(Boolean).map((a) => achievementTile(a, true, ach.fresh.includes(a.id)))));
    sections.push(block);
  }

  // ---- memory photo booth ----
  const key = (state.album || []).filter((m) => ["freeze", "revive", "challenge", "survived", "win", "loss"].includes(m.type));
  const kind = (state.album || []).filter((m) => ["gift", "support", "listen", "medicine", "community", "close", "cover", "backstory"].includes(m.type) && (m.type !== "listen" || m.landed) && (m.type !== "support" || m.from !== m.to));
  const keep = new Set([...key, ...kind.slice(-Math.max(6, 24 - key.length))]);
  const polaroids = (state.album || []).filter((m) => keep.has(m)).map((m, i) => {
    const dark = ["challenge", "freeze", "loss"].includes(m.type);
    const photo = el("div", { class: `photo ${dark ? "storm" : ""}` });
    if (m.type === "community") photo.append(img(m.seat, "happy"), ...m.guests.map((g) => img(g, "happy")));
    else if (m.type === "close") photo.append(img(m.a, "happy"), img(m.b, "happy"));
    else if (m.from !== undefined && m.to !== undefined) photo.append(img(m.from, "neutral"), img(m.to, "happy"));
    else if (m.seat !== undefined) photo.append(img(m.seat, m.type === "freeze" ? "frozen" : m.type === "backstory" ? "neutral" : "sad"));
    else state.seats.forEach((s) => photo.append(img(s.idx, m.type === "challenge" ? "worried" : m.type === "loss" ? (s.frozen ? "frozen" : "sad") : "happy")));
    photo.append(el("span", { class: "ic" }, icon(ICON[m.type] || "snow")));
    return el("div", { class: "polaroid", style: { "--rot": `${((i * 37) % 7 - 3) * .6}deg` } }, photo, el("div", { class: "when" }, `Round ${m.round}${m.challenge ? " · " + CHALLENGES[m.challenge].title : ""}`), el("div", { class: "cap" }, albumCaption(m, state)));
  });
  const stats = state.seats.map((s) => {
    const t = s.stats || {}; const lines = [];
    const sup = t.support ? Object.values(t.support).reduce((a, v) => a + v.n, 0) : 0;
    lines.push(`Helped ${times(sup)}. Was helped ${times(t.supported || 0)}.`);
    lines.push(`Listened ${times(t.listened || 0)}. Was listened to ${times(t.listenedTo || 0)}.`);
    if (t.hosted || t.joined) lines.push(`Hosted ${times(t.hosted)}. Went along ${times(t.joined)}.`);
    if (t.covered || t.coveredBy) lines.push(`Covered a close neighbor ${times(t.covered)}. Was covered ${times(t.coveredBy)}.`);
    const rv = (state.album || []).find((m) => m.type === "revive" && m.from === s.idx); if (rv) lines.push(`Brought ${S(rv.to).name} back from the cold.`);
    const rb = (state.album || []).find((m) => m.type === "revive" && m.to === s.idx); if (rb) lines.push(`Was brought back by ${S(rb.from).name}.`);
    lines.push(`Lost ${t.healthLostToNeeds || 0} Health to short rounds. Ended with ${s.res.health} Health.`);
    return el("div", { class: "pstat" }, el("b", {}, `${s.name}${s.human ? (solo ? " (you)" : " (player)") : ""}${s.frozen ? " · frozen" : ""}`), ...lines.map((l) => el("div", {}, l)));
  });
  const mirror = humans.map((h) => {
    const t = h.stats || {};
    const sup = t.support ? Object.values(t.support).reduce((a, v) => a + v.n, 0) : 0;
    const helped = sup + (t.listened || 0) + (t.hosted || 0) + (t.covered || 0) + (t.revived || 0);
    const got = (t.supported || 0) + (t.listenedTo || 0) + (t.joined || 0) + (t.coveredBy || 0) + ((state.album || []).some((m) => m.type === "revive" && m.to === h.idx) ? 1 : 0);
    return el("div", { class: "mirror" }, `${h.name}, this winter you leaned on a neighbor ${times(got)}, and a neighbor leaned on you ${times(helped)}.`);
  });
  const th = state.seats.reduce((a, s) => a + s.res.health, 0);
  const reason = endReason(state, solo);
  const L = LENGTHS[state.length] || null;
  root.append(el("div", { class: "album" },
    el("div", {}, el("h2", { class: win ? "win" : "" }, win ? "FrostTown made it." : "FrostTown froze."),
      el("p", { class: "sub" }, win ? `${L ? `${L.title} winter: ` : ""}${plural(state.challengesTotal || 1, "challenge")}, ${state.rounds || state.round} rounds, all four still standing. Town health ${th}.` : `${reason ? reason[0].toUpperCase() + reason.slice(1) : "The winter was too long"}. Round ${state.round}.`)),
    scoreBox,
    ...sections,
    ...mirror,
    el("h3", {}, "Memory photo booth"),
    polaroids.length ? el("div", { class: "polaroids" }, ...polaroids) : el("p", { class: "sub" }, "No photos this time."),
    el("h3", {}, "The winter in numbers"),
    el("div", { class: "stats-grid" }, ...stats),
    el("div", { class: "foot" }, el("button", { class: "btn primary big", id: "album-again", onclick: () => { audio.play("click"); onAgain && onAgain(); } }, "Another winter"), el("button", { class: "btn ghost big", id: "album-title", onclick: () => { audio.play("click"); onTitle && onTitle(); } }, "Title"))));
  root.scrollTop = 0;
}
export { amounts, list };
