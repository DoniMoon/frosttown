// FrostTown concept and card reference. Everything numeric and every line of game text is read from the engine
// modules, so this page stays in step with the rules and the text without edits.
import * as R from "../js/engine/rules.js";
import * as C from "../js/engine/cards.js";
import * as L from "../js/engine/listen.js";
import * as CH from "../js/engine/chatter.js";
import * as SL from "../js/engine/support_lines.js";
import * as B from "../js/engine/backstory.js";

const RULES = R.RULES;
const LABEL = R.RES_NAME || { time: "Time", money: "Money", ability: "Motivation", health: "Health" };
const cap = (s) => String(s).replace(/^./, (c) => c.toUpperCase());
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const lab = (k) => LABEL[k] || cap(k);
const sg = (n) => (n > 0 ? "+" + n : n < 0 ? "−" + Math.abs(n) : "0");
const tone = (n) => (n === 0 ? "flat" : n > 0 ? "good" : "bad");
const chip = (t, c = "flat") => `<span class="chip ${c}">${esc(t)}</span>`;
const fxChips = (fx) => Object.entries(fx || {}).filter(([, v]) => typeof v === "number" && v !== 0).map(([k, v]) => chip(`${sg(v)} ${lab(k)}`, tone(v))).join("");
const fxText = (fx) => Object.entries(fx || {}).filter(([, v]) => typeof v === "number" && v !== 0).map(([k, v]) => `${sg(v)} ${lab(k)}`).join(", ") || "none";
const costText = (fx) => Object.entries(fx || {}).filter(([, v]) => v).map(([k, v]) => `${v} ${lab(k)}`).join(", ") || "free";
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const ARCH = R.ARCHETYPE_ORDER.map((id) => R.ARCHETYPES[id]);
const archName = (id) => (R.ARCHETYPES[id] ? R.ARCHETYPES[id].name.replace(/^The /, "") : cap(id));
const firstName = (id) => (R.NAMES && R.NAMES[id] ? R.NAMES[id][0] : "They");
const fillAs = (txt, id) => (L.fillName ? L.fillName(txt, firstName(id)) : txt);
const actions = RULES.actionsPerTurn ?? 2;
const chLen = RULES.challengeLength || 3;
const needs = RULES.needs || {};
const COND_BY_ID = R.CONDITIONS || {};
const LENGTHS = (R.LENGTH_ORDER || Object.keys(R.LENGTHS || {})).map((id) => R.LENGTHS[id]).filter(Boolean);
const SINKS = (R.SINKS && R.SINKS[RULES.sinkProfile || "flat"]) || {};
const SUPPORT = R.SUPPORT || {};
const SUPPORT_ORDER = R.SUPPORT_ORDER || Object.keys(SUPPORT);
const sinkTotal = (list) => (list || []).reduce((a, k) => a + (k.amount || 0), 0);

function section(id, title, body) { return `<section id="${id}"><h2>${title}</h2>${body}</section>`; }

