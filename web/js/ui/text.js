// Everything the game says about what happened: the message box, the ticker and log, the album.
import { CHALLENGES, CONDITIONS, COMMUNITY, ACTIVITIES, RULES, SUPPORT, resName } from "../engine/rules.js";
import { SUPPORT_FALLBACK } from "../engine/support_lines.js";
import { BACKSTORIES } from "../engine/backstory.js";
import { fillName } from "../engine/listen.js";
import { cardById } from "../engine/cards.js";

const cap = (k) => k[0].toUpperCase() + k.slice(1);
export const pick = (arr, n) => arr[Math.abs(n) % arr.length];
export function amounts(o) {
  const parts = Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${v} ${resName(k)}`);
  return parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0] || "";
}
export function list(names) { return names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0] || ""; }

// what a drawn card did, as the rest of a sentence after the name
export const CARD_PHRASE = {
  flu: "came down with the flu", accident: "slipped on the ice and broke a leg", scam: "got scammed on the phone", lottery: "won a small lottery",
  food: "made a great pot of soup", sports: "saw the home team win", birthday: "got birthday money", floor: "found money in the snow",
  samaritan: "got a reward for returning a wallet", wongame: "won an online game", lostgame: "lost an online game, four times over", movie: "enjoyed a movie",
  news: "read some disturbing news", quiet: "had a quiet day",
  promotion: "got a promotion", raise: "got a raise", vacation: "took a vacation", divorce: "got a divorce", baby: "had a baby", laidoff: "got laid off",
  project: "landed a well-paying project", tip: "got an extra big tip", customers: "picked up new customers",
  parents: "got money from home", award: "won an award", grade: "got a good grade", failexam: "failed an exam", rejection: "got a job rejection", breakup: "went through a breakup",
  benefits: "got a pension increase", grandkids: "had the grandchildren over", letter: "got a letter from an old friend", pet: "lost a pet",
  medcost: "found it harder to sit still", senses: "lost some hearing and sight",
  furnace: "had the furnace break", puppy: "got a new puppy", family: "had family move in", longhours: "got a promotion with longer hours",
  newjob: "got a new job across town", scholarship: "got a scholarship with a catch", grandkid: "had a grandkid move in",
};
const CARE_PHRASE = { flu: (n) => `bought medicine for ${n}`, leg: (n) => `paid for ${n === "you" ? "your" : n + "'s"} physio`, senses: (n) => `bought ${n} new glasses` };
export const supportVerb = (kind, who) => (SUPPORT[kind]?.verb || "helped {to}").replace("{to}", who);
// support: "Jean bought groceries for Frank", in the viewer's words
export function supportText(ev, n) {
  if (ev.self) return `${n.S(ev.from)} fixed ${n.you(ev.from) ? "your" : "their"} own repair${ev.label ? `: ${ev.label}` : ""}`;
  return `${n.S(ev.from)} ${supportVerb(ev.kind, n.o(ev.to))}`;
}
// what the person helped says (support_lines.js), with their name
export const thanksLine = (ev, state) => fillName(ev.line || SUPPORT_FALLBACK, state.seats[ev.to].name);
export const chapterOf = (archetype, id) => (BACKSTORIES[archetype] || []).find((c) => c.id === id);
const ACT_PHRASE = { parttime: "took a part-time job", sidegig: "did a weekend of odd jobs", evening: "took an evening class" };

// Names as the viewer reads them. With one human at the screen, that human is "You".
export function namer(state, viewer) {
  const solo = state.seats.filter((s) => s.human).length === 1;
  const you = (i) => solo && i === viewer;
  return {
    you,
    S: (i) => (you(i) ? "You" : state.seats[i].name),          // subject
    o: (i) => (you(i) ? "you" : state.seats[i].name),          // object
    be: (i, rest) => (you(i) ? rest.replace(/^is /, "are ") : rest),
  };
}

// A message for the box on the stage: { text, sub, tone } or null when the event is not worth one.
export function narrate(ev, state, viewer) {
  const n = namer(state, viewer);
  switch (ev.type) {
    case "card": {
      const c = ev.card; const tail = c.kind === "unfortunate" && c.type !== "mixed" ? "…" : ".";
      const subs = [];
      if (c.grief) subs.push(`Grieving: −${RULES.grief.abilityPerRound} ${resName("ability")} a round, until someone listens.`);
      if (c.condition) subs.push(`${CONDITIONS[c.condition].tag}: −1 Health a round, until someone pays the bill.`);
      if (c.addSink) subs.push(`New cost: ${c.addSink.label}, ${c.addSink.amount} Money a round${c.addSink.left ? ` for ${c.addSink.left} rounds` : " until someone fixes it"}.`);
      if (c.laidOff) subs.push(`No salary for ${RULES.laidOffRounds} rounds.`);
      if (c.salary) subs.push(`Salary +${c.salary} from now on.`);
      if (c.meditationCost) subs.push(`Meditation now costs ${c.meditationCost} Time.`);
      const ty = c.type || (c.kind === "fortunate" ? "positive" : c.kind === "unfortunate" ? "negative" : "neutral");
      return { text: `${n.S(ev.seat)} ${CARD_PHRASE[c.id] || "drew " + c.title}${tail}`, sub: subs.join(" ") || null, tone: ty === "positive" ? "good" : ty === "negative" ? "bad" : ty === "mixed" ? "mixed" : "" };
    }
    case "support": {
      const t = `${supportText(ev, n)}.`;
      if (ev.self) return { text: t, sub: "That cost is gone for good.", tone: "good" };
      return { text: t, sub: thanksLine(ev, state), tone: "good" };
    }
    case "community": {
      const c = COMMUNITY[ev.card];
      return { text: `${n.S(ev.seat)} hosted a ${c.title}${ev.hostPays ? " and paid for everyone" : ""}.`, sub: ev.guests.length ? `${cap(list(ev.guests.map(n.o)))} came along.` : "Nobody could come.", tone: "good" };
    }
    case "listen":
      if (ev.landed) return { text: `${n.S(ev.from)} listened to ${n.o(ev.to)}.`, sub: ev.wasGrieving ? `${n.S(ev.to)} ${n.you(ev.to) ? "feel" : "feels"} lighter. The grief lifts.` : `${n.S(ev.to)} ${n.you(ev.to) ? "feel" : "feels"} heard.`, tone: "good" };
      return { text: `${n.S(ev.from)} sat with ${n.o(ev.to)} for a while.`, sub: "The talk did not quite land. Some comfort all the same.", tone: "" };
    case "meditate": return { text: `${n.S(ev.seat)} sat still for a while.`, tone: "" };
    case "activity": return { text: `${n.S(ev.seat)} ${ACT_PHRASE[ev.card]}.`, sub: ev.salary ? `Salary +${ev.salary} from now on.` : null, tone: "" };
    case "rest": return { text: `${n.S(ev.seat)} took a day to rest.`, tone: "" };
    case "revive": return { text: `${n.S(ev.from)} brought ${n.o(ev.to)} back from the cold.`, sub: `${n.S(ev.from)} shared half ${n.you(ev.from) ? "your" : "their"} Health and ${resName("ability")}.`, tone: "good" };
    case "sink_add": return ev.sink.src === "challenge" ? null : { text: `${n.S(ev.seat)} ${n.you(ev.seat) ? "have" : "has"} a new cost: ${ev.sink.label}${ev.sink.amount ? `, ${ev.sink.amount} Money a round` : ""}.`, tone: "bad" };
    case "sink_remove": return ev.by === "challenge_end" || ev.by === "frozen" ? null : { text: `${ev.label}: no longer a cost for ${n.o(ev.seat)}.`, tone: "good" };
    case "backstory": return { text: `${n.S(ev.seat)}: chapter ${ev.chapter}, ${ev.title}.`, tone: "" };
    case "bond":
      if (ev.level < RULES.bond.close) return null;
      return { text: `${n.S(ev.a)} and ${n.o(ev.b)} are ${ev.level === RULES.bond.close ? "close now" : "the best of neighbors"}.`, sub: ev.level === RULES.bond.close ? "Close neighbors cover each other when a round comes up short." : null, tone: "good" };
    case "cover": return { text: `${n.S(ev.from)} covered 1 ${resName(ev.key)} for ${n.o(ev.to)}.`, sub: "That's what close neighbors do.", tone: "good" };
    case "rehired": return { text: `${n.S(ev.seat)} went back to work.`, sub: `Salary is back: +${ev.salary} a round.`, tone: "good" };
    case "condition_end": return ev.by === "time" ? { text: `${n.S(ev.seat)} ${n.be(ev.seat, CONDITIONS[ev.id].done)}.`, tone: "" } : null;
    case "grief_end": return ev.by === "time" ? { text: `${n.S(ev.seat)} got through the worst of it.`, tone: "" } : null;
    case "freeze": return { text: `${n.S(ev.seat)} froze.`, tone: "bad" };
    case "challenge": return { text: `Challenge: ${CHALLENGES[ev.id].title}.`, tone: "bad" };
    case "challenge_end": return { text: `${CHALLENGES[ev.id].title} is over.`, tone: "good" };
    default: return null;
  }
}

export function albumCaption(m, state) {
  const N = (i) => state.seats[i].name;
  switch (m.type) {
    case "gift": return `${N(m.from)} gave ${N(m.to)} ${amounts(m.amounts || {})}${m.wasShort ? ", right when it was needed" : ""}.`;
    case "support": return m.from === m.to ? `${N(m.from)} fixed their own repair${m.label ? `: ${m.label}` : ""}.` : `${N(m.from)} ${supportVerb(m.kind, N(m.to))}.`;
    case "backstory": { const c = chapterOf(state.seats[m.seat].archetype, m.id); return c ? `${N(m.seat)}: ${c.title}.` : `${N(m.seat)} opened up a little.`; }
    case "listen": return m.landed ? (m.wasGrieving ? `${N(m.from)} sat with ${N(m.to)} until the worst had passed.` : `${N(m.from)} dropped by and listened to ${N(m.to)}.`) : `${N(m.from)} tried to find the words for ${N(m.to)}.`;
    case "medicine": return CARE_PHRASE[m.id] ? `${N(m.from)} ${CARE_PHRASE[m.id](N(m.to))}.` : `${N(m.from)} paid for ${N(m.to)}'s care.`;
    case "community": return `${COMMUNITY[m.card].title} at ${N(m.seat)}'s, with ${list(m.guests.map(N))}.`;
    case "close": return `${N(m.a)} and ${N(m.b)} became close.`;
    case "cover": return `${N(m.from)} quietly covered ${N(m.to)}'s short round.`;
    case "revive": return `${N(m.from)} shared half their Health and Motivation to bring ${N(m.to)} back.`;
    case "freeze": return `${N(m.seat)} froze.`;
    case "grief": return `${N(m.seat)}: ${m.title}.`;
    case "challenge": return `A challenge arrived: ${CHALLENGES[m.id].title}.`;
    case "survived": return `The town got through the challenge: ${CHALLENGES[m.id].title}.`;
    case "win": return "Spring. Everyone is still here.";
    case "loss": return "The winter was too long this time.";
    default: return "";
  }
}

