"""Play online FrostTown rooms through the real page in several browser contexts (Playwright).

    python tools/play_online.py --url http://127.0.0.1:8585/ [--scenario all|4h|2h2ai|version] [--length short] [--shots raw/shots/online]
    python tools/play_online.py --url http://127.0.0.1:8585/ --scenario version --old-url http://127.0.0.1:8586/

Needs a server on its own port and data dir, e.g.
    node server/server.mjs --port 8585 --web web --data raw/v5srv --version v5-test
(the client only plays with a server of its own major version: --version must start with "v5"). For the version check, a second
server with --version v4-x: the page it serves must hide online play.

Scenarios
  4h     four people (2560x1317, 2048x1054 @1.25, 390x844 touch, 1280x800), Short. Host picks the length in the lobby; each picks
         a different neighbor. Round 1: the host talks to player 2 pick by pick (game.online.step), player 2 must see the
         read-only conversation (#on-talk). Player 2 reloads mid-game and comes back to
         the same seat; player 3 hands their seat to the town and takes it back. Plays to the end: score box, the album's
         debrief, achievements, the 4-player Short board. No personality UI or text on any page (checked at the end).
  2h2ai  two people + two townsfolk (lobby shows "Town (AI)" twice), Short, to the end; then the High Scores "All" view.
  version  the page served by a v4 server hides the online buttons (and does not point at another server).
Moves: End turn through the action bar when it has the button, otherwise game.online.step; support and talks through
game.online.step (the report counts which path each move took).
"""
import argparse, json, time, pathlib, random, sys
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--url", default="http://127.0.0.1:8585/")
ap.add_argument("--old-url", default=None, help="page served by a server of another major version (version scenario)")
ap.add_argument("--scenario", default="all")
ap.add_argument("--length", default="short")
ap.add_argument("--shots", default="raw/shots/online5")
ap.add_argument("--max", type=int, default=900, help="seconds per game")
ap.add_argument("--seed", type=int, default=1)
a = ap.parse_args()
rnd = random.Random(a.seed)
shots = pathlib.Path(a.shots); shots.mkdir(parents=True, exist_ok=True)

STATE = """(() => { const g = window.__ft && window.__ft.game; const o = window.__ft && window.__ft.online; if (!o) return null;
  if (g && g.player) { g.player.speed = 3; if (g.bar) g.bar.speed = 3; }
  const s = o.session; if (!s || !s.inGame || !s.view || !s.st) return { inGame: false };
  const st = s.st, v = s.view, me = st.seats[v.you];
  return { inGame: true, round: st.round, phase: st.phase, tp: st.turnPhase, you: v.you, status: v.status, auto: v.slots[v.you].auto,
    asking: s.asking, left: me.actionsLeft, ended: me.ended, frozen: me.frozen, rev: s.rev, waiting: v.slots[v.you].waiting,
    talk: me.talk, names: v.slots.map(x => x.name), length: v.length, q: s.queue.length, applying: s.applying, exp: s.expectRev,
    modal: !!document.querySelector('.modal-bg.show'), dlg: document.querySelector('.modal-bg') ? document.querySelector('.modal-bg').className : null } })()"""

# one move through game.online.step; returns the events (or {error})
STEP = """async (action) => { try { const ev = await window.__ft.online.session.step(action); return { ok: true, events: ev }; }
  catch (e) { return { ok: false, error: String(e.message || e), code: e.code || null }; } }"""
# a support the engine allows (computed on the page's own state)
SUPPORT = """async () => { const m = await import('./js/engine/state.js'); const s = window.__ft.online.session; const me = s.view.you;
  const L = m.legalActions(s.st, me).filter(l => l.type === 'support' && l.ok);
  for (const l of L) { const to = l.to.find(t => t !== me); if (to !== undefined) return { type: 'support', kind: l.kind, to }; }
  return null; }"""
# talk to `to`, three picks; returns whether each pick fit
TALK = """async (to) => { const s = window.__ft.online.session; const out = [];
  const r0 = await s.step({ type: 'talk', to }); out.push(r0.map(e => e.type));
  for (let k = 0; k < 3; k++) { const r = await s.step({ type: 'pick', option: k % 3 }); const p = r.find(e => e.type === 'talk_pick'); out.push(p ? p.good : null); }
  return out; }"""

