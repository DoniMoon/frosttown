import { store } from "./store.js";
const SFX = {
  card: ["card-place-1", "card-slide-1"], chip: ["chip-lay-1", "chips-stack-1"], click: ["click-1"], confirm: ["confirm-1"],
  error: ["error-1"], drop: ["drop-1"], ask: ["question-1"], dice: ["dice-throw-1"], hover: ["rollover-1"],
};
const cache = new Map();
let muted = store.get("sound", { muted: false }).muted;
let bgm = null, started = false;
const last = {};
// a small pool of players per sound: each file is fetched once, not on every play
function load(name) {
  if (!cache.has(name)) cache.set(name, []);
  const pool = cache.get(name);
  let a = pool.find((x) => x.paused || x.ended);
  if (!a && pool.length < 3) { a = new Audio(`assets/sfx/${name}.ogg`); a.preload = "auto"; pool.push(a); }
  return a || null;
}
export const audio = {
  get muted() { return muted; },
  toggle() { muted = !muted; store.set("sound", { muted }); if (bgm) { if (muted) bgm.pause(); else bgm.play().catch(() => {}); } return muted; },
  play(kind, vol = 0.5) {
    if (muted) return;
    const now = performance.now(); if (now - (last[kind] || 0) < 120) return; last[kind] = now;   // no machine-gun repeats
    const names = SFX[kind]; if (!names) return;
    const a = load(names[Math.floor(Math.random() * names.length)]); if (!a) return;
    try { a.currentTime = 0; } catch {}
    a.volume = vol; a.play().catch(() => {});
  },
  music() {
    if (started) return; started = true;
    bgm = new Audio("assets/audio/town.mp3"); bgm.loop = true; bgm.volume = 0.35;
    if (!muted) bgm.play().catch(() => { started = false; });
  },
  unlock() { // call on the first user gesture
    this.music();
  },
};
