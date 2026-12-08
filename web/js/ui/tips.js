// Contextual tips: the first time a mechanic shows up, a small card explains it and waits for "Got it".
// Seen tips are kept in localStorage (`frosttown:tips`); "No more tips" turns them off. The tutorial can replay them.
import { $, el } from "./dom.js";
import { store } from "./store.js";
import { audio } from "./audio.js";
import { RULES, RES_NAME } from "../engine/rules.js";

const MOT = RES_NAME.ability;
export const TIPS = {
  neighbors: { title: "The neighbors' turns", text: "Each neighbor's turn is a small panel with their card and what they did. It moves on by itself (Fast is quicker); tap a panel to skip. Popups that matter always wait for you." },
  mixed: { title: "Mixed news", text: "A card with a two-tone frame is mixed news: something good and something hard at once, like a new puppy (more joy, and food to buy)." },
  sink: { title: "A new cost", text: "Something new costs Money every round now. It shows on that person's list of costs. You can help with groceries, bills, rides and repairs. Fix it removes a repair for good." },
  challenge: { title: "A Challenge", text: `It hits everyone and makes the next ${RULES.challengeLength} rounds cost more. This is when neighbors run short: help with what their money goes to.` },
  freeze: { title: "Someone froze", text: `At 0 Health a person freezes. Everyone else gets one turn to bring them back (Bring back: half your Health and ${MOT}, ${RULES.revive.time} Time). If nobody does, the winter ends.` },
  drained: { title: "Drained", text: `Your ${MOT} is below what a round costs. While you are drained, the ${MOT} you give others through talks, meals and gifts is halved. Rest, a get-together or a neighbor's talk refills it.` },
  together: { title: "Get-togethers", text: "Host a get-together and every neighbor who can afford it comes; each guest grows closer to you. Tick the box to pay for the ones who can't afford their share." },
};
const KEY = "tips";
const seen = () => store.get(KEY, {}) || {};
export const tipsOff = () => !!seen()._off;
export const tipSeen = (k) => !!seen()[k] || tipsOff();
export function resetTips() { store.set(KEY, {}); }
export function markTip(k) { const s = seen(); s[k] = 1; store.set(KEY, s); }   // seen without showing it (the tutorial's last step says the same as the neighbors tip)
// show a tip once; resolves when it is closed (or at once if seen / tips are off)
export function tip(k, { force = false } = {}) {
  const T = TIPS[k]; if (!T) return Promise.resolve();
  if (!force && tipSeen(k)) return Promise.resolve();
  const s = seen(); s[k] = 1; store.set(KEY, s);
  const root = $("#tip"); if (!root) return Promise.resolve();
  audio.play("ask", .25);
  return new Promise((resolve) => {
    const done = (off) => { if (off) { const x = seen(); x._off = 1; store.set(KEY, x); } root.hidden = true; root.innerHTML = ""; resolve(); };
    root.innerHTML = "";
    root.append(el("div", { class: "tipc", "data-tip": k }, el("span", { class: "kind" }, "Tip"), el("h3", {}, T.title), el("p", {}, T.text),
      el("div", { class: "foot" }, el("button", { class: "link", onclick: () => done(true) }, "No more tips"), el("button", { class: "btn primary small", id: "tip-ok", onclick: () => { audio.play("click"); done(false); } }, "Got it"))));
    root.hidden = false;
  });
}