CONFIGS = [
    {"name": "Hana", "viewport": {"width": 2560, "height": 1317}, "device_scale_factor": 1},
    {"name": "Jun", "viewport": {"width": 2048, "height": 1054}, "device_scale_factor": 1.25},
    {"name": "Mo", "viewport": {"width": 390, "height": 844}, "device_scale_factor": 2, "has_touch": True, "is_mobile": True},
    {"name": "Lee", "viewport": {"width": 1280, "height": 800}, "device_scale_factor": 1},
]
ARCHS = ["white", "blue", "student", "elder"]


class P:
    def __init__(self, browser, cfg, i, tag):
        self.cfg = cfg; self.i = i; self.name = cfg["name"]; self.errs = []; self.warn = []; self.shot_n = 0; self.done = False; self.tag = tag
        self.moves = {"end_ui": 0, "end_api": 0, "support_api": 0, "talk_api": 0, "modal": 0}
        kw = {k: v for k, v in cfg.items() if k != "name"}
        self.ctx = browser.new_context(**kw)
        self.pg = self.ctx.new_page()
        self.pg.on("pageerror", lambda e: self.errs.append("pageerror: " + str(e)))
        self.pg.on("console", lambda m: self.errs.append("console: " + m.text) if m.type == "error" else None)

    def shot(self, label):
        self.shot_n += 1
        try: self.pg.screenshot(path=str(shots / f"{self.tag}_p{self.i}_{self.shot_n:03d}_{label}.png"))
        except Exception as e: self.errs.append("shot: " + str(e)[:100])

    def on(self, sel):
        e = self.pg.query_selector(sel); return e is not None and e.is_visible() and e.is_enabled()

    def click(self, sel):
        try:
            el = self.pg.query_selector(sel) if isinstance(sel, str) else sel
            el.click(timeout=2500); return True
        except Exception as e:
            why = next((l.strip() for l in str(e).splitlines() if "intercepts" in l or "not visible" in l or "outside" in l), "")
            self.warn.append("click: " + str(e).splitlines()[0][:100] + (" | " + why[:160] if why else "")); return False

    def state(self):
        try: return self.pg.evaluate(STATE)
        except Exception: return None

    def step(self, action):
        r = self.pg.evaluate(STEP, action)
        if not r.get("ok"): self.errs.append(f"step {action.get('type')}: {r.get('error')}")
        return r


def handle_modal(p):
    """Answer whatever modal is up (cards, dialogs, notices). True if one was handled."""
    pg = p.pg
    tip = pg.query_selector("#tip-ok")   # contextual tips (tips.js) wait for "Got it"
    if tip and tip.is_visible(): p.moves["tips"] = p.moves.get("tips", 0) + 1; p.click(tip); pg.wait_for_timeout(150); return True
    modal = pg.query_selector(".modal-bg.show")
    if not modal: return False
    cls = (modal.query_selector(".modal") or modal).get_attribute("class") or ""
    if "on-players" in cls: return False   # the Players list is driven by the caller
    p.moves["modal"] += 1
    for sel in ["#talk-next", "#talk-done"]:
        b = modal.query_selector(sel)
        if b and b.is_visible(): p.click(b); pg.wait_for_timeout(150); return True
    opts = [o for o in modal.query_selector_all(".opt") if o.is_enabled()]
    if opts: p.click(rnd.choice(opts)); pg.wait_for_timeout(200); return True
    pr = modal.query_selector(".btn.primary")
    if pr and pr.is_enabled(): p.click(pr); pg.wait_for_timeout(200); return True
    back = modal.query_selector(".btn.ghost")
    if back: p.click(back); pg.wait_for_timeout(200); return True
    return False


def end_turn(p):
    for sel in ["#actions .endturn", "#actions .sact.end", "#btn-end"]:
        if p.on(sel): p.click(sel); p.moves["end_ui"] += 1; return
    r = p.step({"type": "end"})
    if r.get("ok"): p.moves["end_api"] += 1


def open_title(p, url):
    p.pg.goto(url)
    p.pg.wait_for_selector("#btn-online:not([hidden])", timeout=10000)


