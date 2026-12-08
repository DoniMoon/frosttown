// Backstories: chapters per archetype, only in Long games (LENGTHS.long.backstories). All text is in the
// team voice (`draft: true` marks chapters the team's writer has not yet rewritten). Each chapter names a money
// sink or a situation neighbors can act on (economic), who is around (social) and what weighs on them (psychological), and
// stays true to the character. Character consistency: the Elder is retired
// (no office talk), the Student is in college, the Blue-Collar works trades and lives with their sister's bunnies, the
// White-Collar works in an office.
//
// A chapter unlocks at the start of a round (state.js startRound) when its `unlock` is met:
//   round: n            the round has reached n
//   card: id            the seat has drawn that Event card this winter (and round ≥ minRound if given)
//   sink: kind          the seat currently has a sink of that kind
//   any: [ ... ]        any one of the listed conditions
// Chapters unlock in order (chapter 2 needs chapter 1). Each seat can have at most one new chapter a round.
// effect (optional, small): addSink {id,label,kind,amount,left} or fx {resource: delta}. It ties the story to the money the
// neighbors can see: e.g. the Student's tuition installment is a sink a neighbor can pay with "Pay a bill" only if its kind
// is one that support reaches (tuition is not; see rules.js SUPPORT).
// "{name}" in text = the seat's name (fillName in listen.js). Events: backstory {seat, id, chapter, title}. The UI shows the chapter to everyone (it is what lets neighbors understand
// the person's situation).

export const BACKSTORIES = {
  white: [
    { id: "white_1", chapter: 1, title: "The corner office", draft: true, unlock: { round: 2 },
      text: "{name} was the first in the family to work in an office. Back home they call it ‘the corner office.’ It is a desk by the printer. Rent on the nice apartment near the train goes out on the first, before anything else, and the long days leave almost no evenings for anyone." },
    { id: "white_2", chapter: 2, title: "Sunday calls", draft: true, unlock: { any: [{ card: "laidoff" }, { card: "divorce" }, { round: 8 }] },
      text: "Every Sunday, {name} calls home and says work is great. Then {name} sends money for the parents’ heating, as {name} has every winter since the first paycheck. This winter, that money is harder to find.",
      effect: { addSink: { id: "white_parents", label: "Money home to parents", kind: "other", amount: 1, left: 3 } } },
    { id: "white_3", chapter: 3, title: "Leaving on time", draft: true, unlock: { round: 14 },
      text: "{name} left at five on Friday. Nobody at the office said a word. {name} walked home the long way, past everyone’s lit windows, and noticed the street for the first time all winter.", effect: { fx: { ability: 2 } } },
  ],
  blue: [
    { id: "blue_1", chapter: 1, title: "A burrow full of bunnies", draft: true, unlock: { round: 2 },
      text: "After the flood, {name}’s sister moved in with all her kits. Now one paycheck feeds a whole burrow. {name} takes every job that calls, and the grocery bill grows as fast as the kits do." },
    { id: "blue_2", chapter: 2, title: "The old truck", draft: true, unlock: { any: [{ sink: "repair" }, { round: 8 }] },
      text: "The truck is older than all of {name}’s nieces and nephews put together. No truck, no work: the tools ride in the back and the jobs are all over town. {name} can fix anyone’s furnace, but there is never a free afternoon to fix the truck.",
      effect: { addSink: { id: "blue_truck", label: "Truck repairs", kind: "repair", amount: 1 } } },
    { id: "blue_3", chapter: 3, title: "What they build", draft: true, unlock: { round: 14 },
      text: "{name} counted the houses on the street with their work in them. Eleven. The bunnies drew a map of them in crayon and stuck it on the fridge, right over the grocery list.", effect: { fx: { ability: 2 } } },
  ],
  student: [
    { id: "student_1", chapter: 1, title: "First in the family", draft: true, unlock: { round: 2 },
      text: "{name} is the first in the family to go to college. The scholarship covers most of the tuition. Dorm rent, the bus pass and groceries are on {name}. Everyone back home asks about grades. Nobody asks if {name} has eaten." },
    { id: "student_2", chapter: 2, title: "The installment", draft: true, unlock: { any: [{ card: "failexam" }, { card: "rejection" }, { round: 8 }] },
      text: "A letter from the bursar: another installment is due. ‘Most of the tuition’ still leaves a big bill. {name} skips the dining hall and tells the study group they already ate. Nobody else can pay the bursar, but every bus fare or grocery run a friend covers frees up money for the installment.",
      effect: { addSink: { id: "student_tuition", label: "Tuition installment", kind: "tuition", amount: 1, left: 3 } } },
    { id: "student_3", chapter: 3, title: "A plan for spring", draft: true, unlock: { round: 14 },
      text: "{name} and the study group wrote a plan for spring: flashcards Monday to Thursday, pond party on Friday. It is the first plan in months with friends in it on purpose.", effect: { fx: { ability: 2 } } },
  ],
  elder: [
    { id: "elder_1", chapter: 1, title: "The mountain", draft: true, unlock: { round: 2 },
      text: "{name} grew up on the mountain above town and could backflip off any rock on it. These days it’s a fixed pension, a drafty old house and a row of pill bottles by the sink. Heating and prescriptions come out first. Whatever is left is groceries." },
    { id: "elder_2", chapter: 2, title: "Martha’s chair", draft: true, unlock: { any: [{ card: "pet" }, { card: "senses" }, { round: 8 }] },
      text: "Martha’s armchair is still by the window. {name} talks to it in the evenings, and some weeks it is the only talking {name} does. The doctor wants a home help to come by twice a week for the knees. The pension was not built for that.",
      effect: { addSink: { id: "elder_care", label: "Home help visits", kind: "medical", amount: 1, left: 3 } } },
    { id: "elder_3", chapter: 3, title: "Letters", draft: true, unlock: { round: 14 },
      text: "{name} has started writing back to old friends. Four letters so far. Two have written back, one with a photo of the mountain. The photo is on the fridge now, next to the pill schedule.", effect: { fx: { ability: 2 } } },
  ],
};

// Is this chapter's unlock condition met for this seat now? drawn: card ids the seat has drawn this winter.
export function unlockMet(u, state, seat) {
  if (!u) return false;
  if (u.any) return u.any.some((x) => unlockMet(x, state, seat));
  if (u.round !== undefined && state.round < u.round) return false;
  if (u.card !== undefined && !(seat.drawn || []).includes(u.card)) return false;
  if (u.sink !== undefined && !(seat.sinks || []).some((k) => k.kind === u.sink)) return false;
  return true;
}
export const chaptersFor = (archetype) => BACKSTORIES[archetype] || [];
