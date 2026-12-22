# Review by places

For every review that is due. Three `code-reviewer` contexts read the same
change, each from one place; the lead joins their reports. A one-way change, or
one that decides what is read, sent or written without the person's consent, gets
a fourth on top. Tried on one change none of them had seen, at `xhigh`, three runs
a way, against a key fixed first:

| Way | Points of 100 | Cost |
|---|---|---|
| one reviewer | 46 | $3.40 |
| one reviewer, all three places in one message | 57 | $5 |
| one reviewer, one message for each place | 63 | $10 |
| three places, everything they found | 74 | $8.80 |
| a fourth finishes, its report alone | 71 | $12.50 |
| a fourth finishes, and what it left out is kept | 78 | $12.50 |

On four older changes picked because real faults had shipped in them, at `high`
and once a way, one reviewer found 13 of 19 faults and the three places 17.

Keep these conditions; they are what was measured:

- The three start together and never see each other's work. Each gets the same
  brief (§1 of the workflow), the same limit of findings, and one place.
- Leave no place out to save money. On the four older changes "time and
  machines" found nothing the others had not; on the exam's change it found the
  most, and the pair without it kept 50 of 74 points. Which place pays shows
  only afterwards.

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

## Join the reports

Put the lists into one, ordered by what a finding costs the person. Join findings
that name the same fault and drop none: the author answers each number (§2 of the
workflow). Open the code yourself for a finding you doubt or two that contradict
each other. How well a lead joins was not measured; the points above count
everything that was found.

## The fourth, for a one-way change or one about consent

A new context, never one of the three and never the author, gets the same brief,
the three reports as files, and:

"Three reviewers worked alone; their reports are in <folder>. Open the code for
every finding: keep what is real, drop what is not, join the same fault. Then look
at what the three have in common: the assumption none of them questioned, the
place where two findings meet and make a third, and what each proposed fix would
break. Order the result by what it costs the person, and lead with the one thing
that matters most."

Send its report, and under it every finding of the three it left out. In two of
three runs it named faults the three had missed, about 4 points; it also left out
about 7 points of what they had. On the four older changes it added nothing.
On one real change about consent it named a serious fault the three had missed and
replaced five proposed fixes, for $3.45: one run, so a small sample.
