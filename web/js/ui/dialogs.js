// Modals: the card you were dealt, challenges, and what you do for a neighbor (help, listen, get-togethers, bring back).
// Support actions show cost → effect before you choose and their thanks after, Listen goes pick by
// pick (talk.js), get-togethers can be paid for by the host, and every number comes from the engine at render time.
import { el, icon, fxChips, charSrc, hearts, ROLE, cardType, CARD_LABEL, plural } from "./dom.js";
import { openModal } from "./modal.js";
import { audio } from "./audio.js";
import { RULES, CHALLENGES, CONDITIONS, ACTIVITIES, COMMUNITY, SUPPORT, SUPPORT_ORDER, RES_NAME, resName } from "../engine/rules.js";
import { shortfall, needsFor, isGrieving, moodOf, reviveShare, bondOf, legalActions, sinkDue, isDrained, roundsOf, salaryOf } from "../engine/state.js";
import { fillName } from "../engine/listen.js";
import { amounts, list, chapterOf } from "./text.js";
import { shortText } from "./stage.js";

const MOT = RES_NAME.ability;
const ok = (m, label = "OK", v = true) => el("button", { class: "btn primary", onclick: () => { audio.play("click"); m.close(v); } }, label);
const costChips = (cost = {}, gain = {}) => { const d = {}; for (const [k, v] of Object.entries(cost)) d[k] = -v; for (const [k, v] of Object.entries(gain)) d[k] = (d[k] || 0) + v; return fxChips(d); };
export const SUPPORT_ICON = { meal: "meal", groceries: "cart", bill: "bill", ride: "bus", fix: "wrench", gift: "gift" };

