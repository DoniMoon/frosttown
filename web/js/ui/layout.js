// Responsive layout. Two layouts chosen by capability, not by width alone (the inline script in index.html sets the first
// class before paint; this keeps it current on resize and rotation):
//   is-mobile   a touch screen up to 820 px wide, any window up to 640 px wide, or one up to 500 px tall (a phone on its side)
//   is-desktop  everything else (a tablet on its side with a keyboard-sized screen gets the desktop layout plus is-touch sizes)
// Extra classes: is-portrait / is-landscape, is-touch (coarse pointer: 44 px targets), is-short (a phone on its side: two
// columns), is-wide (desktop with at least 300 px beside the 125vh sheet: the log becomes a side column).
// Listeners: addEventListener("ft-layout", ...) on window after a change. Also a tap-to-read popover for the small things that
// carry their explanation in a title (resources, costs, calendar dots) so nothing is hover-only on a phone.
export function classify(W = innerWidth, H = innerHeight) {
  const coarse = matchMedia("(pointer: coarse)").matches;
  const mobile = W <= 640 || H <= 500 || (coarse && W <= 820);
  const landscape = W > H;
  return { mobile, landscape, coarse, short: mobile && W > 1.4 * H,   // a phone on its side only (a foldable opened near-square stays single-column)
    wide: !mobile && W - Math.min(W, 1.25 * H) >= 300 };
}
export const layout = {
  mode: classify(),
  get mobile() { return this.mode.mobile; },
  apply() {
    const m = classify(); const prev = this.mode; this.mode = m;
    const k = [m.mobile ? "is-mobile" : "is-desktop", m.landscape ? "is-landscape" : "is-portrait"];
    if (m.coarse) k.push("is-touch"); if (m.short) k.push("is-short"); if (m.wide) k.push("is-wide");
    const cls = k.join(" ");
    if (document.documentElement.className !== cls) document.documentElement.className = cls;
    dispatchEvent(new CustomEvent("ft-layout", { detail: { mode: m, changed: JSON.stringify(prev) !== JSON.stringify(m) } }));
  },
};
let raf = 0;
const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => layout.apply()); };
addEventListener("resize", later);
addEventListener("orientationchange", () => setTimeout(later, 120));
if (window.visualViewport) visualViewport.addEventListener("resize", later);
layout.apply();

// ---- tap to read: elements whose explanation lives in a title attribute ----
const TAPPABLE = "#me .stat, #me .sink, #me .tagc, #me-who, #track i, #track .end, #hud-sub, .who .mini span, .who .sk, .who .tagc, .who .hearts, .fxc, .pnl .fxc";
let pop = null, popT = 0;
function hidePop() { if (pop) { pop.remove(); pop = null; } clearTimeout(popT); }
document.addEventListener("click", (e) => {
  if (!layout.mode.coarse) return;
  const t = e.target.closest && e.target.closest(TAPPABLE);
  if (!t || !t.getAttribute("title")) { hidePop(); return; }
  if (t.closest("button") && t.closest("button") !== t && !t.closest("#me")) return;   // inside a neighbor button: the button acts
  e.stopPropagation(); e.preventDefault();
  hidePop();
  pop = document.createElement("div"); pop.className = "tappop"; pop.setAttribute("role", "tooltip"); pop.textContent = t.getAttribute("title");
  document.body.append(pop);
  const r = t.getBoundingClientRect(); const pw = pop.offsetWidth, ph = pop.offsetHeight;
  const left = Math.max(8, Math.min(innerWidth - pw - 8, r.left + r.width / 2 - pw / 2));
  let top = r.bottom + 8; if (top + ph > innerHeight - 8) top = Math.max(8, r.top - ph - 8);
  pop.style.left = left + "px"; pop.style.top = top + "px";
  popT = setTimeout(hidePop, 3200);
}, true);
addEventListener("scroll", hidePop, true);
