// Every number in the game lives here.
export const RES = ["time", "money", "ability", "health"];
export const TOKENS = ["time", "money", "ability"];
export const NEED_KEYS = ["money", "ability"];   // paid every round (Time is not a round cost)
// Not used by the game rules; exported (also from state.js) for outside scripts.
export const GIVE_KEYS = ["money", "ability"];
// What players read for each resource. The key "ability" stays everywhere in code, saves, the server and the bots; players see
// "Motivation".
// Motivation = your drive to get through the day. It is paid every round like rent (RULES.needs.ability); each unit you can't
// pay costs 1 Health. Grief drains it. Talks, meals, gifts and get-togethers refill it. When it is below the round's
// Motivation need you are "drained": the Motivation you give others through talks and support is halved (RULES.drained).
export const RES_NAME = { time: "Time", money: "Money", ability: "Motivation", health: "Health" };
export const resName = (k) => RES_NAME[k] || k[0].toUpperCase() + k.slice(1);

export const ARCHETYPES = {
  white: {
    id: "white", name: "The White-Collar", tagline: "On the grind in a cozy cubicle.", animal: "penguin",
    base: { time: 10, money: 30, ability: 15, health: 20 }, salary: 5,
  },
  blue: {
    id: "blue", name: "The Blue-Collar", tagline: "A jack of all trades.", animal: "hare",
    base: { time: 10, money: 25, ability: 25, health: 15 }, salary: 3,
  },
  student: {
    id: "student", name: "The Student", tagline: "Young and driven.", animal: "frog",
    base: { time: 15, money: 15, ability: 25, health: 20 }, salary: 0,   // Health 20: the easiest seat for random play
  },
  elder: {
    id: "elder", name: "The Elder", tagline: "Retired and living the life.", animal: "goat",
    base: { time: 20, money: 50, ability: 15, health: 18 }, salary: 0,   // the hardest seat for a first-timer
  },
};
export const ARCHETYPE_ORDER = ["white", "blue", "student", "elder"];

export const NAMES = {
  white: ["Larry", "Avery"], blue: ["Jean", "Dale"], student: ["Frank", "Riley"], elder: ["Walt", "Ruth"],
};

// Game length. The last challenge always takes the last three rounds, so "the last challenge ends" = "the winter ends".
// backstories: character chapters unlock (backstory.js) only in Long games.
export const LENGTHS = {
  // start: a shorter winter starts with smaller savings: the archetype's starting Money and Motivation × factor
  // (rounded; state.js startRes; {elder: {money: f}} would set one archetype). Long keeps the full starting resources.
  short:    { id: "short",    title: "Short",    rounds: 8,  challengeRounds: [6],          backstories: false, start: { money: 0.25, ability: 0.25 } },
  standard: { id: "standard", title: "Standard", rounds: 12, challengeRounds: [4, 10],      backstories: false, start: { money: 0.6, ability: 0.6 } },
  long:     { id: "long",     title: "Long",     rounds: 18, challengeRounds: [4, 10, 16],  backstories: true },
};
export const LENGTH_ORDER = ["short", "standard", "long"];
// createGame's default when no length is given: the Long winter, which the tools and sims rely on. The UI and the
// server pass a length explicitly (the setup screen defaults to Short).
export const DEFAULT_LENGTH = "long";

