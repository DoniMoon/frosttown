# Dialogue

We wrote every line of conversation in FrostTown ourselves. Each talk is built to walk through three steps, **Validate**,
**Listen** and **Reframe**, the same order we would want someone to follow when sitting with a friend who is having a hard
time: first show that you heard how they feel, then let them tell more, and only then help them see it a little differently.

The talks live in `web/js/engine/listen.js` (`LISTEN_SETS`), and the passing remarks in `web/js/engine/chatter.js`.

## How a talk works

A talk starts with the neighbor's opening line. In each of the three steps they say something and you pick one of three
answers. We wrote one answer per step that fits the moment; the other two are things people often say with good intentions
that don't quite land (a quick fix, a cheer-up, a story about yourself). The fitting answer is stored first, and the game
shuffles the order.

Two fitting answers out of three and the talk lands: the neighbor answers with the HITS line, feels better and grows closer to
you. Otherwise they close with the MISSES line.

## Which talk opens

| Situation | Set | Speaker |
|---|---|---|
| A neighbor who is not grieving (their own talk first, then taking turns with the everyday talks) | `white`, `blue`, `student`, `elder` | Larry, Jean, Frank, Walt |
| Grieving after Divorce | `divorce_white`, `divorce_blue` | Larry, Jean |
| Grieving after Laid Off | `laidoff_white`, `laidoff_blue` | Larry, Jean |
| Grieving after Fail Exam or Job Rejection | `failexam` | Frank |
| Grieving after Breakup | `breakup` | Frank |
| Grieving after Pet Passed Away | `pet` | Walt |
| Everyday, taking turns | `tired`, `lonely`, `bills` (only when short of Money) | anyone |
| Passing remarks | `CHATTER` | each character |

The same talk never comes up twice in a row for one listener. The second neighbor of each kind (Avery, Dale, Riley, Ruth) speaks
the same lines. We also wrote `childmoves` (Child moving away, for Walt); no card opens it yet.

## Other text

We also rewrote what neighbors say back when you help them (`web/js/engine/support_lines.js`). Card text, backstories, the
tutorial and the rest of the interface copy were drafted with AI assistance.
