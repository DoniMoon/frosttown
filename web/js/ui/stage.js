// The middle of the sheet, after the team's concept sketches:
//   you  - your neighbors in a row (mood above, name below, what their money goes to); tap one to help them
//   town - everyone in a row (round end, a game nobody at this screen is playing)
// The townsfolk's turns do not take over the stage: each one adds a compact panel (their card, up to two actions,
// or a thought) under their own column; the panels stay readable until your next turn. A message box says what your own
// action did.
import { $, el, icon, fxChips, charSrc, face, hearts, ROLE, RES_ICON, MOODS } from "./dom.js";
import { moodOf, shortfall, isGrieving, bondOf, sinkDue } from "../engine/state.js";
import { CONDITIONS, ARCHETYPES, resName as cap } from "../engine/rules.js";

export const shortText = (sf) => Object.entries(sf).map(([k, v]) => `${v} ${cap(k)}`).join(", ");

export class Stage {
  constructor(root, floats) {
    this.root = root; this.floats = floats; this.view = "town"; this.viewer = -1; this.actor = -1; this.cheers = {};
    this.onPick = null; this.pickable = null; this.msgEl = null; this.feedEl = null; this.panels = {}; this.onSkip = null;
  }
  build(state) {
    this.state = state; this.cheers = {}; this.msgEl = null; this.feedEl = null; this.panels = {}; this.floats.innerHTML = "";
    for (const a of new Set(Object.values(ARCHETYPES).map((x) => x.animal))) for (const m of MOODS) { const i = new Image(); i.src = charSrc(a, m); }
    this.render();
  }
  mood(seat) { return !seat.frozen && this.cheers[seat.idx] > Date.now() ? "happy" : moodOf(this.state, seat); }
  setView(view, { viewer = this.viewer, actor = this.actor } = {}) { this.view = view === "npc" ? (this.viewer >= 0 ? "you" : "town") : view; this.viewer = viewer; this.actor = actor; this.render(); }
  update(state = this.state) { this.state = state; this.render(); }
  setPickable(list) { this.pickable = list; this.render(); }
  setActor(idx) { this.actor = idx; this.render(); }
  columns() { const st = this.state; return this.view === "you" ? st.seats.filter((s) => s.idx !== this.viewer) : st.seats; }

