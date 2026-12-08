// Balance: the three misfortunes that cost the one who draws them most are kept mild
// (Got Scammed −4 Money, Accident −2 Health, Baby −3/−2 Time/Money).
// Personal Event cards. Each archetype's deck = its personal cards + the general cards + 1 neutral card.
// kind: fortunate | unfortunate | neutral. type: positive | negative | mixed | neutral (buildDeck fills it
// from kind unless the card sets it). grief: a hard event; a Listen ends it early.
// Sink hooks: addSink {id, label, kind, amount, left?} adds a money sink to the holder (left missing = until removed: a
// repair stays until someone fixes it); dropSink {kinds, rounds} takes their first sink of one of those kinds off for that many rounds.
// Flavor text names no amounts (the chips show them).
export const GENERAL = [
  { id: "flu", kind: "unfortunate", title: "Flu", fx: { health: -1 }, condition: "flu", text: "Three days under a blanket with the TV on." },
  { id: "accident", kind: "unfortunate", title: "Accident", fx: { health: -2 }, condition: "leg", text: "Ice on the porch steps. Broken leg. Crutches for a month." },
  { id: "scam", kind: "unfortunate", title: "Got Scammed", fx: { money: -4 }, text: "The 'bank' on the phone sounded so sure." },
  { id: "lottery", kind: "fortunate", title: "Won Small Lottery", fx: { money: 5, ability: 2 }, text: "A scratch-off from the gas station came through." },
  { id: "food", kind: "fortunate", title: "Made Delicious Food", fx: { ability: 2, health: 1 }, text: "The soup turned out right. The whole house smells like it." },
  { id: "sports", kind: "fortunate", title: "Favorite Team Wins", fx: { ability: 2 }, text: "Overtime. Everybody in the bar screaming." },
  // more money events, and events that move Motivation
  { id: "birthday", kind: "fortunate", title: "Birthday Money", fx: { money: 4 }, text: "A card from a relative with two bills folded inside." },
  { id: "floor", kind: "fortunate", title: "Picked Up Money From the Floor", fx: { money: 2 }, text: "A crumpled bill in the snow outside the bakery. Nobody in sight." },
  { id: "samaritan", kind: "fortunate", title: "Good Samaritan Reward", fx: { money: 3, ability: 1 }, text: "You handed in a lost wallet. The owner insisted." },
  { id: "wongame", kind: "fortunate", title: "Won an Online Game", fx: { ability: 2 }, text: "Last one standing out of a hundred. You yell at the screen." },
  { id: "lostgame", kind: "unfortunate", title: "Lost an Online Game", fx: { ability: -2 }, text: "Knocked out in the first minute. Four times in a row." },
  { id: "movie", kind: "fortunate", title: "Enjoyed a Movie", fx: { ability: 2 }, text: "You stay through the credits, still grinning." },
  { id: "news", kind: "unfortunate", title: "Disturbing News", fx: { ability: -3 }, text: "You read one headline, then twenty more. It is two a.m." },
  // a repair that stays until someone fixes it, and mixed events
  { id: "furnace", kind: "unfortunate", title: "Furnace Broke", fx: { ability: -1 }, addSink: { id: "furnace", label: "Space heaters (broken furnace)", kind: "repair", amount: 1 }, text: "A clank, a hiss, then nothing. The space heaters run all night and eat money until somebody fixes it." },
  { id: "puppy", kind: "fortunate", type: "mixed", title: "A New Puppy", fx: { ability: 3, time: -1 }, addSink: { id: "puppy", label: "Puppy food", kind: "groceries", amount: 1, left: 4 }, text: "Paws, chewed slippers, a six a.m. walk in the snow, and someone who is always, always happy to see you." },
  { id: "family", kind: "fortunate", type: "mixed", title: "Family Moves In", fx: { ability: -2 }, dropSink: { kinds: ["rent", "utility"], rounds: 2 }, text: "Your cousin moves in and chips in on the bills for a while. Your cousin also sings in the shower at six a.m." },
];
// Balance (tools/bots/cardvalue.mjs, Long, L3 dealt the card in round 3 or 10 vs Quiet Day): A New Puppy's food lasts 4 rounds
// and Family Moves In takes 2 rounds of rent off, so neither mixed card is a clear loss or a windfall.
export const NEUTRAL = { id: "quiet", kind: "neutral", title: "Quiet Day", fx: {}, text: "Snow on the windowsill. Nothing happens, and that is fine." };