def lobby(ps, length, checks, humans_expected):
    h = ps[0]
    h.click("#btn-online"); h.pg.fill("#on-name", h.name); h.click("#on-create")
    h.pg.wait_for_selector("#on-room-code", timeout=8000)
    code = h.pg.inner_text("#on-room-code").strip(); checks["room_code"] = code
    for p in ps[1:]:
        p.click("#btn-online"); p.pg.fill("#on-name", p.name); p.pg.fill("#on-code", code); p.click("#on-join")
        p.pg.wait_for_selector("#on-room-code", timeout=8000)
    # host picks the length; the others see it and can't change it
    h.click(f"#on-length button[data-len='{length}']"); h.pg.wait_for_timeout(500)
    for p in ps[1:]:
        p.pg.wait_for_selector(f"#on-length button[data-len='{length}'].on", timeout=5000)
        other = p.pg.query_selector(f"#on-length button:not([data-len='{length}'])")
        if other and other.is_enabled(): p.errs.append("a guest can change the length")
    # each picks a different neighbor (own seat)
    for p, arch in zip(ps, ARCHS[1:] + ARCHS[:1]):
        p.pg.wait_for_timeout(300)
        btns = p.pg.query_selector_all(".on-seat.mine .on-arch button")
        if btns: p.click(btns[ARCHS.index(arch)])
    h.pg.wait_for_function(f"document.querySelectorAll('.on-seat:not(.town)').length === {humans_expected}", timeout=8000)
    h.pg.wait_for_timeout(500)
    checks["lobby_town_seats"] = len(h.pg.query_selector_all(".on-who.town"))
    checks["lobby_people"] = len(h.pg.query_selector_all(".on-who.person"))
    archs = h.pg.evaluate("window.__ft.online.session.view.slots.map(s => s.archetype)")
    checks["lobby_archetypes_unique"] = len(set(archs)) == 4
    for p in ps: p.shot("lobby")
    h.click("#on-start")
    for p in ps: p.pg.wait_for_selector("#screen-game:not([hidden])", timeout=15000)
    st = ps[0].state(); checks["length_in_game"] = st and st.get("length")
    return code