// ---- the action log (state.log): one line per entry, in the viewer's words ----
const DELTA_ORDER = ["health", "time", "money", "ability"];
export function deltaText(d) { return DELTA_ORDER.filter((k) => d[k]).map((k) => `${d[k] > 0 ? "+" : "−"}${Math.abs(d[k])} ${resName(k)}`).join(", "); }
const CAUSE = { needs: "round costs", grief: "grief", condition: "illness", challenge: "the challenge", recover: "recovery", salary: "salary", turn_time: "the round's Time", story: "their story" };
export function logLine(e, state, viewer) {
  const n = namer(state, viewer);
  const nm = (i) => (state.seats[i] ? n.S(i) : "?");
  const o = (i) => (state.seats[i] ? n.o(i) : "?");
  switch (e.what) {
    case "card": { const s = state.seats[e.who]; const c = s && cardById(s.archetype, e.id); return `${nm(e.who)} ${CARD_PHRASE[e.id] || "drew " + (c ? c.title : e.id)}.`; }
    case "support": return e.who === e.whom ? `${nm(e.who)} fixed ${n.you(e.who) ? "your" : "their"} own repair.` : `${nm(e.who)} ${supportVerb(e.kind, o(e.whom))}.`;
    case "listen": return `${nm(e.who)} sat and listened to ${o(e.whom)}.`;
    case "community": return `${nm(e.who)} hosted a ${COMMUNITY[e.id]?.title || "get-together"}${(e.whom || []).length ? ` with ${list(e.whom.map(o))}` : ""}${e.hostPays ? ", and paid for everyone" : ""}.`;
    case "activity": return `${nm(e.who)} ${ACT_PHRASE[e.id] || "did " + e.id}.`;
    case "rest": return `${nm(e.who)} rested.`;
    case "meditate": return `${nm(e.who)} meditated.`;
    case "revive": return `${nm(e.who)} brought ${o(e.whom)} back from the cold.`;
    case "round_start": return `Round ${e.r} starts: salaries and Time.`;
    case "round_end": return `Round ${e.r} ends: everyone pays the round's costs.`;
    default: return `${e.what}`;
  }
}
export const causeText = (list) => (list || []).map((c) => CAUSE[c] || c.replace(/^(card|community|activity|support|supported):?/, "")).filter(Boolean).join(", ");
