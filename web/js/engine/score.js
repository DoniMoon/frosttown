// High Score. Pure: reads a finished (or running) game state, returns integers. Server and UI only call scoreOf /
// scoreBreakdown. The score is the town's: it counts outcomes (what happened to the neighbors), never how many actions anyone took.
//   Rounds survived              +20 a round          (a winter lost in round 7 beats one lost in round 3)
//   Made it through the winter   +300
//   and, only when the town made it:
//   Town health at the end       +4 per Health, each neighbor counted up to their starting Health
//   Needs nobody could pay       −2 per unit of Money or Motivation missing at a round end (each is a moment nobody helped)
//   Neighbors who froze          −25 each (frozen and brought back)
import { RULES, ARCHETYPES } from "./rules.js";

export const SCORE = { win: 300, round: 20, health: 4, unpaid: -2, freeze: -25 };

// Short lines for a rules page (concept, end screen).
export const SCORE_TEXT = [
  `Rounds survived: +${SCORE.round} for each round.`,
  `Made it through the winter: +${SCORE.win}.`,
  `Only when the town makes it: +${SCORE.health} for each Health left at the end (no one counts above their starting Health), ` +
    `−${-SCORE.unpaid} for each Health lost because Money or Motivation ran short at a round end, and −${-SCORE.freeze} each time a neighbor froze.`,
];

const roundsOf = (state) => state.rounds ?? RULES.rounds;

export function scoreBreakdown(state) {
  const seats = state.seats;
  const R = roundsOf(state);
  const win = !!(state.result && state.result.win);
  // a round counts once its round end has passed; a winter that was survived counts every round
  const roundsSurvived = win ? R : Math.max(0, Math.min(state.round, R) - 1);
  const health = seats.reduce((a, s) => a + (s.frozen ? 0 : Math.min(s.res.health, ARCHETYPES[s.archetype].base.health)), 0);
  const unpaid = seats.reduce((a, s) => a + s.stats.healthLostToNeeds, 0);
  const freezes = state.album.filter((m) => m.type === "freeze").length;
  // label: what the line is; detail: what the number counts and what each one is worth (a bare "85 × 2" is hard to read)
  const pl = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
  const parts = [
    { key: "rounds", label: "Rounds survived", detail: `${pl(roundsSurvived, "round")}, +${SCORE.round} each`, value: SCORE.round * roundsSurvived },
    { key: "win", label: "Made it through the winter", detail: win ? `+${SCORE.win} for lasting all ${R} rounds` : `+${SCORE.win} if the town lasts all ${R} rounds`, value: win ? SCORE.win : 0 },
  ];
  if (win) parts.push(
    { key: "health", label: "Health left at the end", detail: `${health} Health across the town, +${SCORE.health} each (no one counts above their starting Health)`, value: SCORE.health * health },
    { key: "unpaid", label: "Health lost to unpaid needs", detail: `${unpaid} Health lost when Money or Motivation ran short at a round end, −${-SCORE.unpaid} each`, value: SCORE.unpaid * unpaid },
    { key: "freezes", label: "Freezes", detail: freezes ? `${pl(freezes, "time")} a neighbor froze, −${-SCORE.freeze} each` : `No one froze (−${-SCORE.freeze} each time someone does)`, value: SCORE.freeze * freezes },
  );
  return { total: parts.reduce((a, p) => a + p.value, 0), parts };
}

export const scoreOf = (state) => scoreBreakdown(state).total;
