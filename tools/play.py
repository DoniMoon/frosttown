"""Play FrostTown through the real UI with Playwright (needs a static server on the repo root, e.g. `python3 -m http.server 8000`).

    python tools/play.py --url http://127.0.0.1:PORT/web/ [--w 2560 --h 1317 --dpr 1] [--phone] [--device iphone13|pixel7|land|tab-p|tab-l] [--tutorial] [--length short|standard|long]
                         [--humans N] [--think SECONDS] [--fast] [--policy helper|selfish] [--seed S] [--shots raw/shots/v5-run]
                         [--force-freeze ROUND] [--stall 90] [--max SECONDS]

Flow: the Event card is dealt as a modal when your turn opens, then two actions (Help = support actions, Listen = a pick-by-pick
talk, Activities, Rest, Meditate) and End turn. Tips (#tip) and the tutorial coach are clicked through. --think adds a human pace
(think seconds before each action, 0.7x before each Listen line, 0.5x before each popup button). --force-freeze R drops a
townsperson to the edge in round R so the freeze and Bring back flows run.
Prints a JSON report: wall time, tempo probe (neighbor-phase seconds per round),
coverage counters (support kinds, self-fix, host pays, talks, tips, popups), layout checks and console errors.
A run fails if any personality UI shows up (Guess chips, notebook, your personality card, a reveal).
"""
import argparse, json, time, pathlib, random, sys
from playwright.sync_api import sync_playwright

# ---- tempo probe: every 50 ms, the engine's turnPhase / round and whether a popup is open, kept as transitions ----
#   neighbors = turnPhase 'neighbors' with no popup (the townsfolk's turns on screen) · roundend = 'end'/'start' with no popup
#   modal_np = popup time inside those phases (challenge, freeze, a talk with you, a tip) · humans = the human phase
PROBE_JS = """
window.__probe = [];
setInterval(() => {
  try {
    const g = window.__ft && window.__ft.game; const s = g && g.state; if (!s) return;
    const m = !!document.querySelector('.modal-bg.show') || !!document.querySelector('#tip:not([hidden])');
    const k = s.phase + '|' + s.turnPhase + '|' + s.round + '|' + (m ? 1 : 0);
    const P = window.__probe; if (!P.length || P[P.length - 1].k !== k) P.push({ k, t: performance.now(), phase: s.phase, tp: s.turnPhase, r: s.round, m });
  } catch (e) {}
}, 50);
"""
def summarize(P):
    per = {}
    for i in range(len(P) - 1):
        a, b = P[i], P[i + 1]; dt = (b["t"] - a["t"]) / 1000.0
        if a["phase"] != "play": continue
        r = per.setdefault(a["r"], {"neighbors": 0.0, "roundend": 0.0, "modal_np": 0.0, "humans": 0.0})
        if a["tp"] == "neighbors": r["modal_np" if a["m"] else "neighbors"] += dt
        elif a["tp"] in ("end", "start"): r["modal_np" if a["m"] else "roundend"] += dt
        elif a["tp"] == "humans": r["humans"] += dt
    rounds = sorted(per)
    out = {str(k): {kk: round(v, 2) for kk, v in per[k].items()} for k in rounds}
    full = [per[k] for k in rounds[:-1]] or [per[k] for k in rounds]   # the last round is cut short by the game end
    mean = lambda key: round(sum(x[key] for x in full) / max(1, len(full)), 2)
    return {"perRound": out, "mean": {k: mean(k) for k in ("neighbors", "roundend", "modal_np", "humans")}}


