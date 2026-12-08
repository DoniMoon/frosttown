// What the person helped does and says, shown with the support event: per neighbor (archetype, public) x support kind x tone.
// "{name}" is the helped neighbor's name. No RNG: replays must not change.
// The tone follows the situation:
//   plus  = they were short of something this round (or ill), so the help came when it was needed;
//   minus = they were not short of anything and barely know the helper (no closeness heart yet): unneeded charity is awkward;
//   zero  = unneeded help between people who are already close (and the fallback for a missing tone).
// The plus/minus lines are the team's text.
export const SUPPORT_LINES = {
  white: {
    meal: {
      zero: "{name} finishes every bite. \"That was really good. Thanks for the meal.\"",
      plus: "{name} inhales everything. \"Man, that hit the spot. Next dinner's on me.\"",
      minus: "{name} checks the time between bites. \"This is so nice of you. I really can't stay long, though.\"",
    },
    groceries: {
      zero: "{name} puts the bags away. \"Thanks. That's very kind of you.\"",
      plus: "{name} sags with relief. \"Oh, thank goodness. One less thing on the list. Ooh, and you got my favorite cookies!!\"",
      minus: "{name}'s smile is a little awkward. \"That's kind. I did have it handled, though.\"",
    },
    bill: {
      zero: "{name} files the receipt neatly. \"Oh, thanks. That's a good help.\"",
      plus: "{name} lets out a breath held since Monday. \"That's been on my mind for weeks! Thank you so much.\"",
      minus: "{name} takes the receipt reluctantly. \"You really didn't need to do that.\" The thank-you comes a second late.",
    },
    ride: {
      zero: "\"Thanks for the lift.\" {name} answers emails the whole way.",
      plus: "\"Saves me the train. Thanks, bud.\" {name} dozes off before the second stop, smiling.",
    },
    fix: {
      zero: "{name} watches you work. \"Huh. Thanks. I'd have called someone.\"",
      plus: "{name} holds the flashlight the whole time. \"Damn, that's impressive. I owe you one.\"",
    },
    gift: {
      zero: "{name} sets it on the shelf. \"Oh, nice. Thank you.\"",
      plus: "{name} opens it in front of you. \"For me?? So exciting!\"",
      minus: "{name} turns it over twice, a little awkwardly. \"You shouldn't have. Really.\" It goes straight into a drawer.",
    },
  },
  blue: {
    meal: {
      zero: "{name} cleans the plate. \"Thanks. That hit the spot.\"",
      plus: "{name} leans back in the chair as they finish. \"Haven't eaten sitting down all week. Now I'm so full I can't move. That's a compliment.\"",
      minus: "{name}'s foot taps under the table all through dinner. \"I appreciate the meal. Gotta get back soon, though.\"",
    },
    groceries: {
      zero: "\"Thanks. The little ones'll eat well.\" {name} hauls the bags inside.",
      plus: "{name} unpacks it all at once. \"The bunnies are gonna lose their minds. So many goodies! Thank you!\"",
      minus: "{name}'s ears flatten for half a second. \"Appreciate it. Wasn't necessary, though. I had it covered...\"",
    },
    bill: {
      zero: "{name} nods. \"Thanks. That's a big help.\"",
      plus: "{name} sits down hard. \"I've been staring at that bill every night. You have no idea.\" Their shoulders sag with relief.",
      minus: "{name} folds the receipt very small. \"You really didn't have to do that. I'm doing all right.\"",
    },
    ride: {
      zero: "{name} hops in. \"Thanks for the lift.\"",
      plus: "\"Saves me the gas.\" {name} hums the whole way.",
    },
    fix: {
      zero: "{name} checks your work with a squint. \"Huh. Holds up. Thanks.\"",
      plus: "{name} passes you the right wrench before you ask. \"Not bad! You've got the knack. One day I'll start my own thing and you can work for me, yeah?\"",
    },
    gift: {
      zero: "\"Aw, thanks.\" {name} tucks it into a coat pocket.",
      plus: "{name} does a little hop. \"For me? Aw, you're gonna make me cry in front of the bunnies.\"",
      minus: "{name} rubs the back of their neck. \"Oh. You shouldn't have, really.\"",
    },
  },
  student: {
    meal: {
      zero: "{name} eats like it's finals week. \"Thanks, man. Good stuff.\"",
      plus: "{name} talks through the whole meal. \"Dude, real food! AND there's flies sprinkled on top!!\"",
      minus: "{name} keeps glancing at the check. \"This is amazing. You really didn't have to. Like, really.\"",
    },
    groceries: {
      zero: "\"Thanks, man. Seriously. I'll pay you back one day.\" {name} crams everything into the mini fridge.",
      plus: "{name} hugs the bag. \"Real groceries! Not ramen! You're a real one.\"",
      minus: "{name} laughs a little too loud. \"Ha, I'm not THAT broke! …But thanks, I guess.\" The bag sits by the door.",
    },
    bill: {
      zero: "\"Oh, nice. Thanks!\" {name} crosses it off a very long list.",
      plus: "{name} sinks into the chair. \"I've been dodging that bill for weeks. You have no idea. Thank you.\"",
      minus: "{name} looks at the floor. \"It's fine. I was gonna handle it.\"",
    },
    ride: {
      zero: "{name} hops in. \"Thanks for the lift!\"",
      plus: "\"Hey, beats the bus.\" {name} plays it cool, then grins out the window the whole way.",
    },
    fix: {
      zero: "{name} watches from the doorway. \"Oh, cool, it works. Thanks!\"",
      plus: "{name} holds the flashlight and asks how every part works. \"Okay, that's sick. I think I get it now.\"",
    },
    gift: {
      zero: "\"Oh, thanks, man.\" {name} puts it in the backpack.",
      plus: "{name} rips the paper off. \"For ME? No way. I'm keeping the wrapping paper too.\"",
      minus: "{name} holds it like it might break. \"Aw, you shouldn't have. I didn't get you anything.\"",
    },
  },
  elder: {
    meal: {
      zero: "{name} wipes their beard. \"Good food. Thank you, kid.\"",
      plus: "{name} tells stories through three courses. \"Haven't eaten out in years. I'll make you a meal next time.\"",
      minus: "{name} keeps folding the napkin. \"Very kind. Very kind. I shouldn't stay out too late, though.\"",
    },
    groceries: {
      zero: "\"Thank you.\" {name} puts the tins away in neat rows.",
      plus: "{name} pats the bags. \"That's one less trip on these knees. Thank you, kid.\"",
      minus: "{name} stomps a hoof. \"I don't need some rando to buy me anything. Take this shit back! You look like you need it more than I do!\"",
    },
    bill: {
      zero: "\"Well, thank you, kid.\" {name} files the receipt with the others.",
      plus: "{name} sits down slowly. \"That one's been on the table since the first. You don't know what that does for me.\"",
      minus: "{name} stiffens. \"Hm. You didn't have to do that.\" Not another word about it.",
    },
    ride: {
      zero: "{name} climbs in slowly. \"Thank you for the lift.\"",
      plus: "\"Ah, gives the old knees a rest.\" {name} says nothing else, and hums an old song all the way there.",
    },
    fix: {
      zero: "{name} tests it twice. \"Well, look at that. Thank you.\"",
      plus: "{name} pulls up a chair and supervises every screw. \"Not bad. Not bad at all. Now I just have to backflip on it for structural testing.\"",
    },
    gift: {
      zero: "\"Oh, how nice. Thank you.\" {name} puts it on the mantel.",
      plus: "{name} holds it up to the light. \"A present? For an old goat? Well, I'll be.\"",
      minus: "{name} turns it over in both hooves. \"You shouldn't spend your money on me.\" It goes up on a high shelf.",
    },
  },
};
export const SUPPORT_FALLBACK_LINES = {"zero": "{name} nods. \"Thanks.\"", "plus": "{name} lights up. \"You didn't have to. …Thank you.\"", "minus": "{name} averts their gaze. \"Oh. You didn't need to do that.\""};
export const SUPPORT_FALLBACK = SUPPORT_FALLBACK_LINES.zero;
export const SELF_FIX_LINE = "{name} rolls up their sleeves and fixes it.";
// The line for a support event. tone: "plus" | "minus" | "zero" (see above).
export function supportLine(kind, archetype, self = false, tone = "zero") {
  if (self) return SELF_FIX_LINE;
  const t = (SUPPORT_LINES[archetype] || {})[kind];
  if (!t) return SUPPORT_FALLBACK_LINES[tone] || SUPPORT_FALLBACK;
  return t[tone] || t.zero;
}
