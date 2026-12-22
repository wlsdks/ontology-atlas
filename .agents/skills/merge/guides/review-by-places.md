# Review by places

For every review that is due. Three `code-reviewer` contexts read the same
change, each from one place, and a fourth finishes. Tried on one change none of
them had seen, at `xhigh`, three runs a way, against a key fixed first:

| Way | Points of 100 | Cost | Minutes |
|---|---|---|---|
| one reviewer | 46 (44 to 49) | $3.40 | 5 to 6 |
| one reviewer, all three places in one message | 57 (47 to 63) | $5 | 9 to 10 |
| one reviewer, one message for each place | 63 (61 to 66) | $10 | 22 |
| three places and a finisher | 71 (70 to 73) | $12.50 | 14 |

The one led by messages is not worth its small saving: it is slower, finds less,
and both judges put its reports among the hardest to act on.

Keep these conditions; they are what was measured:

- The three start together and never see each other's work. Each gets the same
  brief (§1 of the workflow), the same limit of findings, and one place.
- The finisher is a new context, never one of the three and never the author.

## The place, added at the end of the shared brief

Fit the words after the colon to the change.

- **The person:** "Three reviewers work alone on this; you never see the others.
  Yours is the place of the person, their hand on the button, from the first
  look to a week later. Follow them through every step, wait, change of mind,
  return and mistake, and read each sentence they read against what the code
  does. The others hold time and machines, and an attacker; leave those to
  them."
- **Time and machines:** "Yours is the place of time and machines: the thing
  started twice, stopped halfway, killed, left and returned to, upgraded, run on
  an older, fuller or slower computer, on another system, beside a copy the
  person already had. The others hold the person, and an attacker."
- **Whoever gains when it fails:** "Yours is the place of somebody who gains when
  it fails: what comes in, from where, who can change it on the way or on the
  disk, what runs with whose rights, what leaves the computer, and what an
  ordinary program or a planted file could make Atlas do. The others hold the
  person, and time and machines."

## The finisher

Give it the same brief, the three reports as files, and:

"Three reviewers worked alone; their reports are in <folder>. You finish the
review. Open the code for every finding: keep what is real, drop what is not,
join the same fault. Then look at what the three have in common: the assumption
none of them questioned, the place where two findings meet and make a third, and
what each proposed fix would break. The result must be better than the best of
the three, not their sum: order it by what it costs the person, and lead with
the one thing that matters most."

Its report is the review. The three reports stay in the task folder.
