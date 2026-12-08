# Engine API

`web/js/engine/` is a pure rules engine: plain ES modules, plain JSON state, no DOM. The same code runs in the browser, in the
online server and in the Node tools. The same `seed` and the same list of (seat, action) always give the same state.

| Module | Contents |
|---|---|
| `rules.js` | every number: archetypes, lengths, needs, money sinks, support kinds, talks, challenges |
| `state.js` | the engine: `createGame`, `act`, `legalActions`, turn flow, `publicView` |
| `cards.js` | Event card decks per archetype and the shared deck |
| `listen.js` | the conversations (`LISTEN_SETS`) |
| `support_lines.js` | what a neighbor says back when helped |
| `backstory.js` | backstory chapters (Long games) |
| `score.js`, `achievements.js` | end-of-game score and achievements |
| `ai.js` | the computer neighbors (townsfolk) |
| `chatter.js` | passing remarks |
| `rng.js` | seeded RNG |

## Creating a game

`createGame({ seed, seats: [{ archetype, human, name? }], length })`

- `archetype`: `white` (penguin), `blue` (hare), `student` (frog), `elder` (goat).
- `length`: `short` (8 rounds, one challenge), `standard` (12, two), `long` (18, three, backstories on). The last challenge covers
  the last three rounds; the winter is won when it ends.

## Turn flow

Each round: every seat draws an Event card, then takes up to two actions, then the round ends and everyone pays their needs.
`nextStep`, `advance`, `playTurn`, `awaitingSeats`, `canAct`, `actionsLeft` and `endTurn` drive it.
`act(state, idx, action)` validates first and throws `EngineError` (`code` ∈ over | seat | not_your_turn | ended | illegal |
bad_action | talking), leaving the state untouched. A server must check `awaitingSeats(state).includes(idx)` before `act`.

## Resources

`time`, `money`, `ability` (shown as Motivation) and `health`.

- Every round each seat pays its money sinks and a Motivation need. Each missing unit costs 1 Health; at 0 Health a seat freezes.
- Close neighbors cover each other's missing units.
- **Drained** (`isDrained`): Motivation below the round's need. A drained seat gives others half as much Motivation.

## Money sinks

`seat.sinks = [{ id, label, kind, amount, src, covered, left?, off?, cond? }]`, with
kind ∈ rent | groceries | transport | utility | medical | repair | tuition | other.

- Base sinks per archetype, plus one sink per active challenge.
- Cards add sinks (a repair stays until fixed; an illness adds a doctor's bill until the condition ends) or pause them.
- `needsFor(state, seat)` → `{ money, ability }`. `shortfall(state, seat)` and `isShort(state, seat)` give what is missing.

## Help (support actions)

`{ type: "support", kind, to, sink? }`, kind ∈ meal | groceries | bill | ride | fix | gift.

| kind | the helper pays | needs | effect |
|---|---|---|---|
| meal | 2 Money + 1 Time | anyone | covers 1 of their groceries this round, +2 Motivation; helper +1 Motivation |
| groceries | the amount (≤ 3) | a groceries sink due | pays it this round |
| bill | the amount (≤ 3); 3 on a doctor's bill | a medical or utility sink | pays it; on a doctor's bill ends the condition, +3 Health |
| ride | the amount (≤ 2) | a transport sink due | pays it, +1 Time |
| fix | 3 Time + 1 Money (Blue-Collar 2 Time) | a repair sink, may be your own | removes the repair for good, +1 Motivation |
| gift | 2 Money | anyone | +2 Motivation |

Each help adds a closeness heart. `supportPlan(state, giver, kind, to, sinkId?)` previews it.
The event carries `line`, what the neighbor says back (`supportLine(kind, archetype, self, tone)`): `plus` when they were short
of something, `minus` when they were not and barely know the helper, otherwise `zero`.

**Bring back** a frozen neighbor: `{ type: "revive", to }`, 1 Time, gives them half your Health and half your Motivation.

**Get-togethers** (`{ type: "community", card, hostPays? }`): guests join if they have the Time and can pay their share; the host
may pay for everyone.

## Talks (Listen)

A talk has three steps, Validate, Listen and Reframe. In each step the neighbor says a line and the player picks one of three
answers; one of them is the fitting answer (stored first, shuffled by the UI).

- `act(..., { type: "talk", to })` opens the talk; the set is chosen from the neighbor's situation (grief, money, everyday).
- `act(..., { type: "pick", option })` answers one step; while talking only `pick` is legal.
- The talk lands with 2 fitting answers of 3: the neighbor gets +3 Motivation (+1 between close neighbors), grief ends and a heart
  is added. A talk that does not land gives 1. The listener spends 1 Time and one action.

## Hidden information

`publicView(state, viewer)` is a deep copy without deck order and RNG state; `publicEvents(events, viewer)` does the same for
events. The client's `legalActions`, `needsFor` and `supportPlan` work on it.

## Log, cards, backstories

- `state.log` records every action, card and round start/end with the resource changes and their causes (capped at 160 entries).
- Card `type` ∈ positive | negative | mixed | neutral.
- Backstories (Long games): three chapters per archetype, unlocked by round, card or sink; a chapter can add a sink or an effect.

## Score

Rounds survived ×20, +300 for getting through the winter, and when the town makes it: +4 per Health left (each neighbor counted up
to their starting Health), −2 per Health lost to unpaid needs, −25 per freeze. `scoreOf` and `scoreBreakdown` (labelled lines for
the end screen).

## Achievements

`evaluateAchievements(state, seatIdx)` → ids, for finished games: good_listener, on_me, survive_<archetype> ×4, no_freeze,
clean_short, long_winter, whole_story.

## Townsfolk

`aiDecide(state, idx, opts)` picks an action for a computer seat (`plan`, `talkChoices`, `nextPick`); `aiThought` gives the thought
bubble.

## Server

`server/rooms.mjs` accepts only whitelisted action fields and sends each seat `publicView` / `publicEvents` over Server-Sent
Events. High Score boards are kept per server version and game length. The HTTP API is in [`server/DEPLOY.md`](../server/DEPLOY.md).