  tagsFor(seat) {
    const st = this.state; const out = [];
    if (seat.frozen) { out.push(el("span", { class: "tagc good" }, icon("snow"), "Frozen")); return out; }
    const sf = shortfall(st, seat);
    if (Object.keys(sf).length) out.push(el("span", { class: "tagc bad" }, icon("warn"), `Short ${shortText(sf)}`));
    if (isGrieving(seat)) out.push(el("span", { class: "tagc" }, icon("cloud"), "Grieving"));
    if (seat.condition) out.push(el("span", { class: "tagc" }, icon("health"), CONDITIONS[seat.condition.id].tag));
    return out;
  }
  mini(seat) {
    const sf = shortfall(this.state, seat);
    return el("div", { class: "mini" }, ...["health", "time", "money", "ability"].map((k) =>
      el("span", { class: (k === "health" ? seat.res.health <= 5 : sf[k]) ? "low" : "", title: cap(k) }, icon(RES_ICON[k]), seat.res[k])));
  }
  sinks(seat) {
    const items = (seat.sinks || []).filter((k) => (k.amount > 0 || k.cond) && !(k.off > 0)).map((k) => {
      const due = sinkDue(k); const paid = k.covered > 0 && due === 0;
      return el("span", { class: `sk ${paid ? "paid" : ""} ${k.src === "challenge" ? "ch" : ""} ${k.kind === "repair" ? "rep" : ""}`, title: paid ? "Paid by a neighbor this round" : "" }, `${k.label} ${paid ? "✓" : k.cond && !k.amount ? "bill" : due}`);
    });
    return el("div", { class: "sks", title: "What their money goes to this round" }, ...items);
  }
  who(seat, { pick = false } = {}) {
    const mood = this.mood(seat); const st = this.state;
    const canPick = pick && this.pickable && this.pickable.includes(seat.idx);
    const isYou = seat.idx === this.viewer;
    const e = el(canPick ? "button" : "div", { class: `who m-${mood} ${seat.frozen ? "frozen" : ""} ${seat.idx === this.actor ? "acting" : ""}`, "data-seat": seat.idx },
      el("div", { class: "fhead" }, face(mood)),
      el("div", { class: "fig" }, el("img", { src: charSrc(seat.animal, mood), alt: "", draggable: "false" })),
      el("div", { class: `nm ${isYou ? "you" : ""}` }, isYou && st.seats.filter((s) => s.human).length === 1 ? "You" : seat.name),
      el("div", { class: "role" }, ROLE[seat.archetype]),
      this.mini(seat),
      this.sinks(seat),
      el("div", { class: "wt" }, ...this.tagsFor(seat), this.viewer >= 0 && !isYou && bondOf(st, this.viewer, seat.idx) > 0 ? hearts(bondOf(st, this.viewer, seat.idx)) : null));
    if (canPick) e.onclick = () => this.onPick && this.onPick(seat.idx);
    return e;
  }
  render() {
    const st = this.state; if (!st) return;
    const root = this.root;
    // only the row is rebuilt: the message box and the panels stay attached (re-inserting them would replay their animations)
    root.className = `v-${this.view}`;
    for (const c of [...root.children]) if (c !== this.msgEl && c !== this.feedEl) c.remove();
    const list = this.columns();
    root.prepend(el("div", { class: "rowv", style: { "--cols": list.length } }, ...list.map((s) => this.who(s, { pick: this.view === "you" }))));
    if (this.feedEl) this.layoutFeed();
  }
  // ---- message box (your own action's result) ----
  message(text, { sub = null, chips = null, tone = "" } = {}) {
    if (this.msgEl) this.msgEl.remove();
    this.msgEl = el("div", { class: `msg ${tone}`, role: "status" }, el("div", { class: "t" }, text), sub ? el("div", { class: "s" }, sub) : null, chips && chips.length ? el("div", { class: "chips" }, ...chips) : null);
    this.msgEl.onclick = () => { this.clearMessage(); this.onSkip && this.onSkip(); };
    this.root.append(this.msgEl);
  }
  clearMessage() { if (this.msgEl) { this.msgEl.remove(); this.msgEl = null; } }
  // ---- the neighbors' panels ----
  feed() {
    if (!this.feedEl) {
      this.feedEl = el("div", { class: "feed", title: "Tap to skip ahead" });
      this.feedEl.onclick = () => { if (this.feedDismiss) this.clearFeed(); else this.onSkip && this.onSkip(true); };
      this.root.append(this.feedEl);
    }
    return this.feedEl;
  }
  layoutFeed() {
    const cols = this.columns().map((s) => s.idx);
    this.feedEl.style.setProperty("--cols", cols.length);
    for (const [idx, p] of Object.entries(this.panels)) { const c = cols.indexOf(+idx); p.el.style.gridColumn = c >= 0 ? String(c + 1) : "auto"; }
  }
  panel(idx) {
    if (this.panels[idx]) return this.panels[idx];
    const s = this.state.seats[idx];
    const lines = el("div", { class: "pl" });
    const pe = el("div", { class: "pnl", "data-seat": idx }, el("div", { class: "ph" }, el("img", { src: charSrc(s.animal, this.mood(s)), alt: "" }), el("b", {}, s.name)), lines);
    const p = { el: pe, lines, add: (node) => { lines.append(node); if (this.feedEl) this.feedEl.scrollTop = this.feedEl.scrollHeight; return node; }, face: (mood) => { pe.querySelector(".ph img").src = charSrc(s.animal, mood); } };
    this.panels[idx] = p;
    this.feed().append(pe); this.layoutFeed();
    return p;
  }
  feedNote(node) { const f = this.feed(); const n = el("div", { class: "pnl wide" }, node); f.append(n); return n; }
  clearFeed() { if (this.feedEl) this.feedEl.remove(); this.feedEl = null; this.panels = {}; this.feedDismiss = false; }
  // ---- small animations ----
  anchor(idx) {
    if (idx === this.viewer && this.view !== "town") return $("#me");
    return this.root.querySelector(`.who[data-seat="${idx}"]`) || this.root;
  }
  float(idx, delta) {
    if (idx === this.viewer && this.view !== "town") {
      for (const k of Object.keys(delta)) {
        const box = $(`#stats .stat[data-k="${k}"]`); if (!box || !delta[k]) continue;
        const r = box.getBoundingClientRect();
        this.pop(r.left + r.width / 2, r.top + r.height * .26, fxChips({ [k]: delta[k] }), "own");   // stays on the box's label (no float-up), off the round line and the number
        box.classList.remove("bump"); void box.offsetWidth; box.classList.add("bump");
      }
      return;
    }
    const a = this.anchor(idx); const r = a.getBoundingClientRect();
    this.pop(r.left + r.width * .5, r.top + r.height * .32, fxChips(delta));
  }
  pop(x, y, chips, cls = "") {
    if (!chips.length) return;
    const f = el("div", { class: `fl ${cls}`, style: { left: x + "px", top: y + "px" } }, ...chips);
    this.floats.append(f); setTimeout(() => f.remove(), 1600);
  }
  // a speech bubble beside the head (not over the face)
  say(idx, text, ms = 1800) {
    const a = this.anchor(idx); const r = a.getBoundingClientRect();
    const x = Math.max(8, Math.min(innerWidth - 240, r.left + r.width * .6));
    const y = Math.max(70, r.top + r.height * .18);
    const b = el("div", { class: "bubble", style: { left: x + "px", top: y + "px" } }, text);
    this.floats.append(b); setTimeout(() => b.remove(), ms);
    return b;
  }
  cheer(idx, ms = 2600) { this.cheers[idx] = Date.now() + ms; this.render(); setTimeout(() => { if (this.state) this.render(); }, ms + 30); }
  hop(idx) { const e = this.root.querySelector(`.who[data-seat="${idx}"]`); if (e) { e.classList.remove("hop"); void e.offsetWidth; e.classList.add("hop"); } }
  pulse(idx, on = true) { const e = this.root.querySelector(`.who[data-seat="${idx}"]`); if (e) e.classList.toggle("pulse", on); }
}