export const RULES = {
  rounds: 18,                       // the Long game; a running game reads state.rounds (see LENGTHS)
  challengeRounds: [4, 10, 16],     // the Long game; a running game reads state.challengeRounds
  challengeLength: 3,
  actionsPerTurn: 2,                // every seat takes this many actions a turn (a human may end early)
  // every living seat gets this much Time at the start of its turn (paid with the salary at
  // round start, before anyone acts, so guests of a get-together have it too). Listen costs 1, so nobody starts a turn unable to help.
  timePerTurn: 1,
  // every seat's Event card is dealt free at the start of its turn, then it takes actionsPerTurn chosen actions.
  // "draw" is then not a chosen action (legalActions leaves it out, act refuses it). With dealtCard false the Event card is an optional chosen action instead.
  dealtCard: true,
  oncePerTurn: ["draw"],            // only used when dealtCard is false: at most one Event card a turn
  // the bigger the table of people, the fewer townsfolk who always catch a neighbor in danger. People who help
  // each other make up for it: a talk that lands gives more Motivation, to both of them (2 people: also +2 Money in each recovery).
  // n = seats people play. needs / recover: deltas; listenBonus: extra Motivation to the one listened to; listenerBonus: to the listener.
  byHumans: {
    2: { recover: { money: 2 }, listenBonus: 2, listenerBonus: 2 },
    3: { listenBonus: 3, listenerBonus: 3 },
    4: { listenBonus: 3, listenerBonus: 3 },
  },
  recover: { time: 1, money: 0, ability: 2 },   // little Time: Time also comes every turn (timePerTurn)
  challengeExtra: [{ money: 1 }],   // the first challenge costs 1 more Money a round, so it bites too
  // Rulings (the team doc leaves these open)
  needs: { money: 6, ability: 4 },            // paid by everyone at the end of every round; each unpaid unit costs 1 Health. Money is paid through the seat's sinks (SINKS), not needs.money
  rest: { gain: { time: 2, ability: 3, health: 3 }, cooldown: 3 },   // one turn; then 3 of your own turns before the next rest
  // a talk lands with 2 fitting lines of 3 (state.js TALK_LANDS): the talker gets talker.ability (+closeBonus between close
  // neighbors); one that does not land still gives 1.
  listen: { listener: { time: 1 }, talker: { ability: 3 }, closeBonus: 1 },
  meditation: { time: 1, health: 1 },        // +1 Health: self-care alone can't carry a winter
  grief: { rounds: 3, abilityPerRound: 2 },  // a hard personal event leaves you grieving; a Listen ends it
  reviveShare: 0.5,
  laidOffRounds: 3,
  medicine: { money: 3, health: 3 },          // "Pay a bill" on a condition's bill costs this and ends the condition (+3 Health)
  bond: { max: 3, close: 2 },                 // close neighbors cover one missing need for each other at round end
  // Money sinks: which table of base sinks every seat starts with. "flat": every archetype's base sinks add up to
  // RULES.needs.money (6 for everyone, only itemized); "archetype": the per-archetype totals (SINKS.archetype).
  sinkProfile: "archetype",   // White 8, Blue 6, Student 5, Elder 5 a round
  // Motivation below the round's Motivation need = drained: the Motivation you give others (talks, meals, gifts) × give, rounded down.
  drained: { give: 0.5 },
  // Bring a frozen neighbor back: give them this share of your Health and of your Motivation, and spend Time.
  revive: { share: 0.5, time: 1 },
  // Get-togethers: a guest joins only if they have the Time and can pay their share without going short this round, or the
  // host pays their Money share (action field hostPays: true). guestKeepsNeeds false: a guest joins whenever
  // they can pay the share.
  guestKeepsNeeds: true,
  logCap: 160,                      // state.log entries kept (oldest dropped)
};

