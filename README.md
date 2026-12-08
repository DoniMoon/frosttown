# FrostTown

FrostTown is the team project of the **Mood Boosters** team for **05-615 Persuasive Design** at Carnegie Mellon University.

A cooperative, turn-based browser game about getting a small town of four animal neighbors through a hard winter. Money, Time,
Motivation and Health run short; Event cards bring good news, bad news and challenges. You keep the town going by helping the
right person in the right way (a meal, a paid bill, a repair, a ride) and by sitting down to listen when someone is grieving.

The design goal: make players more willing to help people going through a hard time, and let them practise listening that works
in real life: validate, listen, then reframe.

- Solo with three computer neighbors, 2–4 players on one screen, or online rooms with High Scores.
- Three lengths: Short (8 rounds), Standard (12), Long (18, with backstories).
- Desktop and phone layouts, a guided first round, achievements.

Play it at <https://frosttown.doni.page>.

## Run

No build step and no dependencies.

```sh
# offline (solo and hot seat)
cd web && python3 -m http.server 8000          # open http://localhost:8000/

# with online rooms and High Scores (Node 24+, built-in modules only)
node server/server.mjs --web web --port 8080 --version v5    # open http://127.0.0.1:8080/
```

The server keeps its data (SQLite High Scores and keys) in `server/data/`. To host the static site and the server separately,
point `web/data/online.json` at the server; see [`server/DEPLOY.md`](server/DEPLOY.md).
A reference page with every card, event and conversation is served at `concept/`.

## Code

```
web/
  index.html            entry page
  js/engine/            rules engine: pure ES modules, also run by the server and the tools
    rules.js              all numbers (archetypes, needs, sinks, help, talks, challenges)
    state.js              game state and actions (createGame, act, legalActions, publicView)
    cards.js              Event card decks
    listen.js             conversations (the team's dialogue)
    support_lines.js      what neighbors say back to help
    ai.js                 computer neighbors
    score.js, achievements.js, backstory.js, chatter.js, rng.js
  js/ui/                DOM + SVG interface, no framework (main.js starts the game, online.js the rooms)
  js/net/api.js         client for the server (rooms over Server-Sent Events, High Scores)
  concept/              reference page generated from the engine
  assets/               characters, icons, fonts, sound, music
  data/                 credits.json, online.json
server/
  server.mjs            HTTP server: API, optional static files
  rooms.mjs             online rooms; runs the engine authoritatively, sends each seat only its public view
  db.mjs                High Scores (node:sqlite)
  DEPLOY.md             deployment and HTTP API
tools/
  test_engine.mjs, test_server.mjs, bots/test_bots.mjs     tests
  bots/, sim.mjs, balance.mjs, balance_grid.mjs           bot players and balance simulations
  play.py, play_online.py                                  Playwright bots that play through the real UI
docs/
  ENGINE_API.md         how the engine works
  DIALOGUE.md           how the team's dialogue maps onto talks
```

The engine is (hopefully) deterministic: the same seed and actions give the same game, so the server, the client and the bots
agree, and a saved game is just the state as JSON. Online, the server owns the game; clients send actions and receive views
without hidden information (deck order, RNG state). If something doesn't work, please contact me at donim at andrew.cmu.edu!

## Tests

```sh
node tools/test_engine.mjs
node tools/test_server.mjs
node tools/bots/test_bots.mjs
```

`tools/play.py` and `tools/play_online.py` need Python Playwright (`pip install playwright && playwright install chromium`).

## Credits

- **Game design, dialogue, characters and icons:** made by our team!
- **Code:** written by a team member with Claude Code, Antigravity and Codex.
- **Image generation:** the characters' worried expressions were drawn with OpenAI image generation in the team's style.
- **Fonts:** Covered By Your Grace (Kimberly Geswein) and Patrick Hand (Patrick Wagesreiter), SIL Open Font License 1.1.
- **Sound effects:** Kenney (kenney.nl), CC0.
- **Music:** generated with Google Lyria.
