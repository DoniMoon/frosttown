# Bot design

Everything in this folder was written by AI coding agents, working only from high-level instructions given in conversation.
A typical one:

> Refer to my {filepath} cognitive modeling project and design novice, normal, expert bot for this game. I want to use them
> for adjusting the level and balance of the options.

No line of it was written by hand.

We added bots for two reasons:

1. **Solo play, so anyone can play.** FrostTown is a four-person game, but you shouldn't need three friends to try it. Computer
   neighbors (the *townsfolk*) fill the empty seats, so one person can play a whole winter alone.
2. **Checking difficulty, to improve the level design.** Bots that play like different kinds of players let us play thousands
   of winters and see whether the game is too hard or too easy, whether getting better at it actually pays off, and whether
   some single action beats everything else.

## The townsfolk (solo play)

The computer neighbors live in the game itself, `web/js/engine/ai.js` (`aiDecide`), because the page and the server both need
them. They use simple rules instead of search: bring back a frozen neighbor first, then keep themselves going, then help
whoever is in trouble with the help that matches what they are short of (groceries, a bill, a ride, a repair, or a talk, meal or
gift for Motivation). They help people they are close to more readily, so a player who helps gets help back. In a talk they
pick the fitting answer.

## The player bots (this folder)

These play the *human* seat, to measure how a person would do. They see only what a player sees: the board, never the deck order
or the random seed (`test_bots.mjs` checks this).

| Bot | Plays like | How |
|---|---|---|
| L0 | someone clicking at random | a random legal action |
| L1 | a first-timer after the tutorial | follows the game's hints some of the time, rests when hurting, picks the fitting talk answer about half the time |
| L2 / L3 | a decent player | the townsfolk's plan applied to the human seat |
| L4 | a strong player | tries each candidate action by playing the rest of the winter out many times on re-dealt copies, and keeps the best (`l4.mjs`) |

A healthy game shows L0 < L1 < L2 < L4 in score, so practice pays off, and no "spam one action" bot beats L2.

| File | What it does |
|---|---|
| `ladder.mjs` | the bots L0–L3 and the single-action spam bots |
| `l4.mjs` | the look-ahead bot L4 |
| `test_bots.mjs` | tests: bots never peek at hidden information, games replay identically |
| `challenges.mjs` | how hard each challenge hits the town |
| `cardvalue.mjs` | how much each Event card helps or hurts the one who draws it |
| `diag.mjs` | what each character does and ends with under a given bot |
| `disagree.mjs` | where the strong bot L4 chooses differently from L3 |
| `timeidle.mjs` | how often a player is stuck with no Time or nothing worth doing |
| `apply-set.mjs` | runs any of these with rule numbers overridden (`FT_SET='{"RULES.needs.money":6}'`) |

The larger sweeps are one level up: `tools/balance.mjs` plays the bot ladder over many paired seeds for each game length and
table size, and `tools/balance_grid.mjs` repeats that over a grid of rule changes.

```sh
node tools/bots/test_bots.mjs
node tools/balance.mjs --length short --n 200
node tools/bots/diag.mjs L1 white 200
```