// ---- Money sinks ----
// A sink is one thing a seat's money goes to every round: { id, label, kind, amount, src, left? }.
// kind: rent | groceries | transport | utility | medical | repair | tuition | other. A seat's round Money cost = the sum of its
// sinks (minus what neighbors covered this round, sink.covered). src: base | challenge | event | condition | story.
// left: rounds it lasts (counted down at each round end; gone at 0); missing = it stays until removed (repair: until fixed).
// Which support pays which kind: SUPPORT[*].kinds. Rent is your own.
export const SINK_KINDS = ["rent", "groceries", "transport", "utility", "medical", "repair", "tuition", "other"];
export const SINKS = {
  // flat totals (6 Money a round for everyone), itemized
  flat: {
    white:   [{ id: "rent", label: "Rent", kind: "rent", amount: 3 }, { id: "groceries", label: "Groceries", kind: "groceries", amount: 2 }, { id: "commute", label: "Train pass", kind: "transport", amount: 1 }],
    blue:    [{ id: "rent", label: "Rent", kind: "rent", amount: 3 }, { id: "groceries", label: "Groceries", kind: "groceries", amount: 2 }, { id: "gas", label: "Truck gas", kind: "transport", amount: 1 }],
    student: [{ id: "rent", label: "Dorm rent", kind: "rent", amount: 2 }, { id: "groceries", label: "Groceries", kind: "groceries", amount: 2 }, { id: "bus", label: "Bus pass", kind: "transport", amount: 1 }, { id: "phone", label: "Phone bill", kind: "utility", amount: 1 }],
    elder:   [{ id: "heating", label: "Heating", kind: "utility", amount: 2 }, { id: "groceries", label: "Groceries", kind: "groceries", amount: 2 }, { id: "pills", label: "Prescriptions", kind: "medical", amount: 2 }],
  },
  // per-archetype totals (the default): white 8, blue 6, student 5, elder 5
  archetype: {
    white:   [{ id: "rent", label: "Rent", kind: "rent", amount: 5 }, { id: "groceries", label: "Groceries", kind: "groceries", amount: 2 }, { id: "commute", label: "Train pass", kind: "transport", amount: 1 }],
    blue:    [{ id: "rent", label: "Rent", kind: "rent", amount: 2 }, { id: "groceries", label: "Groceries", kind: "groceries", amount: 2 }, { id: "gas", label: "Truck gas", kind: "transport", amount: 1 }, { id: "tools", label: "Tool repairs", kind: "repair", amount: 1 }],
    student: [{ id: "rent", label: "Dorm rent", kind: "rent", amount: 2 }, { id: "groceries", label: "Groceries", kind: "groceries", amount: 1 }, { id: "bus", label: "Bus pass", kind: "transport", amount: 1 }, { id: "tuition", label: "Tuition installment", kind: "tuition", amount: 1 }],
    elder:   [{ id: "heating", label: "Heating", kind: "utility", amount: 2 }, { id: "groceries", label: "Groceries", kind: "groceries", amount: 2 }, { id: "pills", label: "Prescriptions", kind: "medical", amount: 1 }],
  },
};
// The sink a challenge adds to every seat while it lasts (its needsExtra.money plus RULES.challengeExtra for its place).
export const CHALLENGE_SINKS = {
  pandemic:  { label: "Masks and tests", kind: "medical" },
  blizzard:  { label: "Extra heating", kind: "utility" },
  nights:    { label: "Lamp oil", kind: "utility" },
  inflation: { label: "Higher prices", kind: "groceries" },
  outage:    { label: "Generator fuel", kind: "utility" },
};
// Where a table-size Money delta (RULES.byHumans[n].needs.money) goes: it changes this sink's amount.
export const TABLE_SINK = "groceries";

// ---- Support actions ----
// cost: what the giver pays (money: "covers" = the amount it pays on the target's sink, up to max). kinds: the sink kinds it
// can pay; needsSink: only legal when the target has such a sink with something left to pay this round.
// motivation: to the target; giverMotivation: to the giver; time: to the target. removes: takes the sink away for good.
// self: may target your own seat (fix only). bond: hearts made.
export const SUPPORT = {
  meal:      { id: "meal", title: "Treat to a meal", verb: "treated {to} to a meal", cost: { money: 2, time: 1 }, kinds: ["groceries"], max: 1, needsSink: false,
               motivation: 2, giverMotivation: 1, bond: 1, text: "Dinner out together. Covers 1 of their Groceries this round." },
  groceries: { id: "groceries", title: "Buy groceries", verb: "bought groceries for {to}", cost: { money: "covers" }, kinds: ["groceries"], max: 3, needsSink: true,
               bond: 1, text: "Pays their Groceries this round." },
  bill:      { id: "bill", title: "Pay a bill", verb: "paid a bill for {to}", cost: { money: "covers" }, kinds: ["medical", "utility"], max: 3, needsSink: true,
               bond: 1, text: "Pays a medical or heating bill this round. On a doctor's bill (flu, broken leg, eyesight) it costs 3 and ends the condition: +3 Health." },
  ride:      { id: "ride", title: "Cover a ride", verb: "covered a ride for {to}", cost: { money: "covers" }, kinds: ["transport"], max: 2, needsSink: true,
               time: 1, bond: 1, text: "Pays their transport this round and saves them a trip: +1 Time." },
  fix:       { id: "fix", title: "Fix it", verb: "fixed something for {to}", cost: { time: 3, money: 1 }, kinds: ["repair"], needsSink: true, removes: true, self: true,
               skill: { blue: { time: -1 } }, motivation: 1, bond: 1, text: "Takes an afternoon. Removes a repair cost for good. A blue-collar neighbor does it in 2 Time." },
  gift:      { id: "gift", title: "Give a gift", verb: "gave {to} a gift", cost: { money: 2 }, kinds: [], needsSink: false,
               motivation: 2, bond: 1, text: "Something small and thoughtful: +2 Motivation." },
};
export const SUPPORT_ORDER = ["meal", "groceries", "bill", "ride", "fix", "gift"];

