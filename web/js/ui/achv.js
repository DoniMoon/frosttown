// Achievements kept in this browser (localStorage `frosttown:ach`): { id: { t: timestamp, length, archetype } }.
// Online games also bring them from the server (final.achievements); both end up here. Gallery on the title screen.
import { el, icon } from "./dom.js";
import { openModal } from "./modal.js";
import { store } from "./store.js";
import { ACHIEVEMENTS, evaluateAchievements, isAchievement } from "../engine/achievements.js";

const KEY = "ach";
export const earnedAll = () => store.get(KEY, {}) || {};
// record what a seat earned in a finished game; returns { earned: [ids this game], fresh: [ids new to this browser] }
export function recordAchievements(state, seatIdx, fromServer = null) {
  let earned = [];
  try { earned = Array.isArray(fromServer) ? fromServer : evaluateAchievements(state, seatIdx); } catch (e) { console.warn("FrostTown achievements:", e.message); earned = []; }
  earned = earned.filter(isAchievement);   // retired ids are not shown
  const all = earnedAll(); const fresh = [];
  for (const id of earned) if (!all[id]) { all[id] = { t: Date.now(), length: state.length || null, archetype: state.seats[seatIdx]?.archetype || null }; fresh.push(id); }
  store.set(KEY, all);
  return { earned, fresh };
}
const GROUP = { help: "Helping", survive: "Making it through", story: "Stories" };
export function achievementTile(a, have, fresh = false) {
  return el("div", { class: `ach ${have ? "have" : "locked"} ${fresh ? "fresh" : ""}`, "data-id": a.id, title: a.text },
    el("span", { class: "ai" }, icon(have ? "trophy" : "star")), el("b", {}, a.title), el("small", {}, a.text), fresh ? el("span", { class: "new" }, "New") : null);
}
// extra: [{id, at, length, where}] from online.achievements() (local + server), or null for this browser only
export function achievementGallery(extra = null) {
  const all = { ...earnedAll() };
  if (Array.isArray(extra)) for (const x of extra) if (x && x.id && !all[x.id]) all[x.id] = { t: x.at || null, length: x.length || null, where: x.where };
  const n = ACHIEVEMENTS.filter((a) => all[a.id]).length;
  const groups = Object.keys(GROUP).map((g) => {
    const list = ACHIEVEMENTS.filter((a) => a.group === g); if (!list.length) return null;
    return el("div", {}, el("h3", {}, GROUP[g]), el("div", { class: "achs" }, ...list.map((a) => achievementTile(a, !!all[a.id]))));
  });
  const m = openModal([el("h2", {}, "Achievements"), el("p", { class: "sub" }, `${n} of ${ACHIEVEMENTS.length} earned${Array.isArray(extra) ? " (here and online)" : " (kept in this browser)"}.`), ...groups.filter(Boolean),
    el("div", { class: "foot" }, el("button", { class: "btn primary", onclick: () => m.close() }, "Close"))], { wide: true, dismiss: true, cls: "achm" });
  return m.done;
}
export const achievementCount = () => { const all = earnedAll(); return { have: ACHIEVEMENTS.filter((a) => all[a.id]).length, of: ACHIEVEMENTS.length }; };