def play(ps, checks, report, *, talk_from=None, talk_to=None, reload_p=None, hand_p=None, url=None):
    """Plays until every page shows the album. Policy per turn: one support (when the engine allows one), then End turn."""
    t0 = time.time()
    talked = guessed = reloaded = handed = back = False
    watch_seen = False
    shot_round = {}; last_log = time.time()
    while time.time() - t0 < a.max and not all(p.done for p in ps):
        for p in ps:
            if p.done: continue
            pg = p.pg
            if pg.query_selector("#screen-album:not([hidden])"):
                pg.wait_for_timeout(600); p.shot("album"); p.done = True; continue
            if handle_modal(p): continue
            st = p.state()
            if not st or not st.get("inGame"):
                if p.on("#btn-online-resume"):
                    p.click("#btn-online-resume"); pg.wait_for_selector("#screen-game:not([hidden])", timeout=10000)
                    st2 = p.state(); checks["reload"] = {**(checks.get("reload") or {}), "after_round": st2 and st2["round"], "after_seat": st2 and st2["you"]}
                    p.shot("after_reload")
                continue
            rd = st["round"]
            if shot_round.get(p.i) != rd and rd in (1, 4, 8, 12, 18): shot_round[p.i] = rd; p.shot(f"r{rd}")
            # layout: no sideways scroll; in the mobile layout every control at least 44 px
            if checks.setdefault("layout_round", {}).get(p.name) != rd and not st.get("modal"):
                checks["layout_round"][p.name] = rd
                lay = pg.evaluate("""() => { const mob = document.documentElement.classList.contains('is-mobile');
                  const small = !mob ? [] : [...document.querySelectorAll('button, [role=button], input:not(label input), a[href], label.chk')].filter((x) => { const r = x.getBoundingClientRect(); const cs = getComputedStyle(x);
                    return r.width && r.height && !x.disabled && cs.visibility !== 'hidden' && (r.width < 43.5 || r.height < 43.5); }).map((x) => (x.id || x.className.toString().split(' ')[0]) + ' ' + Math.round(x.getBoundingClientRect().width) + 'x' + Math.round(x.getBoundingClientRect().height));
                  return { cls: document.documentElement.className, overflowX: document.scrollingElement.scrollWidth > innerWidth + 1, small: small.slice(0, 4) }; }""")
                checks.setdefault("layout_class", {})[p.name] = lay["cls"]
                if lay["overflowX"] or lay["small"]: p.errs.append(f"layout r{rd}: overflowX={lay['overflowX']} small={lay['small']}")
            if st["status"] == "over" or st["phase"] == "over": continue
            # the listened-to person sees the conversation
            if talk_to is not None and p is ps[talk_to] and not watch_seen and pg.query_selector("#on-talk"):
                watch_seen = True; checks["talk_watch_text"] = pg.inner_text("#on-talk")[:300]; p.shot("talk_watch")
            if not checks.get("waiting_strip") and st["tp"] == "humans" and st["ended"] and pg.query_selector("#on-waiting"):
                checks["waiting_strip"] = pg.inner_text("#on-waiting")
            if not checks.get("feed_line") and pg.query_selector("#on-feed"):
                checks["feed_line"] = pg.inner_text("#on-feed")[:200]
            # reload mid-game
            if reload_p is not None and p is ps[reload_p] and not reloaded and rd >= 3 and st["asking"]:
                reloaded = True; checks["reload"] = {"round": rd, "seat": st["you"]}
                pg.reload(); pg.wait_for_selector("#btn-online:not([hidden])", timeout=10000); continue
            # hand my own seat to the town at round 3, take it back at round 5
            if hand_p is not None and p is ps[hand_p]:
                if not handed and rd >= 3 and p.on("#on-players"):
                    p.click("#on-players"); pg.wait_for_timeout(400)
                    btn = pg.query_selector(f".on-players button[data-slot='{st['you']}']")
                    p.shot("players_dialog")
                    if btn and btn.is_enabled(): p.click(btn); handed = True; checks["handed_round"] = rd
                    else:
                        c = pg.query_selector(".on-players .btn.primary")
                        if c: p.click(c)
                    pg.wait_for_timeout(400); continue
                if handed and not back:
                    if rd >= 5 and p.on("#on-takeback"):
                        p.shot("before_takeback"); p.click("#on-takeback"); pg.wait_for_timeout(800)
                        if not (p.state() or {}).get("auto"): back = True; checks["took_back_round"] = rd
                    continue
            if not (st["asking"] and not st["auto"] and st["waiting"]): continue
            # a talk, pick by pick, in round 1
            if talk_from is not None and p is ps[talk_from] and not talked and st["left"] >= 1 and not st["talk"]:
                talked = True
                try: checks["talk_reactions"] = pg.evaluate(TALK, talk_to); p.moves["talk_api"] += 1
                except Exception as e: p.errs.append("talk: " + str(e)[:200])
                pg.wait_for_timeout(500); continue
            if st["left"] >= 2:
                sup = pg.evaluate(SUPPORT)
                if sup:
                    r = p.step(sup)
                    if r.get("ok"): p.moves["support_api"] += 1
                    pg.wait_for_timeout(250); continue
            end_turn(p); pg.wait_for_timeout(200)
        ps[0].pg.wait_for_timeout(60)
        if time.time() - last_log > 20:
            last_log = time.time()
            print(json.dumps({"t": round(time.time() - t0), **{p.name: {k: v for k, v in (p.state() or {}).items() if k in ("round", "tp", "asking", "left", "ended", "waiting", "auto", "rev", "status", "q", "applying", "exp", "modal", "dlg")} for p in ps}}), file=sys.stderr, flush=True)
    checks["seconds"] = round(time.time() - t0, 1)
    checks["talked"] = talked; checks["talk_watch_seen"] = watch_seen
    if hand_p is not None: checks["handed"] = handed; checks["took_back"] = back


def end_checks(ps, checks, humans, length, prefix=""):
    for p in ps:
        if not p.done: p.errs.append("did not reach the album"); continue
        pg = p.pg
        box = pg.query_selector("#on-score")
        checks[f"{prefix}score_{p.name}"] = box.inner_text().split("\n")[:3] if box else None
        if not box: p.errs.append("no score box on the album"); continue
        rank = pg.query_selector("#on-score .on-rank")
        if rank and length.capitalize() not in rank.inner_text(): p.errs.append("rank line does not name the length: " + rank.inner_text())
        if not pg.query_selector(".album .debrief"): p.errs.append("no debrief on the end screen")
        txt = pg.evaluate("document.body.innerText")
        left = [w for w in ("ersonalit", "otebook", "elf-critical", "voidant", "Who they were", "Who they really were", "read right") if w in txt]
        left += [q for q in ("#on-debrief", ".reveal", "#pcard", "#stage .nb", ".on-react") if pg.query_selector(q)]
        if left: p.errs.append(f"personality UI on the end screen: {left}")
        checks[f"{prefix}achievements_{p.name}"] = pg.inner_text("#on-achievements")[:200] if pg.query_selector("#on-achievements") else None
    h = ps[0]
    if h.done and h.pg.query_selector("#on-score .btn"):
        h.click("#on-score .btn"); h.pg.wait_for_selector("#board-table", timeout=8000)
        h.shot("board"); checks[f"{prefix}board_rows"] = len(h.pg.query_selector_all("#board-table tbody tr"))
        checks[f"{prefix}board_name"] = h.pg.inner_text("#board-name") if h.pg.query_selector("#board-name") else None
        checks[f"{prefix}board_best"] = h.pg.inner_text("#board-best") if h.pg.query_selector("#board-best") else None
        on_len = h.pg.query_selector("#board-lengths button.on"); on_h = h.pg.query_selector("#board-tabs button.on")
        checks[f"{prefix}board_tab"] = [on_len and on_len.inner_text(), on_h and on_h.inner_text()]
    for p in ps:
        ov = p.pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        if ov > 2: p.errs.append(f"horizontal overflow {ov}px")


