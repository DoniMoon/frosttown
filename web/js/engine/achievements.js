// Achievements. evaluateAchievements(state, seatIdx) -> ids earned by that seat in this (finished) game.
// Pure: reads the game state only (call it on a finished game). Retired ids (RETIRED_ACHIEVEMENTS) that a store
// may still hold are ignored when shown or counted.
// Storage is the caller's: per browser (localStorage `frosttown:ach`) and, online, on the server per player token.
// length: the game lengths where it can be earned (missing = any). Each definition: { id, title, text, group, length? }.
import { ARCHETYPES, ARCHETYPE_ORDER } from "./rules.js";
import { chaptersFor } from "./backstory.js";

export const ACHIEVEMENTS = [
  { id: "good_listener", group: "help", title: "Every word landed", text: "Three talks in one winter where all three of your lines fit." },
  { id: "on_me", group: "help", title: "It's on me", text: "Host a get-together and pay for a neighbor who couldn't afford it." },
  ...ARCHETYPE_ORDER.map((a) => ({ id: `survive_${a}`, group: "survive", title: `Made it: ${ARCHETYPES[a].name.replace(/^The /, "")}`,
    text: `Get the town through a winter playing the ${ARCHETYPES[a].name.replace(/^The /, "")}.` })),
  { id: "no_freeze", group: "survive", title: "Nobody froze", text: "Get through a winter without anyone freezing." },
  { id: "clean_short", group: "survive", title: "Clean sweep", text: "Win a Short winter with no need left unpaid.", length: ["short"] },
  { id: "long_winter", group: "survive", title: "The long winter", text: "Get the town through a Long winter.", length: ["long"] },
  { id: "whole_story", group: "story", title: "The whole story", text: "See every chapter of your own character's backstory in a Long winter.", length: ["long"] },
];
export const ACHIEVEMENT_IDS = ACHIEVEMENTS.map((a) => a.id);
// Ids the game does not award (personality reads, help that fit) that stored lists may still hold: they are filtered out.
export const RETIRED_ACHIEVEMENTS = ["read_proud", "read_anxious", "read_avoidant", "read_stoic", "read_social", "read_selfcritical",
  "read_all", "quick_read", "fit_meal", "fit_groceries", "fit_bill", "fit_ride", "fit_fix", "fit_gift"];
export const isAchievement = (id) => ACHIEVEMENT_IDS.includes(id);
export const achievementById = (id) => ACHIEVEMENTS.find((a) => a.id === id);

export function evaluateAchievements(state, seatIdx) {
  const out = [];
  const seat = state.seats[seatIdx];
  if (!seat || state.phase !== "over") return out;
  const win = !!(state.result && state.result.win);
  if ((seat.stats.talks?.perfect || 0) >= 3) out.push("good_listener");
  if ((seat.stats.hostPaid || 0) > 0) out.push("on_me");
  if (win) {
    out.push(`survive_${seat.archetype}`);
    if (!state.album.some((m) => m.type === "freeze")) out.push("no_freeze");
    if (state.length === "short" && state.seats.every((s) => s.stats.healthLostToNeeds === 0)) out.push("clean_short");
    if (state.length === "long") out.push("long_winter");
  }
  if (state.length === "long" && state.backstories) {
    const all = chaptersFor(seat.archetype).map((c) => c.id);
    if (all.length && all.every((id) => seat.chapters.includes(id))) out.push("whole_story");
  }
  return out;
}
