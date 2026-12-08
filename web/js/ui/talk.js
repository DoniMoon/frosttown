// Listen, pick by pick. The talk is a dialog that lives across several engine moves:
//   {type:"talk", to} opens it (event talk_start), then three {type:"pick", option}; after each pick the neighbor answers
//   (event talk_pick: reply, body language, mood) and the third pick closes it (event listen: closing line, Motivation).
// No verdicts: the screen never says right or wrong, only what they say and do. The dialog can be rebuilt from seat.talk
// alone (a resumed save, an online resync), and closes on talk_cancel, a freeze or the end of the game.
// Someone else listening to you (a townsperson, or another person online) is shown as a transcript when their talk ends.
import { el, charSrc, fxChips } from "./dom.js";
import { openModal } from "./modal.js";
import { audio } from "./audio.js";
import { LISTEN_SETS, STEP_TITLES, fillName } from "../engine/listen.js";
import { moodOf } from "../engine/state.js";
import { RES_NAME } from "../engine/rules.js";

const hash = (...xs) => xs.reduce((h, x) => ((h * 31 + (x | 0)) >>> 0), 7);
// a stable shuffle per talk step, so a re-render never reorders the lines under your finger
function order(n, seed) { const a = [...Array(n).keys()]; let s = seed || 1; for (let i = n - 1; i > 0; i--) { s = (s * 1103515245 + 12345) >>> 0; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

class TalkView {
  constructor() { this.m = null; this._resolve = null; this.watch = {}; }
  get open() { return !!this.m; }
  // build the dialog for from → to on talk set `set`, at `step`, with `picks` already made (rebuilds after a resume)
  build(state, from, to, set, picks = []) {
    this.close(false);
    const t = state.seats[to]; const S = LISTEN_SETS[set];
    this.from = from; this.to = to; this.set = set; this.state = state;
    const say = (s) => fillName(s, t.name);
    this.img = el("img", { src: charSrc(t.animal, moodOf(state, t)), alt: "" });
    this.said = el("div", { class: "said" });
    this.mine = el("p", { class: "yousaid" });
    // no body-language line under the replies (not in the team transcript); the portrait carries the mood
    this.beat = el("p", { class: "beat", "aria-live": "polite", hidden: true });
    this.bar = el("div", { class: "steps" }, ...S.steps.map((s) => el("span", {}, STEP_TITLES[s.key] || s.key)));
    this.opts = el("div", { class: "opts" });
    this.foot = el("div", { class: "foot" });
    this.say = say;
    this.m = openModal([el("h2", {}, `Sitting with ${t.name}`), this.bar, el("div", { class: "talk" }, this.img, this.said), this.mine, this.beat, this.opts, this.foot], { wide: true, cls: "talkm" });
    this.m.box.dataset.to = to;
    this.step = picks.length;
    this.marks();
    if (picks.length) { const last = picks[picks.length - 1]; const o = S.steps[picks.length - 1].options[last.option]; this.mine.textContent = o ? `You: “${say(o.text)}”` : ""; }
    this.speak(this.promptAt(this.step));
  }
  promptAt(i) { const S = LISTEN_SETS[this.set]; const st = S.steps[i]; if (!st) return ""; return i === 0 && S.opener ? `${S.opener} ${st.prompt}` : st.prompt; }
  speak(text, who = null) { this.said.innerHTML = ""; this.said.append(el("small", {}, who || this.state.seats[this.to].name), `“${this.say(text)}”`); }
  marks() { [...this.bar.children].forEach((c, k) => { c.className = k < this.step ? "done" : k === this.step ? "on" : ""; }); }
  face(mood) { const t = this.state.seats[this.to]; this.img.src = charSrc(t.animal, mood || moodOf(this.state, t)); }
  // the listener chooses a line (resolves {type:"pick", option} or null when the ask is cancelled)
  ask(state, idx) {
    const tk = state.seats[idx].talk;
    if (!tk) return Promise.resolve(null);
    if (!this.m || this.from !== idx || this.to !== tk.to || this.set !== tk.set) this.build(state, idx, tk.to, tk.set, tk.picks || []);
    this.state = state; this.step = tk.step; this.marks();
    const S = LISTEN_SETS[tk.set]; const st = S.steps[tk.step];
    if (!this.awaitingNext) { this.speak(this.promptAt(tk.step)); this.beat.textContent = ""; }
    this.awaitingNext = false;
    this.opts.innerHTML = ""; this.foot.innerHTML = "";
    this.foot.append(el("span", { class: "muted", style: { marginRight: "auto" } }, "What do you say?"));
    return new Promise((resolve) => {
      this._resolve = resolve;
      for (const k of order(st.options.length, hash(state.seed, state.round, idx, tk.to, tk.step))) {
        const o = st.options[k];
        const b = el("button", { class: "opt", "data-opt": k }, `“${this.say(o.text)}”`);
        b.onclick = () => {
          if (this._resolve !== resolve) return;
          audio.play("click"); this._resolve = null;
          for (const x of this.opts.children) { x.disabled = true; x.classList.add(x === b ? "picked" : "dim"); }
          this.mine.textContent = `You: “${this.say(o.text)}”`;
          resolve({ type: "pick", option: k });
        };
        this.opts.append(b);
      }
    });
  }
  abort() { const r = this._resolve; this._resolve = null; if (r) r(null); }
  // the answer to a pick of yours: their reply, body language and face; waits for "Go on" unless it was the last line
  async reply(state, ev) {
    if (!this.m || ev.from !== this.from) { const tk = state.seats[ev.from].talk; if (!tk && !ev.next) return; this.build(state, ev.from, ev.to, ev.set, []); }
    this.state = state;
    const o = LISTEN_SETS[ev.set].steps[ev.step].options[ev.option];
    if (o) this.mine.textContent = `You: “${this.say(o.text)}”`;
    this.opts.innerHTML = "";
    // always the team's reply for the line you chose, with that line's face
    this.speak(o ? o.reply : ev.reply); this.face(ev.mood);
    this.step = ev.step + 1; this.marks();
    if (!ev.next) return;
    this.foot.innerHTML = "";
    await new Promise((r) => this.foot.append(el("button", { class: "btn primary", id: "talk-next", onclick: () => { audio.play("click"); r(); } }, "Go on")));
    this.foot.innerHTML = ""; this.awaitingNext = true;
    this.speak(ev.next); this.beat.textContent = ""; this.mine.textContent = "";
  }
  // the talk is over: their closing line and what it gave them; waits for "Say goodnight"
  async finish(state, ev) {
    if (!this.m) return;
    this.state = state; this.step = 3; this.marks();
    this.opts.innerHTML = ""; this.mine.textContent = "";
    if (ev.close) this.speak(ev.close.line);
    this.face(ev.landed ? "happy" : null);
    this.foot.innerHTML = "";
    if (ev.gain) this.foot.append(el("span", { class: "muted", style: { marginRight: "auto" } }, `${state.seats[ev.to].name}: `, ...fxChips({ ability: ev.gain })));
    await new Promise((r) => this.foot.append(el("button", { class: "btn primary", id: "talk-done", onclick: () => { audio.play("click"); r(); } }, "Say goodnight")));
    this.close();
  }
  close(abort = true) { if (abort) this.abort(); if (this.m) { this.m.close(null); this.m = null; } this.awaitingNext = false; }

  // ---- someone else's talk with a person at this screen: collected, then shown as a transcript when it ends ----
  watchStart(ev) { this.watch[ev.from] = { to: ev.to, set: ev.set, picks: [] }; }
  watchPick(ev) { const w = this.watch[ev.from]; if (w) w.picks.push(ev); }
  // body-language beats describe the speaker from outside ("Larry looks at you"), so the person spoken for does not see them
  async watchEnd(state, ev, { viewerIsTarget = true } = {}) {
    const w = this.watch[ev.from]; delete this.watch[ev.from];
    const from = state.seats[ev.from], to = state.seats[ev.to];
    const S = LISTEN_SETS[ev.set] || (w && LISTEN_SETS[w.set]); if (!S) return;
    const toName = viewerIsTarget ? "You" : to.name;
    const lines = [];
    const picks = w ? w.picks : [];
    picks.forEach((p, i) => {
      const st = S.steps[p.step]; if (!st) return;
      const prompt = i === 0 && S.opener ? `${S.opener} ${st.prompt}` : st.prompt;
      const o = st.options[p.option];
      lines.push(el("li", { class: "them" }, el("b", {}, `${toName}: `), `“${fillName(prompt, to.name)}”`));
      if (o) lines.push(el("li", {}, el("b", {}, `${from.name}: `), `“${fillName(o.text, to.name)}”`));
      lines.push(el("li", { class: "them" }, el("b", {}, `${toName}: `), `“${fillName(o ? o.reply : p.reply, to.name)}”`));
    });
    if (ev.close) lines.push(el("li", { class: "them" }, el("b", {}, `${toName}: `), `“${fillName(ev.close.line, to.name)}”`));
    audio.play("ask", .3);
    const m = openModal([el("span", { class: "kind" }, viewerIsTarget ? "A neighbor listened to you" : "A talk"), el("h2", {}, `${from.name} sits with ${viewerIsTarget ? "you" : to.name}`),
      el("div", { class: "talk" }, el("img", { src: charSrc(from.animal, "neutral"), alt: "" })),
      viewerIsTarget ? el("p", { class: "sub" }, "These are your answers, in your own voice.") : null,
      el("ul", { class: "transcript" }, ...lines),
      el("div", { class: "foot" }, ev.gain ? el("span", { class: "muted", style: { marginRight: "auto" } }, `${viewerIsTarget ? "You" : to.name}: `, ...fxChips({ ability: ev.gain })) : null,
        el("button", { class: "btn primary", onclick: () => { audio.play("click"); m.close(); } }, "OK"))], { wide: true, cls: "talkw" });
    return m.done;
  }
}
export const talk = new TalkView();
export const MOT = RES_NAME.ability;
