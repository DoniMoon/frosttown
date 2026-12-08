// Things the townsfolk say to nobody in particular at the start of their turn, when nothing is wrong.
// Only the team's "Random" lines (the team dialogue document, Character Talks).
// UI only: ai.js aiThought picks one now and then; it never touches the game state.
// Character-only: each line is about the neighbor's own life (the team's Random lines).
export const CHATTER = {
  white: [
    "Do you think laying an egg feels like pooping? So like, maybe I’ve been laying eggs this whole time?",
    "Can I fly?? Of course I can fly. I’m a bird, for flock’s sake. Check this out! *eats shit*",
  ],
  blue: [
    "I know they say that carrots aren’t actually good for your eyesight, but I beg to differ. I eat 15 carrots a day and I can see individual trees if I squint hard enough!",
  ],
  student: [
    "Ugh, I hate how dry my skin gets in the winter. I need to be slimy. Sliiiiiiiimy.",
  ],
  elder: [
    "BAAAAAAAAAAAAAA!",
  ],
};
// How often a townsperson with nothing on their mind says one of these at the start of their turn.
export const CHATTER_CHANCE = 0.15;   // 1-2 lines per neighbor, so they are said rarely