export function showCard(seat, card, applied, notes = [], { you = true } = {}) {
  audio.play("card");
  const ty = cardType(card);
  const mood = ty === "positive" ? "happy" : ty === "negative" ? (card.grief ? "sad" : "worried") : ty === "mixed" ? "neutral" : "neutral";
  const chips = fxChips(applied || {});
  if (card.salary) chips.push(el("span", { class: "fxc good" }, icon("money"), `Salary +${card.salary}`));
  const lines = [];
  const who = you ? "You are" : `${seat.name} is`;
  if (card.grief) lines.push(`${who} grieving: −${RULES.grief.abilityPerRound} ${MOT} a round for ${RULES.grief.rounds} rounds. A neighbor who sits and listens can lift it.`);
  if (card.condition) { const c = CONDITIONS[card.condition]; lines.push(`${c.tag}: −1 Health a round for ${c.rounds} rounds. A neighbor can end it with "Pay a bill" (${RULES.medicine.money} Money).`); }
  if (card.laidOff) lines.push(`No salary for ${RULES.laidOffRounds} rounds.`);
  if (card.addSink) lines.push(`New cost: ${card.addSink.label}, ${card.addSink.amount} Money a round${card.addSink.left ? ` for ${card.addSink.left} rounds` : ` until someone fixes it ("Fix it")`}.`);
  if (card.dropSink) lines.push((notes || []).find((n) => n.startsWith("no ")) ? `${cap((notes || []).find((n) => n.startsWith("no ")))}.` : "One of your costs is off for a while.");
  if (card.meditationCost) lines.push(`Meditation now costs ${card.meditationCost} Time.`);
  const m = openModal([
    el("div", { class: "cardv" }, el("img", { src: charSrc(seat.animal, mood), alt: "" }),
      el("div", { class: "body" }, el("span", { class: `kind ${ty}` }, you ? `Your event card · ${CARD_LABEL[ty]}` : CARD_LABEL[ty]),
        el("h2", {}, card.title), el("p", {}, card.text), chips.length ? el("div", { class: "chips" }, ...chips) : null,
        lines.length ? el("ul", { class: "notes" }, ...lines.map((l) => el("li", {}, l))) : null)),
    el("div", { class: "foot" }, null)], { cls: `flip evcard t-${ty}` });
  m.box.querySelector(".foot").append(ok(m));
  return m.done;
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function showChallenge(ev, state) {
  audio.play("dice");
  const ch = CHALLENGES[ev.id];
  const total = state.challengesTotal ?? (state.challengeRounds || RULES.challengeRounds).length;
  const sink = state.seats.map((s) => (s.sinks || []).find((k) => k.id === "challenge")).find(Boolean);
  const extra = [];
  if (sink) extra.push(`${sink.label}: ${sink.amount} Money a round, for everyone`);
  if (ch.needsExtra.ability) extra.push(`${ch.needsExtra.ability} more ${MOT} a round`);
  const last = ev.n >= total;
  const m = openModal([
    el("div", { class: "storm-head" }, icon("snow"), el("div", {}, el("span", { class: "kind negative" }, `Challenge ${ev.n} of ${total}`), el("h2", {}, ch.title))),
    el("p", {}, ch.line),
    el("p", { class: "sub" }, "It hits everyone:"), el("div", { class: "chips" }, ...fxChips(ch.hit)),
    el("p", { class: "sub" }, `For the next ${RULES.challengeLength} rounds: ${extra.join(", ") || "harder days"}. Look around: who will come up short?`),
    el("p", { class: "sub" }, last ? "This is the last one. Get all four neighbors through it and the town makes it to spring." : "When it passes, everyone recovers a little."),
    el("div", { class: "foot" }, null)], { cls: "challenge" });
  m.box.querySelector(".foot").append(ok(m, "Hold on"));
  return m.done;
}
export function showRecover(id, state) {
  audio.play("confirm");
  const m = openModal([
    el("span", { class: "kind positive" }, "The town made it"), el("h2", {}, `The ${CHALLENGES[id].title} passed`),
    el("div", { class: "castrow" }, ...state.seats.filter((s) => !s.frozen).map((s) => el("img", { src: charSrc(s.animal, "happy"), alt: "" }))),
    el("p", {}, "Roads open. Everyone catches their breath."), el("div", { class: "chips" }, ...fxChips(RULES.recover)),
    el("div", { class: "foot" }, null)]);
  m.box.querySelector(".foot").append(ok(m, "Onward"));
  return m.done;
}
export function showFreeze(state, seat, viewer) {
  audio.play("error");
  const you = seat.idx === viewer && state.seats.filter((s) => s.human).length === 1;
  const over = state.phase === "over";
  const how = `by giving half their Health and half their ${MOT} (and ${RULES.revive.time} Time)`;
  const m = openModal([
    el("div", { class: "cardv" }, el("img", { src: charSrc(seat.animal, "frozen"), alt: "" }),
      el("div", { class: "body" }, el("span", { class: "kind negative" }, "0 Health"), el("h2", {}, you ? "You froze" : `${seat.name} froze`),
        el("p", {}, over ? (you ? "Nobody can bring you back." : `Nobody can bring ${seat.name} back.`) : you ? `A neighbor can bring you back ${how}. Each of them gets one turn to do it.` : `Each neighbor gets one turn to bring ${seat.name} back, ${how}. If nobody does, the winter ends here.`))),
    el("div", { class: "foot" }, null)], { cls: "freeze" });
  m.box.querySelector(".foot").append(ok(m));
  return m.done;
}
// backstory chapters (Long games): everyone reads them, it is how neighbors come to understand each other. All chapters that
// open in the same moment share one popup.
export function showBackstory(state, evs, viewer) {
  const list = (Array.isArray(evs) ? evs : [evs]).map((ev) => ({ ev, s: state.seats[ev.seat], c: chapterOf(state.seats[ev.seat].archetype, ev.id) })).filter((x) => x.c);
  if (!list.length) return Promise.resolve();
  audio.play("ask", .35);
  const solo = state.seats.filter((x) => x.human).length === 1;
  const block = ({ ev, s, c }) => el("div", { class: "cardv story1" }, el("img", { src: charSrc(s.animal, "neutral"), alt: "" }),
    el("div", { class: "body" }, el("span", { class: "kind" }, `${ev.seat === viewer && solo ? "Your story" : `${s.name}'s story`} · chapter ${c.chapter}`), el("h2", {}, c.title),
      el("p", {}, fillName(c.text, s.name)),
      c.effect?.addSink ? el("p", { class: "sub" }, `New cost: ${c.effect.addSink.label}, ${c.effect.addSink.amount} Money a round${c.effect.addSink.left ? ` for ${c.effect.addSink.left} rounds` : ""}.`) : null,
      c.effect?.fx ? el("div", { class: "chips" }, ...fxChips(c.effect.fx)) : null));
  const m = openModal([...list.map(block), el("div", { class: "foot" }, null)], { cls: "story", wide: list.length > 1 });
  m.box.querySelector(".foot").append(ok(m, "Go on"));
  return m.done;
}

// ---- a neighbor at a glance ----
export function statusOf(state, s) {
  if (s.frozen) return ["Frozen", "bad"];
  const sf = shortfall(state, s);
  if (Object.keys(sf).length) return [`Short ${shortText(sf)}`, "bad"];
  if (isGrieving(s)) return ["Grieving", ""];
  if (s.condition) return [CONDITIONS[s.condition.id].tag, ""];
  return ["Doing all right", ""];
}
export function sinkList(state, s, { cls = "sinks" } = {}) {
  const items = (s.sinks || []).filter((k) => k.amount > 0 || k.cond).map((k) => {
    const due = sinkDue(k);
    const st = k.off > 0 ? "off" : k.covered > 0 && due === 0 ? "paid" : "";
    return el("span", { class: `sink ${st} ${k.src === "challenge" ? "ch" : ""}`, title: st === "off" ? "off for now" : st === "paid" ? "paid by a neighbor this round" : "" }, `${k.label} ${st === "paid" ? "paid" : k.cond && !k.amount ? "bill" : due}`);
  });
  return el("span", { class: cls }, ...items);
}
function neighborRow(state, list, selected, onPick) {
  const row = el("div", { class: "nbrs" });
  for (const s of list) {
    const [txt, cls] = statusOf(state, s);
    const b = el("button", { class: `nbr ${s.idx === selected ? "on" : ""}`, "data-seat": s.idx }, el("img", { src: charSrc(s.animal, moodOf(state, s)), alt: "" }), el("b", {}, s.name), el("small", { class: cls }, txt));
    b.onclick = () => { audio.play("click"); onPick(s.idx); };
    row.append(b);
  }
  return row;
}

// ---- support: help with what their money goes to ----
// What one support action would do, as chips and lines, from the engine's plan and rules (nothing hard-coded).
export function supportEffect(state, giver, kind, plan) {
  const S = SUPPORT[kind]; const to = state.seats[plan.to]; const self = plan.to === giver.idx;
  const sink = plan.sink ? (to.sinks || []).find((k) => k.id === plan.sink) : null;
  const them = {}; const lines = [];
  if (plan.cond) { lines.push(`an end to ${self ? "your" : "their"} ${CONDITIONS[plan.cond]?.tag.toLowerCase() || "illness"} and its bill`); them.health = RULES.medicine.health; }
  else if (S.removes && sink) lines.push(`"${sink.label}" gone for good`);
  else if (plan.pay && sink) lines.push(`${plan.pay} Money toward ${self ? "your" : "their"} ${sink.label} this round`);
  let mot = S.motivation || 0; const drained = mot > 0 && isDrained(state, giver);
  if (drained) mot = Math.floor(mot * (RULES.drained?.give ?? 1));
  if (mot) them.ability = mot;
  if (S.time) them.time = S.time;
  const you = {}; if (plan.cost.money) you.money = -plan.cost.money; if (plan.cost.time) you.time = -plan.cost.time;
  if (S.giverMotivation && !self) you.ability = (you.ability || 0) + S.giverMotivation;
  return { them, you, lines, drained, bond: self ? 0 : S.bond || 0 };
}
export function supportDialog(state, seat, { to = null, lockTo = false } = {}) {
  const legal = legalActions(state, seat.idx);
  const entries = Object.fromEntries(SUPPORT_ORDER.map((k) => [k, legal.find((l) => l.type === "support" && l.kind === k)]));
  const others = state.seats.filter((s) => s !== seat && !s.frozen);
  if (!others.length && !entries.fix?.plans?.[seat.idx]) return Promise.resolve(null);
  const helpable = (s) => SUPPORT_ORDER.some((k) => entries[k]?.ok && entries[k].plans[s.idx]);
  const need = (s) => (shortfall(state, s).money ? 4 : 0) + (s.condition ? 3 : 0) + ((s.sinks || []).some((k) => k.kind === "repair") ? 1 : 0) + (helpable(s) ? 1 : 0);
  let target = to ?? ([...others].sort((a, b) => need(b) - need(a))[0] || seat).idx;
  const body = el("div", { class: "supbody" });
  const m = openModal([el("h2", {}, "Help a neighbor"), el("p", { class: "sub" }, "See what their money goes to, and help with that. You pay from your own Money and Time."), body], { wide: true, cls: "support", dismiss: true });
  const render = () => {
    const t = state.seats[target]; const self = t === seat; const n = needsFor(state, t); const sf = shortfall(state, t);
    body.innerHTML = "";
    if (!lockTo) body.append(neighborRow(state, others, target, (i) => { target = i; render(); }));
    body.append(el("div", { class: "tpanel" },
      el("div", {}, el("b", {}, self ? "Your costs" : `${t.name}'s money goes to`), " ", sinkList(state, t), el("span", { class: "tot" }, ` = ${n.money} Money this round`)),
      el("div", { class: sf.money ? "bad" : "muted" }, self ? "" : `${t.name} has ${t.res.money} Money${sf.money ? `: short ${sf.money} for this round` : ""}${t.res.ability < n.ability ? ` · ${MOT} ${t.res.ability} of ${n.ability} needed` : ""}${t.condition ? ` · ${CONDITIONS[t.condition.id].tag}` : ""}`),
      !self && bondOf(state, seat.idx, t.idx) > 0 ? hearts(bondOf(state, seat.idx, t.idx)) : null));
    const grid = el("div", { class: "scards" });
    for (const k of SUPPORT_ORDER) {
      const S = SUPPORT[k]; const e = entries[k]; const plan = e?.ok ? e.plans[t.idx] : null;
      if (self && !S.self) continue;
      let card;
      if (plan) {
        const fx = supportEffect(state, seat, k, plan);
        card = el("button", { class: "scard", "data-kind": k },
          el("div", { class: "sh" }, icon(SUPPORT_ICON[k]), el("b", {}, S.title)),
          el("div", { class: "row2" }, el("span", { class: "lab" }, "You"), ...(Object.keys(fx.you).length ? fxChips(fx.you) : [el("span", { class: "muted" }, "nothing")])),
          el("div", { class: "row2" }, el("span", { class: "lab" }, self ? "You get" : `${t.name} gets`), ...fx.lines.map((l) => el("span", { class: "eff" }, l)), ...fxChips(fx.them), fx.bond ? el("span", { class: "eff" }, "+1 closeness heart") : null),
          fx.drained ? el("small", { class: "bad" }, `You are drained: ${MOT} you give is halved.`) : null);
        card.onclick = () => { audio.play("confirm"); m.close({ type: "support", kind: k, to: t.idx }); };
      } else {
        const why = e?.ok ? (supportWhy(state, seat, k, t) || "Not for them right now.") : (e?.why || "Not right now.");
        card = el("button", { class: "scard", "data-kind": k, disabled: true }, el("div", { class: "sh" }, icon(SUPPORT_ICON[k]), el("b", {}, S.title)), el("small", {}, S.text), el("span", { class: "why" }, why));
      }
      grid.append(card);
    }
    body.append(grid);
    body.append(el("p", { class: "sub" }, self ? "" : "How help lands depends on who they are. Watch how they take it."));
    body.append(el("div", { class: "foot" }, el("button", { class: "btn ghost", onclick: () => m.close(null) }, "Back")));
  };
  render();
  return m.done;
}
function supportWhy(state, seat, kind, t) {
  const S = SUPPORT[kind];
  if (S.needsSink) return `${t.name} has nothing to pay there this round.`;
  return null;
}

// ---- listen: pick who, then the talk itself runs in talk.js ----
export function listenPicker(state, seat, { to = null } = {}) {
  const others = state.seats.filter((s) => s !== seat && !s.frozen);
  if (!others.length) return Promise.resolve(null);
  let target = to ?? (others.find((s) => isGrieving(s)) || [...others].sort((a, b) => a.res.ability - b.res.ability)[0]).idx;
  const body = el("div", { class: "supbody" });
  const m = openModal([el("h2", {}, "Listen"), body], { wide: true, dismiss: true, cls: "listenpick" });
  const render = () => {
    const t = state.seats[target];
    body.innerHTML = "";
    body.append(el("p", { class: "sub" }, `Sit down with a neighbor: three things they say, three answers from you. It costs ${RULES.listen.listener.time} Time and gives them ${MOT}. It can lift grief.`));
    body.append(neighborRow(state, others, target, (i) => { target = i; render(); }));
    body.append(el("div", { class: "foot" }, el("button", { class: "btn ghost", onclick: () => m.close(null) }, "Back"),
      el("button", { class: "btn primary", id: "listen-go", onclick: () => { audio.play("click"); m.close({ type: "talk", to: target }); } }, `Sit with ${t.name}`)));
  };
  render();
  return m.done;
}

// ---- activities ----
export function activityDialog(state, seat, { limit = null } = {}) {
  const legal = legalActions(state, seat.idx);
  const m = openModal([el("h2", {}, "Activities")], { wide: true, dismiss: true, cls: "activities" });
  const card = (type, c, li, extra, act) => {
    const b = el("button", { class: "acard", "data-card": c.id, disabled: !li?.ok || (limit && !limit.includes(type)) }, el("b", {}, c.title), el("small", {}, c.text), el("div", { class: "chips" }, ...costChips(c.cost, c.gain), c.salary ? el("span", { class: "fxc good" }, icon("money"), `Salary +${c.salary}`) : null), extra, li && !li.ok ? el("span", { class: "why" }, li.why) : null);
    b.onclick = () => { audio.play("confirm"); m.close(act ? act() : { type, card: c.id }); };
    return b;
  };
  const together = Object.values(COMMUNITY).map((c) => {
    const li = legal.find((l) => l.type === "community" && l.card === c.id);
    if (!li?.ok) return card("community", c, li, null);
    let pay = !li.guests.length && !!li.hostPays;   // nobody can come unless you pay: paying is the only way
    const names = (ids) => list(ids.map((g) => state.seats[g].name));
    const info = el("span", { class: "guests" });
    const sync = () => { info.textContent = pay && li.hostPays ? `${names(li.hostPays.guests)} come${li.hostPays.guests.length === 1 ? "s" : ""}, you pay ${li.hostPays.cost} more Money` : li.guests.length ? `${names(li.guests)} can come` : "Nobody can afford it"; };
    let toggle = null;
    if (li.hostPays) {
      const cb = el("input", { type: "checkbox", class: "hostpay" }); cb.checked = pay; cb.disabled = !li.guests.length;
      cb.onchange = () => { pay = cb.checked; sync(); };
      toggle = el("label", { class: "chk small hostpay-l" }, cb, `I'll pay for those who can't afford it (${li.hostPays.cost} more Money)`);
    }
    sync();
    const b = card("community", c, li, info, () => ({ type: "community", card: c.id, hostPays: pay && !!li.hostPays }));
    return toggle ? el("div", { class: "awrap" }, b, toggle) : b;
  });
  m.box.append(
    el("h3", {}, icon("people"), " Together"),
    el("p", { class: "sub" }, "You host. Every neighbor who has the Time and can pay their share without going short this round comes, pays the same and gains the same. Each guest grows closer to you. You can pay for the ones who can't afford it."),
    el("div", { class: "acts" }, ...together),
    el("h3", {}, "On your own"),
    el("div", { class: "acts" }, ...Object.values(ACTIVITIES).map((a) => card("activity", a, legal.find((l) => l.type === "activity" && l.card === a.id), null))),
    el("div", { class: "foot" }, el("button", { class: "btn ghost", onclick: () => m.close(null) }, "Back")));
  return m.done;
}

export function reviveDialog(state, seat, toIdx) {
  const t = state.seats[toIdx]; const share = reviveShare(seat);
  const m = openModal([
    el("div", { class: "cardv" }, el("img", { src: charSrc(t.animal, "frozen"), alt: "" }),
      el("div", { class: "body" }, el("h2", {}, `Bring ${t.name} back`), el("p", {}, `You give half your Health and half your ${MOT}, and it takes ${RULES.revive.time} Time. You can do this once a winter, and ${t.name} can only be brought back once.`),
        el("p", { class: "sub" }, `${t.name} gets:`), el("div", { class: "chips" }, ...fxChips(share)),
        el("p", { class: "sub" }, "You pay:"), el("div", { class: "chips" }, ...fxChips({ health: -share.health, ability: -share.ability, time: -RULES.revive.time })))),
    el("div", { class: "foot" }, el("button", { class: "btn ghost", onclick: () => m.close(null) }, "Back"), el("button", { class: "btn primary", onclick: () => { audio.play("confirm"); m.close({ type: "revive", to: toIdx }); } }, `Bring ${t.name} back`))]);
  return m.done;
}

// Tapping a neighbor on the stage: who they are right now, and what you can do for them.
export async function neighborMenu(state, seat, toIdx, { limit = null } = {}) {
  const t = state.seats[toIdx]; const legal = legalActions(state, seat.idx);
  const allowed = (type) => !limit || limit.includes(type);
  const [txt, cls] = statusOf(state, t);
  const canHelp = legal.some((l) => l.type === "support" && l.ok && l.plans[toIdx]);
  const m = openModal([
    el("div", { class: "cardv" }, el("img", { src: charSrc(t.animal, moodOf(state, t)), alt: "" }),
      el("div", { class: "body" }, el("h2", {}, t.name), el("p", { class: "sub" }, ROLE[t.archetype]), el("p", { class: cls }, txt),
        el("div", {}, el("b", {}, "Money goes to: "), sinkList(state, t)),
        el("div", { class: "chips" }, ...["health", "time", "money", "ability"].map((k) => el("span", { class: "fxc" }, icon(k), `${t.res[k]}`))),
        bondOf(state, seat.idx, t.idx) > 0 ? hearts(bondOf(state, seat.idx, t.idx)) : null)),
    el("div", { class: "foot" }, null)], { dismiss: true, cls: "nmenu" });
  const foot = m.box.querySelector(".foot");
  const add = (label, type, li, cls2 = "") => foot.append(el("button", { class: `btn ${cls2}`, "data-do": type, disabled: !li?.ok || !allowed(type), title: li && !li.ok ? li.why : "", onclick: () => { audio.play("click"); m.close(type); } }, label));
  foot.append(el("button", { class: "btn ghost", onclick: () => m.close(null) }, "Back"));
  if (t.frozen) add("Bring back", "revive", legal.find((l) => l.type === "revive" && l.to === toIdx), "primary");
  else if (seat.actionsLeft > 0 && !seat.ended) {
    add("Listen", "listen", legal.find((l) => l.type === "listen"), isGrieving(t) ? "primary" : "");
    add("Help", "support", { ok: canHelp, why: "Nothing you can pay for them right now." }, Object.keys(shortfall(state, t)).length || t.condition ? "primary" : "");
  }
  const type = await m.done;
  if (!type) return null;
  if (type === "revive") return reviveDialog(state, seat, toIdx);
  if (type === "listen") return { type: "talk", to: toIdx };
  return supportDialog(state, seat, { to: toIdx, lockTo: true });
}

export function passScreen(seat) {
  document.body.classList.add("passing");
  const m = openModal([el("h2", {}, `${seat.name}, you're up`), el("img", { src: charSrc(seat.animal, "neutral"), alt: "" }), el("p", {}, "Pass the screen over."), el("div", { class: "foot" }, null)], { cls: "pass" });
  m.box.querySelector(".foot").append(ok(m, "I'm here"));
  return m.done.then((v) => { document.body.classList.remove("passing"); return v; });
}

export function rulesContent(state = null) {
  const r = RULES;
  const R = state ? roundsOf(state) : r.rounds;
  const chs = state?.challengeRounds || r.challengeRounds;
  const total = chs.length;
  return el("div", { class: "rules" },
    el("p", {}, `Four neighbors, one winter of ${R} rounds. The town wins together if everyone is still standing when the ${total === 1 ? "Challenge" : `${total === 2 ? "second" : "third"} Challenge`} ends.`),
    el("h3", {}, "Your turn"), el("p", {}, `Your turn opens with your Event card, dealt for free. Then do ${r.actionsPerTurn} things, or press End turn early. Players go first, then the other neighbors.`),
    el("ul", {},
      el("li", {}, el("b", {}, "Help. "), "Every neighbor's money goes somewhere: rent, groceries, a bus pass, a doctor's bill, a broken furnace. Treat them to a meal, buy groceries, pay a bill, cover a ride, fix the broken thing, or give a gift. The card shows what you pay and what they get before you choose."),
      el("li", {}, el("b", {}, "Listen. "), `Sit with a neighbor for ${r.listen.listener.time} Time: three things they say, three answers. If at least two of your answers fit the moment, the talk lands: they gain ${r.listen.talker.ability} ${MOT} (${r.listen.talker.ability + r.listen.closeBonus} between close neighbors) and grief lifts. If not, they still gain 1.`),
      el("li", {}, el("b", {}, "Rest. "), `+${r.rest.gain.time} Time, +${r.rest.gain.ability} ${MOT}, +${r.rest.gain.health} Health. Takes one action; then you cannot rest again for ${r.rest.cooldown} turns.`),
      el("li", {}, el("b", {}, "Meditate. "), `${r.meditation.time} Time for +${r.meditation.health} Health.`),
      el("li", {}, el("b", {}, "Activities. "), "Host a get-together for the street (you can pay for guests who can't afford it), or do something on your own.")),
    el("h3", {}, "Every round"),
    el("p", {}, `When everyone has had a turn, everyone pays their round's costs: the Money items on their strip and ${r.needs.ability} ${MOT}. Each unit you can't pay costs 1 Health. Salaries and +${r.timePerTurn || 0} Time arrive when each round starts.`),
    el("p", {}, el("b", {}, `${MOT}`), ` is your drive to get through the day. Talks, meals, gifts, get-togethers and Rest refill it; grief drains it. Below the round's ${MOT} cost you are `, el("b", {}, "drained"), `: the ${MOT} you give others through talks and help is halved.`),
    el("h3", {}, "People"),
    el("p", {}, `Helping, listening well and getting together fill the hearts between two neighbors. At ${r.bond.close} hearts you are close: when one of you comes up short at the end of a round, the other covers a unit from what they can spare.`),
    el("h3", {}, "Hard times"),
    el("ul", {},
      el("li", {}, el("b", {}, "Grief "), `costs ${r.grief.abilityPerRound} ${MOT} a round for ${r.grief.rounds} rounds, or until someone listens.`),
      el("li", {}, el("b", {}, "Flu, a broken leg, poor eyesight "), `cost 1 Health a round until they pass, or until a neighbor pays the doctor's bill (${r.medicine.money} Money).`),
      el("li", {}, el("b", {}, "Challenges "), `arrive in round${chs.length > 1 ? "s" : ""} ${chs.join(", ")}. Each hits everyone and makes ${r.challengeLength} rounds cost more. When one passes, everyone recovers.`),
      el("li", {}, el("b", {}, "Freezing. "), `At 0 Health you freeze. Each neighbor gets one turn to bring you back by giving half their Health and ${MOT} (one action, ${r.revive.time} Time). If nobody does, the winter ends.`)),
    el("h3", {}, "Speed"),
    el("p", {}, "The neighbors' turns play by themselves, one small panel each. Fast is quicker. Tap a panel to skip ahead. Popups that matter (your card, a freeze, a talk with you, a challenge) always wait for you, and everything is in the log."));
}
export function rulesDialog(state = null) {
  const m = openModal([el("h2", {}, "How FrostTown works"), rulesContent(state), el("div", { class: "foot" }, null)], { wide: true, dismiss: true });
  m.box.querySelector(".foot").append(ok(m, "Close"));
  return m.done;
}
export { amounts, plural, salaryOf, resName };
