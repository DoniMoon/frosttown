import { el, $, sleep } from "./dom.js";
import { audio } from "./audio.js";
const root = () => $("#modal-root");
// open a modal; returns {close(value)} and a promise that resolves on close
export function openModal(content, { wide = false, dismiss = false, cls = "" } = {}) {
  let resolve; const done = new Promise((r) => (resolve = r));
  const box = el("div", { class: `modal ${wide ? "wide" : ""} ${cls}` }, ...content);
  const bg = el("div", { class: "modal-bg" }, box);
  // Escape closes the top dismissable modal, the same as a click outside it
  const onKey = (e) => { if (e.key === "Escape" && root().lastElementChild === bg) { e.preventDefault(); close(null); } };
  if (dismiss) { bg.addEventListener("click", (e) => { if (e.target === bg) close(null); }); document.addEventListener("keydown", onKey); }
  root().append(bg);
  requestAnimationFrame(() => bg.classList.add("show"));
  let closed = false;
  function close(v) { if (closed) return; closed = true; document.removeEventListener("keydown", onKey); bg.classList.remove("show"); setTimeout(() => bg.remove(), 220); resolve(v); }
  return { close, done, box };
}
export function confirmModal({ title, body, ok = "OK", cancel = null, danger = false }) {
  const m = openModal([el("h2", {}, title), ...(Array.isArray(body) ? body : [el("p", {}, body)]), el("div", { class: "foot" },
    cancel ? el("button", { class: "btn", onclick: () => m.close(false) }, cancel) : null,
    el("button", { class: `btn ${danger ? "danger" : "primary"}`, onclick: () => { audio.play("click"); m.close(true); } }, ok))]);
  return m.done;
}
