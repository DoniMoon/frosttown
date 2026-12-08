// The action log panel: who did what to whom, and every resource change with its cause, round by
// round, from the engine's state.log. "Only me" keeps the lines that touched your seat.
import { el, icon, fxChips } from "./dom.js";
import { openModal } from "./modal.js";
import { logLine, causeText } from "./text.js";

// the log, round by round, into `list` (the dialog and the wide-screen side column share it)
export function renderLog(list, state, viewer, mine = false) {
  const solo = state.seats.filter((s) => s.human).length === 1;
  const nameOf = (i) => (solo && +i === viewer ? "You" : state.seats[i]?.name || "?");
  list.innerHTML = "";
  let round = null;
  for (const e of state.log || []) {
    const touches = e.who === viewer || e.whom === viewer || (Array.isArray(e.whom) && e.whom.includes(viewer)) || (e.d && e.d[viewer]);
    if (mine && !touches) continue;
    if (e.r !== round) { round = e.r; list.append(el("div", { class: "rd" }, `Round ${round}`)); }
    const d = e.d || {};
    const changes = Object.entries(d).filter(([i]) => !mine || +i === viewer).map(([i, delta]) => el("span", { class: "lchg" }, el("b", {}, `${nameOf(i)} `), ...fxChips(delta),
      e.cause && e.cause[i] ? el("small", { class: "muted" }, ` ${causeText(e.cause[i])}`) : null));
    const tone = e.what === "support" && e.who !== e.whom ? "good" : e.what === "round_end" ? "end" : "";
    list.append(el("div", { class: `le ${tone} w-${e.what}` }, el("div", { class: "lt" }, logLine(e, state, viewer)), changes.length ? el("div", { class: "lc" }, ...changes) : null));
  }
  if (!list.children.length) list.append(el("p", { class: "muted" }, "Nothing yet."));
  requestAnimationFrame(() => (list.scrollTop = list.scrollHeight));
}

export function logDialog(state, viewer) {
  let mine = false;
  const list = el("div", { class: "loglist" });
  const render = () => renderLog(list, state, viewer, mine);
  const tog = el("label", { class: "chk small" }, el("input", { type: "checkbox", onchange: (e) => { mine = e.target.checked; render(); } }), "Only what touched me");
  render();
  const m = openModal([el("div", { class: "loghead" }, el("h2", {}, icon("log"), " The winter so far"), tog), list,
    el("div", { class: "foot" }, el("button", { class: "btn primary", onclick: () => m.close() }, "Close"))], { wide: true, dismiss: true, cls: "logm" });
  return m.done;
}

// wide desktop (html.is-wide): the same log as a live column beside the game; rebuilt only when the log or the viewer changes
const side = { key: "", mine: false, list: null };
export function sideLog(state, viewer) {
  const root = document.querySelector("#sidelog");
  if (!root || !state || !document.documentElement.classList.contains("is-wide")) return;
  if (!side.list || !root.contains(side.list)) {
    root.innerHTML = "";
    side.list = el("div", { class: "loglist" });
    const tog = el("label", { class: "chk small" }, el("input", { type: "checkbox", onchange: (e) => { side.mine = e.target.checked; side.key = ""; sideLog(side.state, side.viewer); } }), "Only me");
    root.append(el("div", { class: "loghead" }, el("h3", {}, icon("log"), " The winter so far"), tog), side.list);
    side.key = "";
  }
  side.state = state; side.viewer = viewer;
  const key = `${state.seed}|${state.round}|${(state.log || []).length}|${viewer}|${side.mine}`;
  if (key === side.key) return;
  side.key = key;
  renderLog(side.list, state, viewer, side.mine);
}
addEventListener("ft-layout", () => { side.key = ""; if (side.state) sideLog(side.state, side.viewer); });