// Physical conditions from cards. Each costs 1 Health per round until it runs out or a neighbor pays for care.
// Each condition also adds a doctor's bill (a medical sink) for as long as it lasts; "Pay a bill" on it ends the condition
// (costs RULES.medicine.money). The bill is 1 Money a round, so illness bites.
export const CONDITIONS = {
  flu:    { id: "flu",    tag: "Flu",           rounds: 2, care: "Buy medicine",   done: "is over the flu",                bill: { label: "Medicine", amount: 1 } },
  leg:    { id: "leg",    tag: "Broken leg",    rounds: 3, care: "Pay for physio", done: "is off the crutches",            bill: { label: "Physio", amount: 1 } },
  senses: { id: "senses", tag: "Poor eyesight", rounds: 3, care: "Buy new glasses", done: "can read the small print again", bill: { label: "New glasses", amount: 1 } },
};

export const CHALLENGES = {
  pandemic:  { id: "pandemic",  title: "Pandemic",        hit: { health: -4, ability: -2, time: 3 }, needsExtra: { ability: 1 }, line: "Everyone stays in. The days are long and empty." },
  blizzard:  { id: "blizzard",  title: "Blizzard",        hit: { health: -3, ability: -1 }, needsExtra: { money: 1 },   line: "Roads closed. The furnaces run all day." },
  nights:    { id: "nights",    title: "Long Nights",     hit: { ability: -3, time: -3 },   needsExtra: { ability: 1 }, line: "Dark at four. The days shrink." },
  inflation: { id: "inflation", title: "Price Inflation", hit: { money: -10 },              needsExtra: { money: 2 },   line: "Everything at the store costs more." },
  outage:    { id: "outage",    title: "Power Outage",    hit: { time: -4, ability: -4 },   needsExtra: { money: 1 },   line: "The grid is down. Candles and blankets." },
};
export const CHALLENGE_ORDER = ["pandemic", "blizzard", "nights", "inflation", "outage"];

// Activities every townsperson can play (one per turn, like any action).
export const ACTIVITIES = {
  parttime: { id: "parttime", title: "Part-Time Job", cost: { time: 8, ability: 2 }, salary: 1, text: "A few evening shifts. +1 Salary from now on." },   // costly because the salary it adds stacks
  sidegig:  { id: "sidegig",  title: "Side Gig",      cost: { time: 2, ability: 1 }, gain: { money: 4 }, text: "A weekend of odd jobs for cash." },
  evening:  { id: "evening",  title: "Evening Class", cost: { time: 2, money: 3 }, gain: { ability: 4 }, text: "Learn something new at the community center." },
};

// Community Activities: you host, every neighbor who can pay the cost joins. Everyone who comes pays and gains the same.
// A guest who could not pay their Money share without going short this round stays home, unless the host pays for them
// ({type:"community", card, hostPays:true}: the host pays every guest's Money share; Time is always each guest's own).
// Each one has its own reason to pick it. bond = hearts per guest (1).
//   picnic: little Time, a little Money, Motivation + Health · movie: no Time at all (for the Time-poor), 1 Money · sports: the
//   most Motivation and 2 hearts with each guest, costs Money · climb: free but Time-heavy, Motivation + Health · yoga: Health.
export const COMMUNITY = {
  picnic: { id: "picnic", title: "Winter Picnic",        cost: { time: 1, money: 1 }, gain: { ability: 2, health: 1 }, text: "Thermoses and blankets by the frozen pond." },
  movie:  { id: "movie",  title: "Movie Night",          cost: { money: 1 },          gain: { ability: 2 }, text: "A projector, a bedsheet, too much popcorn." },
  sports: { id: "sports", title: "Sports Game Night",    cost: { time: 1, money: 2 }, gain: { ability: 3 }, bond: 2, text: "Tickets for the whole street. Everyone loses their voice." },
  climb:  { id: "climb",  title: "Rock Climbing Session", cost: { time: 2 },          gain: { ability: 2, health: 1 }, text: "The gym on Main lends the shoes for free." },
  yoga:   { id: "yoga",   title: "Yoga Session",         cost: { time: 2 },           gain: { ability: 1, health: 2 }, text: "Mats on the library floor. Somebody always falls asleep." },
};