// ---------- cards ----------
const TYPE_LABEL = { positive: "Positive", negative: "Negative", mixed: "Mixed", neutral: "Neutral" };
const KNOWN = new Set(["id", "kind", "type", "title", "fx", "text", "salary", "grief", "laidOff", "condition", "meditationCost", "arche", "addSink", "dropSink", "draft"]);
function cardHtml(c) {
  const type = c.type || ({ fortunate: "positive", unfortunate: "negative" }[c.kind] || "neutral");
  const chips = [fxChips(c.fx)];
  if (typeof c.salary === "number" && c.salary) chips.push(chip(`${sg(c.salary)} Salary`, c.salary > 0 ? "good" : "bad"));
  if (c.grief) chips.push(chip(`Grief: −${RULES.grief?.abilityPerRound ?? 2} ${lab("ability")} a round for ${RULES.grief?.rounds ?? 3} rounds, or until someone listens`, "bad"));
  if (c.laidOff) chips.push(chip(`No salary for ${RULES.laidOffRounds ?? 3} rounds`, "bad"));
  if (c.condition) chips.push(chip(`Condition: ${(COND_BY_ID[c.condition] || {}).tag || c.condition}`, "bad"));
  if (c.meditationCost) chips.push(chip(`Meditation costs ${c.meditationCost} Time`, "bad"));
  if (c.addSink) { const k = c.addSink; chips.push(chip(`New cost: ${k.label} ${k.amount} a round${k.left ? ` for ${k.left} rounds` : k.kind === "repair" ? " until fixed" : ""}`, "bad")); }
  if (c.dropSink) chips.push(chip(`No ${c.dropSink.kinds.join(" / ")} cost for ${c.dropSink.rounds} rounds`, "good"));
  for (const [k, v] of Object.entries(c)) if (!KNOWN.has(k) && v != null && typeof v !== "object") chips.push(chip(`${k}: ${v}`));
  return `<div class="box card ${esc(type)}"><div class="kind ${esc(type)}">${esc(TYPE_LABEL[type] || type)}</div><h4>${esc(c.title)}</h4><p>${esc(c.text)}</p><div class="fx">${chips.join("") || chip("No effect")}</div></div>`;
}

// ---------- sections ----------
function intent() {
  return `<div class="hero"><h1>FrostTown</h1><p class="lede">A cooperative, turn-based winter in a small town of four animal neighbors. You play one of them. Get through the hard stretches of weather together, and find out how much a little help is worth when it is the right help.</p>
  <p><a class="btn primary" href="../">Play</a></p></div>` + section("intent", "Design intent", `
  <p>The team's goal is to help players become <strong>more willing to help people going through a hard time, especially grief</strong>, and to practise methods that work in real life.</p>
  <div class="message">A little help at the right moment is cheap for you and decisive for them.</div>
  <h3>How the design carries it</h3>
  <ul>
    <li><strong>Embedded design.</strong> Heavy content (divorce, being laid off, a pet dying) sits inside a light, funny town of animals, so players meet it without bracing against it.</li>
    <li><strong>Distancing.</strong> The characters are animals in a made-up town. It is easier to see what a neighbor needs when it is not you or someone you know.</li>
    <li><strong>Help with a purpose.</strong> You never hand over raw Money. You see what a neighbor's money goes to (rent, groceries, prescriptions, a broken furnace) and help with that: a meal, the groceries, a bill, a ride, a repair, a gift.</li>
    <li><strong>Seeing both sides.</strong> The end-of-winter album shows what you received and what you gave, side by side.</li>
  </ul>
  <h3>Methods you do, not read</h3>
  <p><strong>Validate, Listen, Reframe</strong> are the three steps of a talk with a neighbor in a hard moment. At each step you choose what to say. Every option is something a kind person might say, and one of them fits the moment (the line the team marked as the good one). <strong>Meditation</strong> and <strong>Rest</strong> are the self-care actions.</p>`);
}

function lengths() {
  const row = (l) => `<tr><td><strong>${esc(l.title)}</strong></td><td>${l.rounds}</td><td>${l.challengeRounds.length}: ${l.challengeRounds.map((s) => `rounds ${s}–${s + chLen - 1}`).join(", ")}</td><td>${l.backstories ? "Yes" : "No"}</td></tr>`;
  const tl = (l) => `<p class="legend" style="margin-bottom:0">${esc(l.title)}</p><div class="timeline" title="Rounds in red are a Challenge Event">${Array.from({ length: l.rounds }, (_, i) => {
    const r = i + 1, ch = l.challengeRounds.some((s) => r >= s && r < s + chLen);
    return `<span class="${ch ? "ch" : ""}">${r}</span>`;
  }).join("")}</div>`;
  return section("lengths", "Game length", `<p>Pick a length when you set up the game (in an online room, the host picks). A first game defaults to Short. The last challenge always takes the last ${chLen} rounds; when it ends, the winter is over. Leaderboards and achievements are kept per length.</p>
  <div class="tw"><table><thead><tr><th>Length</th><th>Rounds</th><th>Challenges</th><th>Backstories</th></tr></thead><tbody>${LENGTHS.map(row).join("")}</tbody></table></div>
  ${LENGTHS.map(tl).join("")}
  <p><strong>Short</strong> shows the core: help, talk, read people, survive one hard stretch. <strong>Long</strong> adds each neighbor's backstory, told a chapter at a time (see <a href="#backstories">Backstories</a>).</p>`);
}