export const PERSONAL = {
  white: [
    { id: "promotion", kind: "fortunate", title: "Promotion", salary: 2, text: "Your own office. A door that closes. +2 Salary." },
    { id: "raise", kind: "fortunate", title: "Salary Increase", salary: 1, text: "The annual review went your way. +1 Salary." },
    { id: "vacation", kind: "fortunate", title: "Take Vacation", fx: { time: 3, health: 2, money: -3 }, text: "A week somewhere warm. You come back a person again." },
    { id: "divorce", kind: "unfortunate", title: "Divorce", fx: { money: -6 }, grief: true, text: "Papers signed. Half the furniture gone. The house echoes." },
    { id: "baby", kind: "unfortunate", type: "mixed", title: "Baby", fx: { time: -3, money: -2, ability: 3 }, addSink: { id: "diapers", label: "Diapers", kind: "groceries", amount: 1, left: 4 }, text: "Tiny, loud, perfect. Nobody sleeps, and nobody warned you how fast diapers run out." },
    { id: "laidoff", kind: "unfortunate", title: "Laid Off", fx: { ability: -2 }, laidOff: true, grief: true, text: "A calendar invite called 'Check In'. No salary for a while." },
    { id: "longhours", kind: "fortunate", type: "mixed", title: "Promotion With Longer Hours", salary: 1, fx: { time: -3, ability: -1 }, text: "A bigger title, a bigger paycheck, a much bigger inbox. Say goodbye to the sun until spring." },
  ],
  blue: [
    { id: "project", kind: "fortunate", title: "Well-Paying Project", fx: { money: 6 }, text: "A full kitchen remodel, paid up front." },
    { id: "tip", kind: "fortunate", title: "Extra Big Tip", fx: { money: 3, ability: 1 }, text: "'Keep it.' You check twice. They mean it." },
    { id: "customers", kind: "fortunate", title: "New Customers", salary: 1, text: "Word got around the neighborhood. +1 Salary." },
    { id: "divorce", kind: "unfortunate", title: "Divorce", fx: { money: -6 }, grief: true, text: "Papers signed. Half the furniture gone. The house echoes." },
    { id: "baby", kind: "unfortunate", type: "mixed", title: "Baby", fx: { time: -3, money: -2, ability: 3 }, addSink: { id: "diapers", label: "Diapers", kind: "groceries", amount: 1, left: 4 }, text: "Tiny, loud, perfect. Nobody sleeps, and nobody warned you how fast diapers run out." },
    { id: "laidoff", kind: "unfortunate", title: "Laid Off", fx: { ability: -2 }, laidOff: true, grief: true, text: "The contractor stops calling. No salary for a while." },
    { id: "newjob", kind: "fortunate", type: "mixed", title: "New Job Across Town", salary: 1, fx: { time: -2 }, addSink: { id: "newjob_gas", label: "Longer drive", kind: "transport", amount: 1, left: 4 }, text: "Better pay and steady work, all the way across town. A long drive each way, before sunrise and after dark." },
  ],
  student: [
    { id: "parents", kind: "fortunate", title: "Parents Give Money", fx: { money: 6 }, text: "'For groceries. Real ones.' You buy real ones." },
    { id: "award", kind: "fortunate", title: "Winning an Award", fx: { ability: 3, money: 2 }, text: "Your name on a plaque in the hallway, and a small check." },
    { id: "grade", kind: "fortunate", title: "Received a Good Grade", fx: { ability: 2, health: 1 }, text: "An A on the one you were scared of." },
    { id: "failexam", kind: "unfortunate", title: "Fail Exam", fx: { ability: -3, time: -2 }, grief: true, text: "A 54. You have to retake it in the spring." },
    { id: "rejection", kind: "unfortunate", title: "Job Rejection", fx: { ability: -2 }, grief: true, text: "'We went with another candidate.' Second time this month." },
    { id: "breakup", kind: "unfortunate", title: "Breakup", fx: { ability: -3, health: -1 }, grief: true, text: "A long text at 2 a.m. You read it four times." },
    { id: "scholarship", kind: "fortunate", type: "mixed", title: "Scholarship With a Catch", fx: { money: 5, time: -3 }, text: "Free money! The catch: shelving books in the library basement every weekend." },
  ],
  elder: [
    { id: "benefits", kind: "fortunate", title: "Social Security Increase", salary: 1, text: "A letter from the government, for once a good one. +1 Pension." },
    { id: "grandkids", kind: "fortunate", title: "Grandchildren Visit", fx: { ability: 2, health: 2 }, text: "Two small people and a lot of crayons, all weekend." },
    { id: "letter", kind: "fortunate", title: "Letter from an Old Friend", fx: { ability: 3 }, text: "Handwriting you have not seen in forty years." },
    { id: "pet", kind: "unfortunate", title: "Pet Passed Away", fx: { ability: -3 }, grief: true, text: "The bowl is still by the door. You leave it there." },
    { id: "medcost", kind: "unfortunate", title: "Meditation Cost Increased", meditationCost: 2, text: "Sitting still takes longer than it used to. Meditation now costs 2 Time." },
    { id: "senses", kind: "unfortunate", title: "Hearing or Vision Decline", fx: { health: -2, ability: -1 }, condition: "senses", text: "The TV is louder. The print is smaller." },
    { id: "grandkid", kind: "fortunate", type: "mixed", title: "Grandkid Moves In", fx: { ability: 3, time: -2 }, addSink: { id: "grandkid_food", label: "A teenager's appetite", kind: "groceries", amount: 1, left: 4 }, text: "A grandkid needs somewhere to stay this winter. The house is full of noise again, and the fridge empties twice as fast." },
  ],
};

const TYPE_OF = { fortunate: "positive", unfortunate: "negative", neutral: "neutral" };
export function buildDeck(archetype) {
  return [...PERSONAL[archetype], ...GENERAL, NEUTRAL].map((c) => ({ ...c, type: c.type || TYPE_OF[c.kind], arche: archetype }));
}

export function cardById(archetype, id) {
  return buildDeck(archetype).find((c) => c.id === id);
}
