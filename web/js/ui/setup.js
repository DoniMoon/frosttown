import { el, icon, $, $$, charSrc, RES_ICON } from "./dom.js";
import { ARCHETYPES, ARCHETYPE_ORDER, LENGTHS, LENGTH_ORDER } from "../engine/rules.js";
import { audio } from "./audio.js";

// How long a winter. Short is the default for a first game.
export const LENGTH_HINT = {
  short: (L) => `${L.rounds} rounds, ${L.challengeRounds.length} Challenge. About 10 minutes. Good for a first winter.`,
  standard: (L) => `${L.rounds} rounds, ${L.challengeRounds.length} Challenges. About 15 to 20 minutes.`,
  long: (L) => `${L.rounds} rounds, ${L.challengeRounds.length} Challenges, and each neighbor's backstory unfolds. About half an hour.`,
};
export function setupScreen({ onStart, onBack, defaultTutorial, defaultLength = "short", onLength = null }) {
  const picks = $("#picks"); let humans = 1; let length = LENGTHS[defaultLength] ? defaultLength : "short";
  const syncLength = () => { for (const x of $("#seg-length").children) x.classList.toggle("on", x.dataset.l === length); $("#length-hint").textContent = LENGTH_HINT[length](LENGTHS[length]); onLength && onLength(length, humans); };
  $("#seg-length").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; length = b.dataset.l; audio.play("click"); syncLength(); };
  syncLength();
  const chosen = [null, null, null, null]; const names = ["", "", "", ""];
  $("#setup-tut").checked = !!defaultTutorial;
  for (const x of $("#seg-humans").children) x.classList.toggle("on", x.dataset.n === "1");
  function archCard(a) {
    const A = ARCHETYPES[a];
    return el("button", { class: "arch", "data-a": a }, el("img", { src: charSrc(A.animal), alt: "" }), el("b", {}, A.name), el("small", {}, A.tagline),
      el("span", { class: "base" }, ...["health", "time", "money", "ability"].map((k) => el("span", { title: { health: "Health", time: "Time", money: "Money", ability: "Motivation" }[k] }, icon(RES_ICON[k]), A.base[k])), A.salary ? el("span", {}, `salary +${A.salary}`) : el("span", {}, "no salary")));
  }
  function render() {
    picks.innerHTML = "";
    for (let i = 0; i < humans; i++) {
      const grid = el("div", { class: "arch-grid" }, ...ARCHETYPE_ORDER.map((a) => archCard(a)));
      const name = el("input", { type: "text", placeholder: "Your name (optional)", maxlength: 12, value: names[i], oninput: (e) => (names[i] = e.target.value) });
      picks.append(el("div", { class: "pick" }, el("div", { class: "pick-head" }, el("b", {}, humans === 1 ? "You play as" : `Player ${i + 1} plays as`), name), grid));
      grid.addEventListener("click", (e) => { const b = e.target.closest(".arch"); if (!b) return; chosen[i] = b.dataset.a; audio.play("click"); refresh(); });
    }
    refresh();
  }
  function refresh() {
    [...picks.querySelectorAll(":scope > .pick")].forEach((p, i) => { for (const b of p.querySelectorAll(".arch")) b.classList.toggle("on", b.dataset.a === chosen[i]); });
    $("#humans-hint").textContent = humans === 1 ? "The other three neighbors play themselves." : humans === 4 ? "Pass the screen around. Everyone plays their own neighbor." : `The town fills the other ${4 - humans} seat${humans === 3 ? "" : "s"}.`;
    $("#setup-start").disabled = chosen.slice(0, humans).some((c) => !c);
  }
  $("#seg-humans").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; humans = +b.dataset.n; for (const x of $("#seg-humans").children) x.classList.toggle("on", x === b); audio.play("click"); render(); onLength && onLength(length, humans); };
  $("#setup-back").onclick = () => { audio.play("click"); onBack(); };
  $("#setup-start").onclick = () => {
    audio.play("confirm");
    const seats = []; const used = {};
    for (let i = 0; i < humans; i++) { const a = chosen[i]; used[a] = (used[a] || 0) + 1; seats.push({ archetype: a, human: true, name: names[i].trim() || undefined }); }
    for (const a of ARCHETYPE_ORDER) { if (seats.length >= 4) break; if (!used[a]) { used[a] = 1; seats.push({ archetype: a, human: false }); } }
    let k = 0; while (seats.length < 4) seats.push({ archetype: ARCHETYPE_ORDER[k++ % 4], human: false });
    onStart({ seats, tutorial: $("#setup-tut").checked, length });
  };
  if (!chosen[0]) chosen[0] = "white";
  render();
}
