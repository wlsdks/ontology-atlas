---
title: How a screen is judged
doc_type: design
status: current
area: design-system
---

# How a screen is judged

The product-designer and the product-planner both judge every draft and every build with these
questions before the owner sees it. Each came from a screen the owner rejected and the round
that fixed it. The first case is For you (now Needs you) on 2026-12-20: the owner called it unusable
("nothing there, no sensory feel, odd wording"), and it took four rounds to fix. Add a line here
when a new rejection teaches something the list does not already say.

## The reader

- **Every developer reads it.** The spec's core person is one of three readers. The others are a
  tired first-time developer and a developer who does not use agents. The
  [persona panel](persona-panel.md) asks all three.
- **A busy screen tires even sharp people.** Count what competes in the first second. One thing
  wins.
- **Nothing told apart hurts to look at.** The first Running sketch (2026-12-21) put a name, a
  command, the command before it, subagents and branches on one left edge at nearly one size:
  "nothing is told apart, so it hurts my eyes". Two agents took 81 pieces of text. Redrawn with
  one surface per agent and the lesser facts on the opened side, five agents took 36. Blur the
  picture: the items must still count.
- **Concrete is not the same as everything.** The same day the owner asked that the real command
  and file stay visible. Keep the concrete fact and cut how many stand at once; do not trade it
  for a softer word.
- **Tidy is not finished.** The legible redraw of that sketch got "it doesn't have a wow
  feeling". It was a column of cards beside a detail pane, a shape the owner had already turned
  down on this screen. Legibility is the floor; one memorable thing made of real data stands on it.

## The hero

- **The hero is the thing being decided, not a metric about it.** For a rule an agent will read,
  that is the rule's text. For a command, the command. For a question, the agent's own words,
  quoted. A big number about the thing is evidence, not the hero.
- **A decision screen is not a report.** Six blocks of equal weight (number, paragraph, bars,
  table, note, bar) read as analysis. One anatomy fits every kind:
  1. who asks and how long ago;
  2. the ask in one line;
  3. the artifact;
  4. what happens on yes and on no, side by side, each with its button;
  5. the evidence, folded to one line.
- **Urgency is not age.** An agent stopped for four minutes outranks a proposal seven days old.
  Weight follows what waits on the person, then age.

## Figures and words

- **Draw a quantity when a figure says it faster.** That covers counts out of a total, before and
  after, a part of a whole, and an elapsed state. At most one supporting figure per view.
- **A figure must not imply what is false.** A bar implies a limit. Do not draw a nearly full bar
  for a size with no ceiling, or a progress bar for a wait with no end. A progress meter over
  decisions invites dismissing them unread.
- **A number needs its meaning.** "143 B" or "29.1 KB → 29.2 KB" means nothing to most readers.
  Say what changes for them ("Claude Code will suggest a new session"), and leave the size as
  evidence.
- **Never invent a figure.** The planner rules first on what each source really holds. A mockup
  marks sample values as samples. A build renders nothing where data is absent: no dash, no
  placeholder.
- **Except proof.** Where a screen says work is finished and no check of it is known, it says "not
  checked". Silence there reads as success.

## Words

- **Write Korean a Korean product would say, not a translation.** Do not use the stiff
  second-person pronoun the first For you title used. Do not write a sentence that stops before
  its verb.
- **A button names the act, not a place.** "Go and answer" beats "Answer in Unverified". The
  same act keeps one name on every screen: For you's Not now is Improve's Not now.
- **A lede says what the list is, not how to click it.** Cut the lede when the title and the
  content already say it.
- **Do not open on what is missing.** A detail that starts with "the agent left no
  recommendation" has nothing to say yet.
- **Identical rows are a bug.** If two rows read the same, the screen dropped the data that tells
  them apart.

## Space and what ships

- **A wide window is neither bare nor piled in one corner.** Check 1512, 1728 and 2400, with one
  item and with many. An empty half means a fact the person needs to decide is missing: Needs you
  was refused on 2026-12-22 with its content in the top-left corner, two days after this line was
  written, and the fix was the evidence for the question, not a wider box. Size, weight and space
  make the hierarchy before boxes, dividers or colour.
- **A picture that passed is not a screen that passed.** Running, Needs you and Harness were each
  approved as pictures and refused in the app. Judge the build with real data at the owner's window
  size.
- **The calm day is a product.** Zero waiting shows what is being watched and what earlier
  decisions changed.
- **Show only what ships.** Actions that wait for a decision or a later slice go in a separate
  mockup, never as dashed placeholders in the default one.
- **Competent is not the bar.** When the owner asks for better, name the goal each element
  misses and redraw. Do not add decoration.
