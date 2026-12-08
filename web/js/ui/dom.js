export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "html") e.innerHTML = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
export const icon = (name, cls = "") => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); if (cls) s.setAttribute("class", cls); s.innerHTML = `<use href="#i-${name}"/>`; return s; };
export const RES_ICON = { time: "time", money: "money", ability: "ability", health: "health" };
export { RES_NAME as RES_LABEL } from "../engine/rules.js";   // "ability" is shown as "Motivation"
import { RES_NAME } from "../engine/rules.js";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function fxChips(delta, { signed = true, cls = "" } = {}) {
  const out = [];
  for (const k of ["health", "time", "money", "ability"]) {
    const v = delta[k]; if (!v) continue;
    out.push(el("span", { class: `fxc ${v > 0 ? "good" : "bad"} ${cls}`, title: RES_NAME[k], "aria-label": `${v > 0 ? "+" : ""}${v} ${RES_NAME[k]}` }, icon(RES_ICON[k]), `${signed && v > 0 ? "+" : ""}${v}`));
  }
  return out;
}
// Character sketches: one image per animal and mood (neutral, happy, worried, sad, frozen).
export const MOODS = ["neutral", "happy", "worried", "sad", "frozen"];
export const charSrc = (animal, mood = "neutral") => `assets/chars/${animal}_${mood}.webp`;
export const face = (mood, cls = "face") => icon(`face-${mood}`, cls);
export const hearts = (n, max = 3) => el("span", { class: "hearts", title: `Closeness ${n} of ${max} (at 2, you cover each other when a round comes up short)` }, ...Array.from({ length: max }, (_, i) => icon("heart", i < n ? "on" : "")));
export const ROLE = { white: "White-collar worker", blue: "Blue-collar worker", student: "Student", elder: "Retiree" };
// event cards: type positive | negative | mixed | neutral (older saves only have kind)
export const cardType = (c) => c.type || ({ fortunate: "positive", unfortunate: "negative" })[c.kind] || "neutral";
export const CARD_LABEL = { positive: "Good news", negative: "Bad news", mixed: "Mixed news", neutral: "A quiet day" };
export const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