function round() {
  return section("round", "How a round works", `
  <ol class="flow">
    <li><strong>Salary and Time.</strong> Everyone alive collects their salary${RULES.timePerTurn ? ` and +${RULES.timePerTurn} Time` : ""} at the start of every round.${R.LENGTHS?.long?.backstories ? " In a Long game, a backstory chapter may open now." : ""}</li>
    <li><strong>Your phase.</strong> Every human player acts <em>at the same time</em>: first the Event card dealt to you for free, then <strong>${plural(actions, "action")}</strong>, then End turn (you may end early). On a shared screen, humans take turns with a pass card.</li>
    <li><strong>Neighbors' phase.</strong> The neighbors run by the game take their turns: their Event card, then ${plural(actions, "action")} each. Their turns are shown as one short summary each; you can speed them up or skip.</li>
    <li><strong>Round cost.</strong> Everyone pays their <strong>money costs</strong> (the list on their card, minus what neighbors covered this round) and <strong>${needs.ability ?? 5} ${lab("ability")}</strong>. Each unit nobody can pay costs 1 Health. Close neighbors cover a missing unit for each other. Time is never a round cost.</li>
  </ol>
  ${byHumansText()}`);
}

function byHumansText() {
  const bh = RULES.byHumans; if (!bh) return "";
  const fx = (o) => Object.entries(o || {}).map(([k, v]) => `${v > 0 ? "+" : "−"}${Math.abs(v)} ${lab(k)}`).join(" ");
  const rows = Object.entries(bh).map(([n, r]) => `<tr><td>${n} players</td><td>${[
    r.needs ? `round cost ${fx(r.needs)}` : "", r.recover ? `recovery after a challenge ${fx(r.recover)}` : "",
    r.listenBonus ? `a talk that lands gives +${r.listenBonus} more ${lab("ability")} to the one listened to` : "",
    r.listenerBonus ? `+${r.listenerBonus} to the listener` : "", r.cover ? `close neighbors cover ${r.cover} units` : "",
  ].filter(Boolean).join(", ")}</td></tr>`).join("");
  return `<p><strong>Table size.</strong> With more human players the town is harder to hold together, so a few rules ease with the number of people:</p>
  <div class="tw"><table><thead><tr><th>Humans</th><th>Change</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function neighbors() {
  const names = R.NAMES || {};
  const cardsH = ARCH.map((a) => `<div class="box neighbor"><div class="pic"><img src="../assets/chars/${a.animal}_neutral.webp" alt="${esc(a.animal)}" loading="lazy"></div>
    <h3>${esc((names[a.id] || [a.name]).join(" / "))}</h3><div>${esc(cap(a.animal))}, ${esc(a.name)}</div><p class="muted">${esc(a.tagline)}</p>
    <div class="fx" style="justify-content:center">${R.RES.map((k) => chip(`${a.base[k]} ${lab(k)}`)).join("")}${chip(`Salary ${a.salary}`, a.salary ? "good" : "flat")}</div>
    <p class="legend" style="margin:.4rem 0 0">Money goes to: ${(SINKS[a.id] || []).map((k) => `${esc(k.label)} ${k.amount}`).join(", ")} (${sinkTotal(SINKS[a.id])} a round)</p>
    <div class="moods">${["happy", "worried", "sad", "frozen"].map((m) => `<figure><img src="../assets/chars/${a.animal}_${m}.webp" alt="${m}" loading="lazy">${m}</figure>`).join("")}</div></div>`).join("");
  return section("neighbors", "The four neighbors", `<p>Every seat is one of four neighbors. Humans take any seat; the rest are played by the game. A seat gets one of two names at random (both are shown), so the game's text never assumes a gender.</p>
  <div class="neighbors">${cardsH}</div>
  <h3>The four resources</h3>
  <ul>
    <li><strong>Time</strong>: what you spend on your own choices${RULES.timePerTurn ? ` (+${RULES.timePerTurn} every round, so you can always sit with someone)` : ""}. Never a round cost, and it cannot be given.</li>
    <li><strong>Money</strong>: pays your money costs every round, and pays for the help you give.</li>
    <li><strong>${lab("ability")}</strong>: your drive to get through the day. You pay ${needs.ability ?? 5} every round like rent; grief drains it; talks, meals, gifts, get-togethers and Rest refill it. When yours is below the round's ${lab("ability")} cost you are <em>drained</em>, and the ${lab("ability")} your talks and help give others is halved.</li>
    <li><strong>Health</strong>: every unpaid unit of Money or ${lab("ability")} at a round end costs 1 Health. At 0 you freeze.</li>
  </ul>`);
}

function support() {
  const kinds = [...new Set(Object.values(SINKS).flat().map((k) => k.kind))];
  const who = (kind) => SUPPORT_ORDER.filter((s) => (SUPPORT[s].kinds || []).includes(kind)).map((s) => SUPPORT[s].title);
  const kindRows = kinds.map((k) => `<tr><td>${esc(cap(k))}</td><td>${esc(Object.entries(SINKS).filter(([, l]) => l.some((x) => x.kind === k)).map(([a, l]) => `${archName(a)}: ${l.filter((x) => x.kind === k).map((x) => x.label).join(", ")}`).join("; "))}</td><td>${esc(who(k).join(", ") || "nobody: it is theirs to pay")}</td></tr>`).join("");
  const sRows = SUPPORT_ORDER.map((id) => { const s = SUPPORT[id]; const c = s.cost || {};
    const pay = [c.money === "covers" ? `the amount (up to ${s.max})` : c.money ? `${c.money} Money` : "", c.time ? `${c.time} Time` : ""].filter(Boolean).join(" + ");
    return `<tr><td><strong>${esc(s.title)}</strong></td><td>${esc(pay)}</td><td>${esc(s.text)}${s.motivation && !/Motivation/.test(s.text || "") ? ` +${s.motivation} ${lab("ability")} to them.` : ""}${s.giverMotivation ? ` +${s.giverMotivation} ${lab("ability")} to you.` : ""}</td></tr>`; }).join("");
  const chs = R.CHALLENGE_SINKS || {};
  return section("support", "Money costs and help", `<p>Every neighbor's card shows what their Money goes to each round. Their round Money cost is the sum of that list, so it differs per neighbor and changes with what happens: a broken furnace adds space heaters until somebody fixes it, a broken leg adds a physio bill, a challenge adds a cost for everyone.</p>
  <div class="tw"><table><thead><tr><th>Kind of cost</th><th>Who has it at the start</th><th>Help that pays it</th></tr></thead><tbody>${kindRows}
  ${kinds.includes("repair") ? "" : `<tr><td>Repair</td><td>From cards (Furnace Broke) and stories</td><td>${esc(who("repair").join(", "))}</td></tr>`}</tbody></table></div>
  <h3>Six kinds of help</h3>
  <p>You pay from your own Money and Time. Help makes a heart between you (see <a href="#bonds">Bonds</a>). Help always pays for something specific.</p>
  <div class="tw"><table><thead><tr><th>Help</th><th>You pay</th><th>What it does</th></tr></thead><tbody>${sRows}</tbody></table></div>
  <h3>How they say thanks</h3><p>Each neighbor answers help in their own voice.</p><div style="display:grid;gap:.6rem">${R.ARCHETYPE_ORDER.filter((a) => (SL.SUPPORT_LINES || {})[a]).map((a) => `<details><summary>${esc(archName(a))} <span class="muted" style="font-size:.9rem;text-transform:none;font-family:Hand">(${esc(firstName(a))})</span></summary><div class="tw"><table><thead><tr><th>Help</th><th>They say</th></tr></thead><tbody>${SUPPORT_ORDER.filter((k) => SL.SUPPORT_LINES[a][k]).map((k) => `<tr><td>${esc(SUPPORT[k].title)}</td><td>${esc(fillAs(SL.SUPPORT_LINES[a][k], a))}</td></tr>`).join("")}</tbody></table></div></details>`).join("")}</div>
  ${Object.keys(chs).length ? `<p class="legend">Challenge costs: ${Object.entries(chs).map(([id, c]) => `${esc((R.CHALLENGES[id] || {}).title || id)}: ${esc(c.label)} (${esc(c.kind)})`).join("; ")}.</p>` : ""}`);
}

function actionsSec() {
  const rest = RULES.rest, med = RULES.meditation, ls = RULES.listen, rv = RULES.revive || {};
  return section("actions", "Actions", `<p>Your Event card is dealt for free at the start of your turn. Then you get ${plural(actions, "action")}. Anything on this list is one action.</p>
  <div class="tw"><table><thead><tr><th>Action</th><th>What it does</th></tr></thead><tbody>
  <tr><td>Help</td><td>One of the six kinds of help above, for one neighbor.</td></tr>
  <tr><td>Listen</td><td>Sit with a neighbor through Validate, Listen and Reframe, one line at a time. Costs you ${costText(ls.listener)}. A talk lands when 2 of your 3 answers are the ones that fit. It gives them ${ls.talker.ability} ${lab("ability")} (+${ls.closeBonus} if you are close); a talk that does not land still gives 1. A talk that lands ends grief. See <a href="#listen">Listen conversations</a>.</td></tr>
  <tr><td>Rest</td><td>${esc(fxText(rest.gain))} for yourself, then ${rest.cooldown} of your own turns before the next rest.</td></tr>
  <tr><td>Meditate</td><td>Costs ${med.time} Time for ${sg(med.health)} Health.</td></tr>
  <tr><td>Activity</td><td>Solo and get-together activities, see <a href="#activities">Activities</a>.</td></tr>
  <tr><td>Bring back</td><td>Revive a frozen neighbor: costs ${rv.time ?? 1} Time and gives them ${Math.round((rv.share ?? 0.5) * 100)}% of your Health and of your ${lab("ability")}.</td></tr>
  </tbody></table></div>`);
}

function cards() {
  const decks = ARCH.map((a) => `<h3>${esc(a.name)} (${esc(cap(a.animal))})</h3><div class="grid">${(C.PERSONAL?.[a.id] || []).map((c) => cardHtml(c)).join("")}</div>`).join("");
  const gen = C.GENERAL || [];
  return section("cards", "Event cards", `<p>Your Event card happens to you. <span class="good">Positive</span> cards are blue, <span class="bad">negative</span> red, and <strong>mixed</strong> cards (two-tone) bring something good and a real cost at once: a new baby, a promotion with longer hours, a puppy. Hard personal events (grief) drain ${RULES.grief?.abilityPerRound ?? 2} ${lab("ability")} a round for ${RULES.grief?.rounds ?? 3} rounds, or until someone listens. Some cards add or pause a money cost.</p>
  <p>Each deck is the ${esc(plural((C.PERSONAL?.white || []).length, "personal card"))} for that neighbor, the ${gen.length} general cards, and one Quiet Day.</p>
  <h3>Personal decks</h3>${decks}
  <h3>General deck (everyone)</h3><div class="grid">${gen.map((c) => cardHtml(c)).join("")}</div>
  <h3>Neutral</h3><div class="grid">${C.NEUTRAL ? cardHtml(C.NEUTRAL) : ""}</div>`);
}

function challenges() {
  const rec = RULES.recover;
  const chs = R.CHALLENGE_SINKS || {};
  const rows = (R.CHALLENGE_ORDER || Object.keys(R.CHALLENGES)).map((id) => R.CHALLENGES[id]).filter(Boolean).map((c) => `<div class="box"><h4>${esc(c.title)}</h4><p>${esc(c.line)}</p>
    <div><span class="muted">On arrival, everyone:</span><div class="fx">${fxChips(c.hit)}</div></div>
    <div><span class="muted">Each round while it lasts:</span><div class="fx">${c.needsExtra ? Object.entries(c.needsExtra).map(([k, v]) => chip(k === "money" && chs[c.id] ? `${chs[c.id].label}: ${v} Money` : `${v} more ${lab(k)} needed`, "bad")).join("") : chip("unchanged")}</div></div></div>`).join("");
  return section("challenges", "Challenge events", `<p>Challenge Events hit the whole town (${LENGTHS.map((l) => `${l.challengeRounds.length} in ${l.title}`).join(", ")}), drawn at random from the five below. The hit lands on everyone when it arrives, and its extra cost lasts ${chLen} rounds. After a challenge ends, each neighbor recovers <span class="chips">${fxChips(rec)}</span>, except after the last one, which ends the winter.</p>
  <div class="grid wide">${rows}</div>`);
}

function activities() {
  const solo = Object.values(R.ACTIVITIES || {}).map((a) => `<div class="box"><h4>${esc(a.title)}</h4><p>${esc(a.text)}</p><div class="fx"><span class="muted">Cost</span>${chip(costText(a.cost), "bad")}${a.gain ? `<span class="muted">Gain</span>${fxChips(a.gain)}` : ""}${a.salary ? chip(`${sg(a.salary)} Salary from now on`, "good") : ""}</div></div>`).join("");
  const comm = Object.values(R.COMMUNITY || {}).map((a) => `<div class="box"><h4>${esc(a.title)}</h4><p>${esc(a.text)}</p><div class="fx"><span class="muted">Each guest pays</span>${chip(costText(a.cost), "bad")}<span class="muted">and gains</span>${fxChips(a.gain)}</div></div>`).join("");
  return section("activities", "Activities", `<h3>Solo activities</h3><div class="grid">${solo}</div>
  <h3>Get-togethers</h3><p>You host. A neighbor joins if they have the Time and can pay their share without going short this round, or you pay their share for them (“It's on me”). Everyone who comes gains the same, and each guest grows closer to the host.</p><div class="grid">${comm}</div>`);
}

function conditions() {
  const m = RULES.medicine;
  const rows = Object.values(COND_BY_ID).map((c) => `<tr><td>${esc(c.tag)}</td><td>1 Health a round for ${c.rounds} rounds</td><td>${esc((c.bill || {}).label || c.care)}</td></tr>`).join("");
  return section("conditions", "Conditions", `<p>Some cards leave a physical condition. It costs 1 Health a round until it runs out, and it adds a doctor's bill to the neighbor's money costs.</p>
  <div class="tw"><table><thead><tr><th>Condition</th><th>Effect</th><th>Bill</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p>Paying that bill (<strong>Pay a bill</strong>) costs <strong>${m.money} Money</strong>, ends the condition and gives <strong>${sg(m.health)} Health</strong>. It is the cheapest rescue in the game.</p>`);
}

function listen() {
  const sets = L.LISTEN_SETS || {};
  const kinds = [["character", "Character talks", "Their own worries, in their own voice. The first talk you have with a neighbor who is not grieving, and every so often after that."],
    ["grief", "Grief", "When a neighbor is grieving, the talk is about that loss, in the voice of whoever's deck holds the card. A talk that lands lifts the grief."],
    ["everyday", "Everyday", "Anyone can have these. Tired and Lonely take turns with the character talk; Bills joins them when the neighbor cannot pay this round's Money. The same talk never comes twice in a row."]];
  const who = (id) => (R.ARCHETYPES[id] ? ` <span class="muted" style="font-size:.9rem;text-transform:none;font-family:Hand">(${esc(archName(id))})</span>` : "");
  const fill = (txt, s) => esc(fillAs(txt, s.who || "white"));
  const one = (id, s) => `<details><summary>${esc(s.title || cap(id))}${who(s.who)}${s.unattached ? ' <span class="muted" style="font-size:.9rem;text-transform:none">(not used in this version: no card opens it)</span>' : ""}</summary>
    ${s.opener ? `<p><strong>Opens:</strong> “${esc(s.opener)}”</p>` : ""}
    <ol class="steps">${(s.steps || []).map((st) => `<li><h4>${esc((L.STEP_TITLES || {})[st.key] || cap(st.key))}</h4><div class="muted">“${esc(st.prompt)}”</div>
      ${(st.options || []).map((o) => `<div class="opt ${o.good ? "fit" : "miss"}">${o.good ? '<span class="tagfit">Fits</span>' : '<span class="tagmiss">Other</span>'} “${esc(o.text)}”<span class="why">“${esc(o.reply)}” <em>${fill(o.beat, s)}</em>${o.mood ? ` [${esc(o.mood)}]` : ""}${o.why ? ` <br>Design note: ${esc(o.why)}` : ""}</span></div>`).join("")}</li>`).join("")}</ol>
    ${s.close ? `<p><strong>Lands:</strong> “${esc(s.close.warm.line)}” <em>${fill(s.close.warm.beat, s)}</em><br><strong>Doesn't land:</strong> “${esc(s.close.flat.line)}” <em>${fill(s.close.flat.beat, s)}</em></p>` : ""}</details>`;
  const groups = kinds.map(([k, title, text]) => {
    const list = Object.entries(sets).filter(([id, s]) => (s.kind || ((L.GENERIC_SETS || []).includes(id) ? "everyday" : "grief")) === k);
    return list.length ? `<h3>${esc(title)} (${list.length})</h3><p>${esc(text)}</p><div style="display:grid;gap:.6rem">${list.map(([id, s]) => one(id, s)).join("")}</div>` : "";
  }).join("");
  const chat = CH.CHATTER || {};
  const chatter = Object.keys(chat).length ? `<h3>Passing remarks</h3><p>When nothing is wrong, a townsperson sometimes says one of these at the start of their turn (about ${Math.round((CH.CHATTER_CHANCE || 0) * 100)}% of such turns). They are about the character.</p>
    <div class="grid">${R.ARCHETYPE_ORDER.filter((a) => chat[a]).map((a) => `<div class="box"><h4>${esc(archName(a))}</h4><ul>${chat[a].map((l) => `<li>“${esc(l)}”</li>`).join("")}</ul></div>`).join("")}</div>` : "";
  return section("listen", "Listen conversations", `<p>Listening is a real-life method you practise. Pick a neighbor, then choose what to say in three steps: <strong>Validate</strong> (name what it feels like), <strong>Listen</strong> (leave room), <strong>Reframe</strong> (offer another way to see it, built from what they told you). Each step has three options, all things a well-meaning person might say: the one that fits the moment (the team's good option), and others that suggest a fix, look on the bright side, share your own story or keep it light. <strong>Two fitting answers of three are enough for the talk to land.</strong></p>
  <p>The game never grades a line out loud: the neighbor answers with the team's reply and the portrait changes. The options are shuffled in the game.</p>
  <p class="legend">Each option shows whether it fits, the team's reply, the body language (not shown in the game), the portrait mood and a design note. ${Object.keys(sets).length} conversations.</p>${groups}${chatter}`);
}

function backstories() {
  const unlock = (u, a) => {
    if (!u) return "";
    if (u.any) return u.any.map((x) => unlock(x, a)).join(", or ");
    const parts = [];
    if (u.card !== undefined) { const c = C.cardById ? C.cardById(a, u.card) : null; parts.push(`after drawing ${c ? c.title : u.card}`); }
    if (u.sink !== undefined) parts.push(`when they have a ${u.sink} cost`);
    if (u.round !== undefined) parts.push(`from round ${u.round}`);
    return parts.join(" ");
  };
  const eff = (e) => !e ? "" : e.addSink ? chip(`New cost: ${e.addSink.label} ${e.addSink.amount} a round${e.addSink.left ? ` for ${e.addSink.left} rounds` : e.addSink.kind === "repair" ? " until fixed" : ""}`, "bad") : e.fx ? fxChips(e.fx) : "";
  const blocks = R.ARCHETYPE_ORDER.map((a) => `<div class="box"><h4>${esc(archName(a))} <span class="muted" style="font-family:Hand;text-transform:none">(${esc(firstName(a))})</span></h4><ol class="chapters">${(B.chaptersFor ? B.chaptersFor(a) : B.BACKSTORIES[a] || []).map((c) => `<li><strong>${esc(c.title)}</strong><p>${esc(fillAs(c.text, a))}</p><div class="fx">${eff(c.effect)}</div><span class="legend">Opens ${esc(unlock(c.unlock, a))}.</span></li>`).join("")}</ol></div>`).join("");
  return section("backstories", "Backstories (Long games)", `<p>In a Long game each neighbor's story opens one chapter at a time, at the start of a round, and everyone sees it. Each chapter ties the character's situation to the costs on their card, so the other players can see what kind of help would matter. Some chapters add a cost of their own.</p>
  <div class="grid wide">${blocks}</div>`);
}

function bonds() {
  const b = RULES.bond;
  return section("bonds", "Bonds, bringing back, ending", `
  <h3>Bonds</h3><p>Help, a talk that lands, and get-togethers each add a heart between two neighbors (up to ${b.max}). At ${b.close} hearts a neighbor covers one unit of your missing costs at round end, and a talk gives ${RULES.listen.closeBonus} more ${lab("ability")}. This is the reason to help: it comes back to you.</p>
  <h3>Freezing and bringing back</h3><p>At 0 Health a neighbor freezes. Each other neighbor gets one turn to bring them back with ${Math.round((RULES.revive?.share ?? 0.5) * 100)}% of their own Health and ${lab("ability")}. A neighbor can be brought back once. If nobody comes in time, the town loses.</p>
  <h3>Winning and losing</h3><p>The town wins when the last challenge ends with every neighbor standing. It loses if a frozen neighbor is not brought back in time.</p>
  <h3>The album and the debrief</h3><p>At the end, the Memory photo booth shows polaroids of help, talks, get-togethers, challenges and story chapters, what each neighbor gave and received, how many of your talks landed, and one mirror line.</p>`);
}

async function score() {
  let body = "";
  try {
    const S = await import("../js/engine/score.js");
    body = `<p>The score counts what happened to the town, not how many things anyone did.</p><ul>${(S.SCORE_TEXT || []).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
    <p>Leaderboards are kept per length and per number of human players.</p>`;
  } catch (e) { body = "<p>Score rules could not be loaded.</p>"; }
  try {
    const A = await import("../js/engine/achievements.js");
    const groups = { help: "Helping", survive: "Getting through", story: "Stories" };
    body += `<h3>Achievements (${(A.ACHIEVEMENTS || []).length})</h3><p>Kept in your browser, and on the server for online players. The gallery is on the title screen.</p><div class="grid">${Object.entries(groups).map(([g, t]) => `<div class="box"><h4>${esc(t)}</h4><ul>${A.ACHIEVEMENTS.filter((a) => a.group === g).map((a) => `<li><strong>${esc(a.title)}</strong>: ${esc(a.text)}${a.length ? ` <span class="muted">(${esc(a.length.join(", "))})</span>` : ""}</li>`).join("")}</ul></div>`).join("")}</div>`;
  } catch (e) { /* achievements optional */ }
  return section("score", "Score and achievements", body + `<p class="legend">Back to the game: <a href="../">Play</a>.</p>`);
}

const main = document.getElementById("main");
try {
  const parts = [intent(), lengths(), round(), neighbors(), support(), actionsSec(), cards(), challenges(), activities(), conditions(), listen(), backstories(), bonds(), await score()];
  main.innerHTML = parts.join("");
} catch (e) {
  main.innerHTML = `<p class="err">Could not load the game data: ${esc(e.message)}</p>`;
  console.error(e);
}