def scenario_4h(b, report):
    checks = report.setdefault("4h", {})
    ps = [P(b, CONFIGS[i], i, "4h") for i in range(4)]
    for p in ps: open_title(p, a.url)
    ps[0].shot("title")
    lobby(ps, a.length, checks, 4)
    play(ps, checks, report, talk_from=0, talk_to=1, reload_p=1, hand_p=2)
    end_checks(ps, checks, 4, a.length)
    report.setdefault("errors", {}).update({f"4h/{p.name}": p.errs for p in ps})
    report.setdefault("moves", {}).update({f"4h/{p.name}": p.moves for p in ps})
    report.setdefault("warnings", {}).update({f"4h/{p.name}": p.warn[:5] for p in ps})
    for p in ps: p.ctx.close()


def scenario_2h2ai(b, report):
    checks = report.setdefault("2h2ai", {})
    ps = [P(b, CONFIGS[i], i, "2h") for i in (0, 2)]
    for p in ps: open_title(p, a.url)
    lobby(ps, a.length, checks, 2)
    if checks.get("lobby_town_seats") != 2: ps[0].errs.append(f"lobby shows {checks.get('lobby_town_seats')} town seats, want 2")
    play(ps, checks, report, talk_from=1, talk_to=0)
    end_checks(ps, checks, 2, a.length)
    # High Scores "All": every board at a glance
    h = ps[0]
    if h.pg.query_selector("#board-lengths button[data-len='all']"):
        h.click("#board-lengths button[data-len='all']"); h.pg.wait_for_selector("#board-summary", timeout=8000)
        checks["summary_cells"] = len(h.pg.query_selector_all("#board-summary .on-sum-cell")); h.shot("board_all")
    # title: the boards under the buttons
    h.pg.evaluate("window.__ft.title()"); h.pg.wait_for_selector("#title-boards:not([hidden])", timeout=8000)
    checks["title_boards"] = h.pg.inner_text("#title-boards")[:200] if h.pg.query_selector("#title-boards:not([hidden])") else None
    h.shot("title_after")
    report.setdefault("errors", {}).update({f"2h2ai/{p.name}": p.errs for p in ps})
    report.setdefault("moves", {}).update({f"2h2ai/{p.name}": p.moves for p in ps})
    report.setdefault("warnings", {}).update({f"2h2ai/{p.name}": p.warn[:5] for p in ps})
    for p in ps: p.ctx.close()


def scenario_version(b, report):
    checks = report.setdefault("version", {})
    if not a.old_url: checks["skipped"] = "no --old-url"; return
    p = P(b, CONFIGS[3], 9, "ver")
    p.pg.goto(a.old_url); p.pg.wait_for_timeout(3000)
    checks["online_hidden"] = p.pg.eval_on_selector("#btn-online", "e => e.hidden")
    checks["scores_hidden"] = p.pg.eval_on_selector("#btn-scores", "e => e.hidden")
    checks["link_hidden"] = p.pg.eval_on_selector("#title-online-link", "e => e.hidden")
    checks["mismatch"] = p.pg.evaluate("import('./js/net/api.js').then(m => m.net.mismatch)")
    if not (checks["online_hidden"] and checks["scores_hidden"] and checks["link_hidden"]): p.errs.append("online play offered with a server of another version")
    p.shot("v4_server_title")
    report.setdefault("errors", {})["version"] = p.errs
    p.ctx.close()


def main():
    report = {}
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        sc = a.scenario
        if sc in ("all", "version"): scenario_version(b, report)
        if sc in ("all", "2h2ai"): scenario_2h2ai(b, report)
        if sc in ("all", "4h"): scenario_4h(b, report)
        b.close()
    print(json.dumps(report, indent=1))
    bad = {k: v for k, v in report.get("errors", {}).items() if v}
    print("RESULT:", "ok" if not bad else f"errors in {list(bad)}")


main()