ap = argparse.ArgumentParser()
ap.add_argument("--w", type=int, default=2560); ap.add_argument("--h", type=int, default=1317); ap.add_argument("--dpr", type=float, default=1)
ap.add_argument("--phone", action="store_true"); ap.add_argument("--tutorial", action="store_true")
ap.add_argument("--device", default="", help="iphone13 | pixel7 | land (iPhone 13 on its side) | tab-p | tab-l (overrides --w/--h/--dpr/--phone)")
ap.add_argument("--shots", default="raw/shots/v5-run"); ap.add_argument("--policy", default="helper"); ap.add_argument("--seed", type=int, default=0)
ap.add_argument("--url", default="http://127.0.0.1:8000/web/"); ap.add_argument("--fast", action="store_true"); ap.add_argument("--max", type=int, default=3600)
ap.add_argument("--humans", type=int, default=1); ap.add_argument("--length", default="short"); ap.add_argument("--think", type=float, default=0)
ap.add_argument("--resume-at", type=int, default=0); ap.add_argument("--resume-mode", default="turn")   # turn | talk | neighbors
ap.add_argument("--dialogs", type=int, default=2)   # round in which every secondary dialog is opened once (log, rules, card, menus); 0 = never
ap.add_argument("--force-freeze", type=int, default=0); ap.add_argument("--stall", type=float, default=90); ap.add_argument("--tutorial-only", action="store_true")
a = ap.parse_args()
shots = pathlib.Path(a.shots); shots.mkdir(parents=True, exist_ok=True)
rnd = random.Random(a.seed)
STATE = """(() => { const g = window.__ft.game; const s = g.state; if (!s) return null;
  return { phase: s.phase, round: s.round, tp: s.turnPhase, tc: s.turnCount, viewer: g.player ? g.player.viewer : -1, need: s.needAction,
    tutorial: !!(g.tutorial && g.tutorial.active), length: s.length, rounds: s.rounds,
    seats: s.seats.map(x => ({ h: x.human, res: x.res, frozen: x.frozen, name: x.name, left: x.actionsLeft, ended: x.ended, talk: !!x.talk })) } })()"""
ARCH = ["white", "blue", "student", "elder"]

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        DEV = {"iphone13": ("iPhone 13", {"width": 390, "height": 844}), "iphone13s": ("iPhone 13", None), "pixel7": ("Pixel 7", {"width": 360, "height": 780}),
               "land": ("iPhone 13 landscape", {"width": 844, "height": 390}), "tab-p": (None, {"width": 768, "height": 1024}), "tab-l": (None, {"width": 1024, "height": 768})}
        if a.device:
            desc, vp = DEV[a.device]
            kw = {k: v for k, v in p.devices[desc].items() if k != "default_browser_type"} if desc else {"device_scale_factor": 2, "has_touch": True, "is_mobile": True}
            if vp: kw["viewport"] = vp
            ctx = b.new_context(**kw)
        else:
            ctx = b.new_context(viewport={"width": 390, "height": 844} if a.phone else {"width": a.w, "height": a.h}, device_scale_factor=2 if a.phone else a.dpr, has_touch=a.phone, is_mobile=a.phone)
        pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        # the online probe of data/online.json's API from a local origin fails CORS (and logs a bare ERR_FAILED); every other failed
        # request is still caught by requestfailed with its URL
        pg.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" and "api/health" not in m.text and "CORS" not in m.text and m.text != "Failed to load resource: net::ERR_FAILED" else None)
        # an image whose src changed before it loaded is aborted by the browser (ERR_ABORTED): not an error
        pg.on("requestfailed", lambda r: errs.append("requestfailed: " + r.url + " " + str(r.failure)) if "api/health" not in r.url and "ERR_ABORTED" not in str(r.failure) else None)
        pg.add_init_script(PROBE_JS)
        pg.add_init_script("window.__studio=[]; addEventListener('studio', e => window.__studio.push(e.detail));")
        pg.goto(a.url); pg.wait_for_timeout(900)
        n = [0]; seen = set(); cov = {"popups": {}, "tips": set(), "coach": set(), "talkLines": 0, "hostPays": 0, "layout": [], "freezeSeen": 0, "revive": 0}
        def shot(name, once=True):
            if once and name in seen: return
            seen.add(name); n[0] += 1
            try: pg.screenshot(path=str(shots / f"{n[0]:02d}_{name}.png"))
            except Exception as e: errs.append("shot: " + str(e)[:80])
        def loc(sel): return pg.locator(sel).first
        def visible(sel):
            try: return pg.locator(sel).first.is_visible()
            except Exception: return False
        def enabled(sel):
            try: l = pg.locator(sel).first; return l.count() > 0 and l.is_visible() and l.is_enabled()
            except Exception: return False
        def click(sel, timeout=2500):
            try: pg.locator(sel).first.click(timeout=timeout); return True
            except Exception as e:
                gone = False
                try: gone = not pg.locator(sel).first.is_visible()
                except Exception: gone = True
                if not gone:   # a popup that closed under us is fine; anything else: what covered it, and a picture
                    lines = str(e).splitlines(); why = next((l.strip() for l in lines if "intercepts pointer events" in l), "")
                    errs.append("click " + sel + ": " + lines[0][:90] + (" | " + why[:160] if why else "")); shot("click_fail", once=False)
                return False
        def think(f=1.0):
            if a.think: pg.wait_for_timeout(int(a.think * 1000 * f))
        def layout(tag):
            r = pg.evaluate("""() => { const m = document.querySelector('#me'); const md = document.querySelector('.modal-bg.show .modal'); const e = document.querySelector('#end-turn');
              const R = (x) => x ? x.getBoundingClientRect() : null; const mr = R(m), dr = R(md), er = R(e);
              const meet = (p, q) => p && q && p.left < q.right - 6 && q.left < p.right - 6 && p.top < q.bottom - 6 && q.top < p.bottom - 6;
              // mobile layout: every enabled control you can touch is at least 44 px both ways (a checkbox inside its label counts as the label)
              const mob = document.documentElement.classList.contains('is-mobile'); const layer = document.querySelector('.modal-bg.show .modal');
              const settled = document.getAnimations().every((x) => x.playState !== 'running' || x.effect.getTiming().iterations === Infinity) && !(layer && getComputedStyle(layer).transform !== 'none');
              const small = !mob || !settled ? [] : [...document.querySelectorAll('button, [role=button], input:not(label input), a[href], label.chk')].filter((x) => {
                const r = x.getBoundingClientRect(); if (!r.width || !r.height || x.disabled || x.closest('[hidden]')) return false;
                const cs = getComputedStyle(x); if (cs.visibility === 'hidden' || cs.display === 'none') return false;
                if (layer && !layer.contains(x) && !x.closest('#coach, #tip, #coach-skip')) return false;
                return r.width < 43.5 || r.height < 43.5; }).map((x) => (x.id ? '#' + x.id : x.className.toString().split(' ')[0] || x.tagName) + ' ' + Math.round(x.getBoundingClientRect().width) + 'x' + Math.round(x.getBoundingClientRect().height));
              return { overflowX: document.scrollingElement.scrollWidth > innerWidth + 1, stripCovered: !!(mr && dr && md.getAnimations({ subtree: true }).length === 0 && meet(mr, dr) && !document.body.classList.contains('passing') && document.querySelector('#screen-game:not([hidden])')),
                small: small.slice(0, 4).join(', '),
                endOut: !!(er && (er.bottom > innerHeight + 1 || er.right > innerWidth + 1)), stripVisible: !!(mr && mr.bottom <= innerHeight && mr.width > 0) } }""")
            bad = [k for k in ("overflowX", "stripCovered", "endOut") if r.get(k)] + ([f"small[{r['small']}]"] if r.get("small") else [])
            if bad: cov["layout"].append(f"{tag}: {','.join(bad)}"); shot(f"layout_{tag}")
        shot("title")
        if a.tutorial and a.humans == 1:
            click("#btn-tutorial")
        elif a.humans > 1:
            # through the setup screen: N people, the walkthrough ticked when --tutorial
            click("#btn-new"); pg.wait_for_timeout(300)
            click(f"#seg-humans button[data-n='{a.humans}']"); click(f"#seg-length button[data-l='{a.length}']"); pg.wait_for_timeout(200)
            for i in range(a.humans): pg.locator(".pick").nth(i).locator(".arch").nth(i).click()
            if pg.locator("#setup-tut").is_checked() != a.tutorial: pg.locator("#setup-tut").click()
            shot("setup"); click("#setup-start")
        else:
            click("#btn-new"); pg.wait_for_timeout(300)
            click(f"#seg-length button[data-l='{a.length}']"); shot("setup")
            if pg.locator("#setup-tut").is_checked(): pg.uncheck("#setup-tut")
            click("#setup-start")
        pg.wait_for_timeout(600)
        if a.fast: pg.evaluate("window.__ft.game.player.speed = 3; window.__ft.game.bar.speed = 3")
        t0 = time.time(); turns = 0; ends = 0; passes = 0; last_sig = None; sig_t = time.time(); forced = False; guessed_round = set(); key0 = None
        while time.time() - t0 < a.max:
          try:
              st = pg.evaluate(STATE)
              if pg.locator("#screen-album:not([hidden])").count():
                  pg.wait_for_timeout(500); shot("album"); layout("album"); pg.screenshot(path=str(shots / "zz_album_full.png"), full_page=True)
                  pg.evaluate("window.__ft.title()"); pg.wait_for_timeout(600)
                  if enabled("#btn-ach"): click("#btn-ach"); pg.wait_for_timeout(400); shot("zz_achievements"); cov.setdefault("dialogs", []).append("achievements") if visible(".modal-bg.show .achm") else None
                  break
              if not st: pg.wait_for_timeout(200); continue
              mcls = pg.evaluate("(() => { const m = document.querySelector('.modal-bg.show .modal'); return m ? m.className : '' })()")
              sig = (st["round"], st["tp"], st["tc"], mcls, visible("#tip:not([hidden])"), visible("#coach:not([hidden])"), str([s["res"] for s in st["seats"]]))
              if sig != last_sig: last_sig = sig; sig_t = time.time()
              elif time.time() - sig_t > a.stall:
                  shot("stall", once=False); errs.append(f"stall: nothing changed for {a.stall}s at {sig[:4]}"); break
              if st["tutorial"]:
                  top = pg.evaluate("(() => { const b = document.querySelector('#coach-skip'); if (!b) return 'missing'; const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t && (t === b || b.contains(t)) ? 'ok' : 'covered by ' + (t ? t.className || t.tagName : '?'); })()")
                  if top != "ok": cov.setdefault("skipProblems", []).append(f"r{st['round']} {mcls[:30]}: {top}")
              if a.tutorial_only and not st["tutorial"] and len(cov["coach"]) >= 1: shot("tutorial_done"); break
              # tips
              if visible("#tip:not([hidden]) #tip-ok"):
                  k = pg.evaluate("document.querySelector('#tip .tipc')?.dataset.tip"); cov["tips"].add(k); shot(f"tip_{k}"); think(.5); click("#tip-ok"); pg.wait_for_timeout(150); continue
              if mcls:
                  kind = mcls.split()
                  for c in ("talkm", "talkw", "support", "listenpick", "activities", "nmenu", "pass", "evcard", "challenge", "freeze", "story", "logm", "achm"):
                      if c in kind: cov["popups"][c] = cov["popups"].get(c, 0) + 1; break
                  layout("modal_" + (kind[1] if len(kind) > 1 else "x"))
                  if "talkm" in kind:
                      if enabled(".modal .opt:not([disabled])"):
                          shot("talk_step"); think(.7)
                          opts = pg.locator(".modal .opt:not([disabled])"); k = rnd.randrange(opts.count()); opts.nth(k).click(); cov["talkLines"] += 1; pg.wait_for_timeout(250); shot("talk_reply"); continue
                      if enabled("#talk-next"):
                          if a.resume_at and not cov.get("resumed") and st["round"] >= a.resume_at and a.resume_mode == "talk":
                              cov["resumed"] = "talk"; shot("before_resume_talk"); pg.evaluate("window.__ft.title()"); pg.wait_for_timeout(500)
                              if not enabled("#btn-continue"): errs.append("resume: no Continue button")
                              click("#btn-continue"); pg.wait_for_timeout(900); shot("after_resume_talk"); continue
                          think(.3); click("#talk-next"); continue
                      if enabled("#talk-done"): shot("talk_close"); think(.3); click("#talk-done"); continue
                      pg.wait_for_timeout(150); continue
                  if "support" in kind:
                      cards = pg.locator(".modal .scard:not([disabled])")
                      if cards.count():
                          shot("support"); think(.5)
                          kinds = [cards.nth(i).get_attribute("data-kind") for i in range(cards.count())]
                          pref = [i for i, k in enumerate(kinds) if k in ("groceries", "bill", "ride", "fix")]
                          i = rnd.choice(pref) if pref and rnd.random() < .7 else rnd.randrange(len(kinds))
                          cards.nth(i).click(); pg.wait_for_timeout(250); continue
                      click(".modal .btn.ghost"); pg.wait_for_timeout(200); continue
                  if "listenpick" in kind: shot("listen_pick"); think(.3); click("#listen-go"); pg.wait_for_timeout(250); continue
                  if "activities" in kind:
                      shot("activities")
                      if enabled(".modal .hostpay:not([disabled])") and rnd.random() < .6:
                          pg.locator(".modal .hostpay:not([disabled])").first.check(); cov["hostPays"] += 1; shot("hostpays")
                          par = pg.locator(".modal .awrap:has(.hostpay:checked) .acard").first
                          if par.count() and par.is_enabled(): think(.3); par.click(); pg.wait_for_timeout(250); continue
                      cards = pg.locator(".modal .acard:not([disabled])")
                      if cards.count(): think(.3); cards.nth(rnd.randrange(cards.count())).click()
                      else: click(".modal .btn.ghost")
                      pg.wait_for_timeout(250); continue
                  if "pass" in kind: passes += 1; shot(f"pass_{passes}", once=passes > 3)
                  if "freeze" in kind: cov["freezeSeen"] += 1; shot("freeze")
                  tag = next((c for c in ("evcard", "challenge", "story", "talkw") if c in kind), "modal")
                  shot(f"m_{tag}_r{st['round']}", once=tag != "story")
                  if enabled(".modal-bg.show .modal .foot .btn.primary"): think(.5); pg.wait_for_timeout(200); click(".modal-bg.show .modal .foot .btn.primary"); pg.wait_for_timeout(200); continue
                  if enabled(".modal-bg.show .modal .btn.ghost"): click(".modal-bg.show .modal .btn.ghost"); pg.wait_for_timeout(200); continue
                  pg.wait_for_timeout(200); continue
              # tutorial coach
              if visible("#coach:not([hidden])"):
                  stp = pg.evaluate("document.querySelector('#coach .say')?.dataset.step"); cov["coach"].add(stp)
                  shot(f"coach_{stp}")
                  pg.wait_for_timeout(300)
                  g = pg.evaluate("""() => { const c = document.querySelector('#coach'); const t = c.dataset.target ? document.querySelector(c.dataset.target) : null; const h = c.querySelector('.hole'); const s = c.querySelector('.say');
                    if (!s) return null; const sr = s.getBoundingClientRect(); const out = [];
                    if (sr.left < -1 || sr.top < -1 || sr.right > innerWidth + 1 || sr.bottom > innerHeight + 1) out.push('say off screen');
                    const top = document.elementFromPoint(sr.left + sr.width / 2, sr.top + Math.min(sr.height / 2, 30)); if (!top || !s.contains(top)) out.push('say covered by ' + (top ? top.id || top.className : '?'));
                    if (t && h) { const tr = t.getBoundingClientRect(), hr = h.getBoundingClientRect();
                      if (Math.abs(tr.left - hr.left - 6) > 10 || Math.abs(tr.top - hr.top - 6) > 10 || Math.abs(tr.right - hr.right + 6) > 10 || Math.abs(tr.bottom - hr.bottom + 6) > 10) out.push('hole off target');
                      const big = tr.width * tr.height > .35 * innerWidth * innerHeight;
                      if (!big && sr.left < hr.right && hr.left < sr.right && sr.top < hr.bottom && hr.top < sr.bottom) out.push('say over its target'); }
                    return out.join('; '); }""")
                  if g: cov.setdefault("coachProblems", []).append(f"step {stp}: {g}"); shot(f"coach_bad_{stp}")
                  if enabled("#coach-next"): layout("coach"); think(.5); click("#coach-next"); pg.wait_for_timeout(250); continue
                  for k in ("#actions .act.help:not([disabled])", "#actions .act.listen:not([disabled])"):
                      if enabled(k): think(.5); click(k); break
                  pg.wait_for_timeout(300); continue
              if st["phase"] != "play" or not st["need"] or st["tp"] != "humans":
                  if st["tp"] == "neighbors": shot(f"neighbors_r{st['round']}")
                  if st["tp"] == "neighbors" and a.resume_at and not cov.get("resumed") and st["round"] >= a.resume_at and a.resume_mode == "neighbors":
                      cov["resumed"] = "neighbors"; shot("before_resume_np"); pg.evaluate("window.__ft.title()"); pg.wait_for_timeout(500)
                      if not enabled("#btn-continue"): errs.append("resume: no Continue button")
                      click("#btn-continue"); pg.wait_for_timeout(900); shot("after_resume_np"); continue
                  pg.wait_for_timeout(120); continue
              if not visible("#actions .cards:not(.off)"): pg.wait_for_timeout(100); continue
              me = st["seats"][st["viewer"]]
              if not me["h"] or me["ended"]: pg.wait_for_timeout(100); continue
              key = (st["round"], st["viewer"], me["left"])
              if key != key0: key0 = key; turns += 1
              shot(f"you_r{st['round']}_a{me['left']}")
              layout("turn")
              if a.force_freeze and not forced and st["round"] >= a.force_freeze:
                  forced = True
                  pg.evaluate("() => { const s = window.__ft.game.state; const t = s.seats.filter(x => !x.human && !x.frozen).pop(); if (t) { t.res.health = 1; t.res.money = 0; t.res.ability = 0; t.res.time = 0; t.rest.cooldown = 6; t.sinks.forEach(k => { k.covered = 0; k.amount += 4; }); } window.__ft.game.stage.update(s); }")
              if a.dialogs and st["round"] == a.dialogs and not cov.get("dialogsDone"):
                  cov["dialogsDone"] = True; opened = []
                  for sel, name in (("#btn-log", "log"), ("#btn-help", "rules"), ("#btn-menu", "menu")):
                      if enabled(sel):
                          click(sel); pg.wait_for_timeout(400); shot("dlg_" + name); layout("dlg_" + name)
                          if visible(".modal-bg.show"): opened.append(name)
                          for close in (".modal-bg.show .foot .btn.primary", ".modal-bg.show .btn.ghost"):
                              if enabled(close): click(close); break
                          pg.wait_for_timeout(350)
                  if visible("#stage .feed"): click("#stage .feed"); pg.wait_for_timeout(200)   # the last round's panels: a tap puts them away
                  w = pg.locator("#stage button.who")
                  if w.count():
                      w.first.click(); pg.wait_for_timeout(400); shot("dlg_neighbor")
                      if visible(".modal-bg.show .nmenu, .modal-bg.show .modal.nmenu"): opened.append("neighbor")
                      click(".modal-bg.show .btn.ghost"); pg.wait_for_timeout(300)
                  cov["dialogs"] = opened
                  continue
              if a.resume_at and not cov.get("resumed") and st["round"] >= a.resume_at and a.resume_mode == "turn" and me["left"] == 1:
                  cov["resumed"] = "turn"; shot("before_resume"); pg.evaluate("window.__ft.title()"); pg.wait_for_timeout(500)
                  if not enabled("#btn-continue"): errs.append("resume: no Continue button")
                  click("#btn-continue"); pg.wait_for_timeout(900); shot("after_resume"); continue
              think(1)
              if visible("#coach:not([hidden])"): continue   # a coach step appeared while this pass ran: read it first
              if enabled("#actions .sact.urgent"): cov["revive"] += 1; click("#actions .sact.urgent"); pg.wait_for_timeout(300); shot("revive"); continue
              # no personality UI anywhere (checked once per human turn)
              if st["round"] not in guessed_round:
                  guessed_round.add(st["round"])
                  left = pg.evaluate("""() => { const t = document.body.innerText; const bad = ['ersonalit', 'otebook', 'elf-critical', 'voidant', 'Who they were', 'Your guess', 'Guess?'].filter((w) => t.includes(w));
                    const els = ['#stage .nb', '#pcard', '#me-card', '.pchip', '.reveal', '#on-debrief'].filter((q) => document.querySelector(q)); return bad.concat(els); }""")
                  if left: errs.append(f"personality UI left in round {st['round']}: {left}")
              res = me["res"]
              if a.policy == "helper":
                  if enabled("#actions .act.help.hot") and res["money"] >= 6: click("#actions .act.help"); pg.wait_for_timeout(300); continue
                  if enabled("#actions .act.listen.hot") and res["time"] >= 2: click("#actions .act.listen"); pg.wait_for_timeout(300); continue
                  if enabled("#actions .sact.fixself") and res["time"] >= 5: click("#actions .sact.fixself"); pg.wait_for_timeout(300); continue
                  r = rnd.random()
                  if r < .3 and enabled("#actions .act.help") and res["money"] >= 9: click("#actions .act.help"); pg.wait_for_timeout(300); continue
                  if r < .55 and enabled("#actions .act.listen") and res["time"] >= 3: click("#actions .act.listen"); pg.wait_for_timeout(300); continue
                  if r < .7 and enabled("#actions .act.more"): click("#actions .act.more"); pg.wait_for_timeout(300); continue
              if (res["health"] <= 6 or res["ability"] < 6) and enabled("#actions .sact.rest"): click("#actions .sact.rest"); pg.wait_for_timeout(300); continue
              if res["health"] <= 8 and res["time"] >= 2 and enabled("#actions .sact.meditate"): click("#actions .sact.meditate"); pg.wait_for_timeout(300); continue
              if not enabled("#end-turn"): pg.wait_for_timeout(150); continue   # the bar between an action and the next ask
              shot(f"end_r{st['round']}"); ends += 1; click("#end-turn"); pg.wait_for_timeout(250)
          except Exception as e:
            if any(w in str(e) for w in ("detached", "not attached", "Execution context was destroyed", "Timeout")): pg.wait_for_timeout(200); continue
            raise
        info = pg.evaluate("(() => { const s = window.__ft.game.state; return { phase: s.phase, round: s.round, length: s.length, result: s.result, log: s.log.filter(e => e.what === 'support').map(e => e.who === e.whom ? 'fix_self' : e.kind), seats: s.seats.map(x => ({ name: x.name, h: x.human, res: x.res, frozen: x.frozen })) } })()")
        supports = {}
        for k in info["log"]: supports[k] = supports.get(k, 0) + 1
        if a.tutorial and len([c for c in cov["coach"] if c]) < 4: errs.append(f"tutorial: only coach steps {sorted(c for c in cov['coach'] if c)} of 4 shown")
        if a.humans > 1 and passes == 0: errs.append("hot seat: no pass card seen")
        if a.resume_at and not cov.get("resumed"): errs.append("resume: never resumed")
        if cov.get("skipProblems"): errs.append(f"tutorial: Skip not reachable {cov['skipProblems'][:3]}")
        if cov.get("coachProblems"): errs.append(f"tutorial coach: {cov['coachProblems'][:4]}")
        if a.dialogs and len(cov.get("dialogs", [])) < 4: errs.append(f"dialogs: only {cov.get('dialogs')} opened")
        if a.force_freeze and not cov["freezeSeen"]: errs.append("force-freeze: no freeze popup seen")
        probe = summarize(pg.evaluate("window.__probe"))
        out = {"seconds": round(time.time() - t0, 1), "minutes": round((time.time() - t0) / 60, 2), "length": info["length"], "phase": info["phase"], "round": info["round"], "result": info["result"],
               "layoutClass": pg.evaluate("document.documentElement.className"), "humanTurns": turns, "endTurnClicks": ends, "passCards": passes, "probe": probe,
               "coverage": {"supports(log)": supports, **{k: (sorted(x for x in v if x) if isinstance(v, set) else v) for k, v in cov.items()}},
               "studio": pg.evaluate("window.__studio"), "errors": errs}
        print(json.dumps(out, indent=1))
        b.close()
main()
