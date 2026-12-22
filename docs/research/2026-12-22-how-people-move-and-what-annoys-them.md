---
title: How people move through a desktop app, and what annoys them
doc_type: research
status: current
area: design-system
date: 2026-12-22
---

# How people move through a desktop app, and what annoys them

Date: 2026-12-22. Question: how do people move through a desktop productivity
app, which moments make them annoyed, lost, slowed or distrustful, and how can
an inspector find those moments without inventing them?

## The answer

People go back all the time, press again when nothing happens, use undo to check
themselves, and expect to find a screen as they left it. What frustrates them
most often is a program that is slow, frozen, crashed or not working, and most
of it has happened to them before (S1). An agent can inspect for this, but only
by acting in the running app, repeating what it saw and ruling out its own
tools: published AI inspectors reported 17% to 85% false problems (S3, S4, S7).

## How people move

- **Going back is ordinary, not an error.** In a 1990s log of 23 people, 58% of
  page visits were returns and Back was 30% of all navigation. The last six
  pages covered 39% of the next visits (S2). This is web browsing from 1995; we
  found no equal log for desktop apps.
- **Back means the place I was just at.** In usability sessions people press
  Back to close something lying over a page, and land two steps away when the
  program disagrees (S18). Android defines Back as recent screens in reverse
  order, and asks that a jump into the middle still leaves a believable way
  back (S17).
- **Return means as I left it.** Android's guidance says people expect a search
  and its results to be there after a visit to another app, and names scroll
  position, the chosen item, half-made choices and typed text as state to keep.
  A clean start is expected only after a deliberate full close (S16).
- **Interruptions cost seconds at once and stress later.** In four lab
  experiments (96 students) the first action after an interruption took 3.8 s
  against 1.9 s normally. Leaving the work visible before the switch helped
  when people had eight seconds, showed no effect at two or four, and was
  marginal over all four experiments (S6). In another lab study (48 people)
  interrupted people finished sooner, 20 minutes against 23 when the time spent
  on the interruptions is left out, with the same errors but more stress and
  frustration (S5).
- **Undo is a probe.** In a study of a 3D drawing program (35 people), moments
  of undo or erase exposed 78% of all problems found and 23 of the 25 severe
  ones. Some people pressed undo although nothing had changed, to be sure. Of
  the times people gave a reason for not reporting such a moment, 58% blamed
  themselves (S8). So silence is not approval.
- **They repeat.** People ended 14% of frustrating incidents by doing the same
  steps again (S1). A British government team found invitations sent twice
  because senders double-clicked (S13).
- **They scan.** Eye tracking shows the first lines and the first words of a
  line get most looks when nothing on the page guides the eye (S19).
- **Good enough beats fastest.** People seldom use keyboard shortcuts, not only
  because they do not know them; even in a hurry they often skip the way they
  believe is quickest (S20). Choosing from what is shown is easier than
  remembering it (S21).

## What annoys, and what costs trust

In 2021, 234 people logged one hour of normal computer use each and reported 185
incidents. The median frustration was 7 of 9, 26% of incidents were not
resolved, and 84% of the 107 people answered about had happened before (S1). The
table leaves out connection trouble (5%) and damaged contents (4%).

| Group in S1 | Share of incidents |
|---|---|
| Slow 12%, froze 10%, crashed 10% | 32% |
| A function did not work | 7% |
| Flow disturbed 5%, input glitch 5%, popups 5% | 16%, from unrounded counts |
| Hard to do 5%, hard to find 5%, wrong thing chosen 3% | 13% |

Frustration rose with the importance of the task (correlation .59) more than
with time lost (.26), and experience made no difference (S1). So a small
fault inside an important act, such as saving or committing, ranks above a large
one in a side screen. That ranking is our reading.

## The checklist

Ranked by the harm we expect in a program that edits a person's own files; the
order is our judgement. **Evidence:** `M` a study measured the behaviour behind
the item, `R` a standard or platform guide states the rule, `E` experts state it
from observation, `I` we inferred the check. The step and the pass line are ours
throughout. "Screens" means every screen, panel, form and dialog.

### Work and truth

| # | Do this in the app | Pass when | Evidence |
|---|---|---|---|
| 1 | Type half a sentence in every field, form and the agent chat. Leave by Escape, click outside, Back, another screen, another app, quit | The text is still there, or the app offered to keep it before dropping it | M, E: S1, S18 |
| 2 | After every save, apply, commit or import, read the file or Git itself, then reopen the screen | The message claims exactly what is on disk, and no success shows before it is true | I, from the severity scale in S8 |
| 3 | Make each write fail: read-only file, moved folder, no network, a Git conflict | One message gives problem, cause and next step; no success appears; the input stays | R: S15 |
| 4 | After every change press undo, then redo; also undo when the last change is off screen | The earlier state returns exactly, the app shows what was undone, and undo can still be found after a message has gone | M, E: S8, S18 |
| 5 | Double-click, and press again within a second, every button that sends, creates, commits or deletes | It happens once, and the first press visibly counted | E, M: S13, S1 |
| 6 | Change a file in another editor while its form is open, then save in the app | Neither version is lost without a word, and the screen shows which one is current | I; two incidents in S1 |

### Going back and returning

| # | Do this in the app | Pass when | Evidence |
|---|---|---|---|
| 7 | From each screen go three steps on by different routes, then Back three times | Each Back shows the previous place, in order, never a default screen | M, R: S2, S17 |
| 8 | Set scroll, selection, filter, search text, open panels, map position and zoom. Go away and return by Back and by the menu | After Back all are as left; by the menu, the same or a plain reason why not | R: S16 |
| 9 | Press Back with a panel, dialog or palette open | Only the top layer closes | E: S18 |
| 10 | Stack palette, dialog, panel and selection. Press Escape once per layer; repeat by clicking outside | One layer goes each time, from the top; the outside click triggers nothing beneath | R for Escape in dialogs and lists: S10, S11; I for the rest |
| 11 | Close every layer that was opened by a control | Keyboard focus is on that control, or on the obvious next thing if it is gone | R: S10 |
| 12 | Leave for another app mid-task, then return; separately quit and reopen | The same place is shown and the thing in work is marked | M, R: S6, S16 |
| 13 | Jump from the palette, a link, a map node and an agent's mention, then Back | You are where you jumped from | R: S17 |
| 14 | Visit six other items, then return to the first without typing its name | It is reachable from recent items or Back, in few steps | M, E: S2, S21 |

### Response and movement

| # | Do this in the app | Pass when | Evidence |
|---|---|---|---|
| 15 | Record clicks, key presses and drags on the largest real folder | A visible answer within 200 ms in three of four tries; a dragged thing follows within about 100 ms | R: S12, S9 |
| 16 | Time every load, search, Git action and agent start | Past 1 s it shows it is working; past 10 s it shows progress and a way to stop | E: S9 |
| 17 | During each long job scroll, type and change screen | Nothing freezes | M: S1 |
| 18 | Click everything that looks pressable: names, icons, cards, badges, counts | It acts, or it does not look pressable | I; 7% of incidents in S1 |
| 19 | Rest the pointer on a target while the screen loads and refreshes | The target does not move, except within 500 ms of your own click or key; web shift score at most 0.1 | R: S14 |
| 20 | Film each transition and act before it ends; repeat with reduced motion on | It lasts at most 400 ms, never blocks input, and goes away with the setting | E, R: S22, S23 |
| 21 | Go to a far concept on the map from search or a link | The view travels there rather than cutting, and stops when you take over | M for travel: S24; I for the rest |
| 22 | Edit one concept, reload and return to the map | Untouched concepts are where they were | Mixed evidence, see below |

### Focus, keys and pointer

| # | Do this in the app | Pass when | Evidence |
|---|---|---|---|
| 23 | Type without pause for a minute while an agent works, files change and messages arrive | Every character lands in the field; caret and scroll stay | R, M: S23, S1 |
| 24 | Finish each main task by keyboard alone | Every step is possible, focus is always visible and uncovered, and its order follows the screen | R: S23 |
| 25 | Finish each main task by pointer alone | No command exists only as a shortcut; drags have a click alternative | M, R: S20, S23 |
| 26 | Press each single-letter shortcut while a field has focus, also while composing Korean or Japanese | The letter is typed and nothing fires | R: S23; composing is I |
| 27 | In the palette type, use arrows, Enter, Escape; try a wrong spelling | Typing stays possible throughout, Escape closes the list first, and no result offers a next step | R: S11, S26 |
| 28 | Measure small controls; press, slide off, release | Targets are 24 by 24 px or spaced as if they were; sliding off cancels | R: S23 |
| 29 | Open every hover card, move onto it, press Escape | It stays while pointed at, and closes without moving the pointer | R: S23 |

### Interruptions

| # | Do this in the app | Pass when | Evidence |
|---|---|---|---|
| 30 | List every confirmation | The act cannot be undone or has a hidden effect, people would sometimes say no, and the text names the object and the result | R, E: S25, S27 |
| 31 | Look away for 15 s after each passing message | What it said can be found again; errors and messages with a button did not vanish; no control was covered | R: S26, S28 |
| 32 | Do a real task for ten minutes with agents running; count what interrupts | Nothing takes the screen unless it needs you now | M: S5 |

### Finding and understanding

| # | Do this in the app | Pass when | Evidence |
|---|---|---|---|
| 33 | Visit every greyed-out control | The reason and the remedy are visible on it by pointer and by keyboard, or it is enabled and explains | R: S13, S15 |
| 34 | Submit every form empty and wrong | The message sits by the field, names the fix, keeps the entry, and focus goes to the first wrong field or to a summary that links there | R: S15, S23, S29 |
| 35 | Reach every empty view: new, filtered to nothing, failed, still loading | The four look different; each says why and gives one next step | R: S26 |
| 36 | List all words used for one thing and one act across screens and messages | One name each, in one place | R: S23 |
| 37 | Read only the title, the first two words of each row and the buttons | You can say what the screen is and what to do next | M: S19 |
| 38 | Walk each main task as a first-time user and ask the four walkthrough questions at each step | Yes to all: wants it, sees it, links it to the goal, sees progress | E: S30 |
| 39 | From every state, error and dead process, look for the way out | One visible control leaves, and Cancel and Close cannot be confused | E: S18 |
| 40 | Ask the agent for a change, stop it midway, dismiss it, correct it | It stops, shows what it changed and why, and can be put right without starting over | E: S31 |

## Which numbers to trust

- **Rules of thumb:** 0.1, 1 and 10 seconds rest on older work and on judgement,
  not on a new test (S9). Animation lengths are a practitioner's experience
  (S22). Use them to flag, not to prove harm.
- **Web targets:** 200 ms and a shift score of 0.1 are Google's targets for
  public pages (S12, S14). We found no controlled study of wrong clicks caused
  by moving layouts.
- **"23 minutes to refocus" is a misreading.** The researcher described 23
  minutes 15 seconds as the average until people took interrupted work up again
  the same day, with about two other tasks in between (S32). A later experiment
  by the same first author found interrupted people faster, not slower (S5).
- **"400 ms Doherty threshold":** unconfirmed. We saw only secondary pages, and
  they disagreed on the figure.
- **Losing half of computer time to frustration** is an old figure: the early
  studies said 44% to 50%; the larger 2021 study found 11% to 20% (S1).
- **"Five evaluators are enough"** comes from averages where one evaluator found
  about 35% of the problems (S33). It counts finds, not false alarms.
- **Stable map positions:** search results show studies on both sides, so
  item 22 is a preference. We read none in full.
- **No measurement found** for clicking outside, for the order of Escape, or for
  exactly what a return must keep. These are conventions and guidance.

## How inspection goes right and wrong

People first. Nineteen professionals watched recordings in two groups, and each
reported about a third of what their group found, and 40% to 50% of the serious
problems. Of the
problems several people reported, 24% to 30% were critical to one and minor to
another (S34). A pooling of three small studies put false alarms at 54% of what
expert reviewers listed (S35). A search result for a larger 2001 study gives
65%; that is unconfirmed.

Then language models. The studies used models from 2024 and 2025; we found no
comparable figure for a current one.

| Study | What the model saw | False problems | Real problems found |
|---|---|---|---|
| S3 | 20 pictures of a web platform, GPT-4o | 27 of 111 reports, plus 43 repeats; that is 27 of 68 once repeats go | 14 of the experts' 66, and 27 new |
| S4 | 16 pictures of a prototype, two models | 17% and 18%; experts 0% to 14% | 28% and 33% of the experts'; both together also added 55 |
| S36 | Pictures of two phone apps, GPT-4 | It wrote 95 of the 104 entries judged no problem | 73% and 77%, on a master list holding its own finds |
| S7 | 120 live sites, an agent in a browser | 85% of reports | 19 of 32 on a subset |

Four causes repeat. From a still picture the model claims missing feedback or
validation that a picture cannot show (S3, S4). It sees misalignments and colour
differences that are not there (S4). It files one fault several times, under
another principle or another screen (S3, S4, S36). An agent driving a browser
blames the product for limits of its own tool (S7). Models are weakest where
several screens must be compared (S36) and on user control (S3), which is most
of the checklist above.

One study raised precision on findings against ISO 9241-110 from 0.75 to 0.91
by adding a second agent that checks the first one's trace and ties each
failure to the standard; the authors tested their own method (S37). In another,
95 people found a model's advice from recordings plausible, at 4 of 5, but no
expert checked whether it was true (S38). Plausible is not evidence.

## Rules for the inspector

1. **Act, then report what happened.** A finding holds the start state, the
   exact input, what was expected, what happened, and a capture before and
   after. From a still picture, claim nothing about behaviour.
2. **Suspect the tool first.** Repeat from a fresh start, then by a second kind
   of input. If it fails only through the automation, file it under tool faults.
3. **Tie it to an item and a person's loss.** Name the checklist item and what
   the person loses: work, trust, place or time. Taste goes in a separate list.
4. **Several passes alone, then merge by cause.** At least three passes with
   different routes, one of them crossing screens. One cause is one finding with
   all its places. Keep what a single pass found, marked as such.
5. **Let another agent try to refute it, and rate last.** The checker gets the
   steps, not the reasoning. Three ratings are made apart, and the middle one
   counts: how often, how bad, how lasting. Lost work, a false result nobody
   notices, and being stuck are always the top grade.
6. **Measure the inspector.** Plant known faults and leave known-good screens
   in, and publish both rates and the list of what was not tested. A clean
   report never replaces watching a person: silence often means they blamed
   themselves (S8).

Basis: rule 1 S3, S4; rule 2 S7; rule 3 S37; rule 4 S33, S34; rule 5 S8, S33,
S34, S37; rule 6 S7, S34. The rules are our design; none was tested as a set.

## Not read

- Apple's interface guidelines: our source list leaves apple.com to a person,
  so the macOS conventions here have no Apple source. A person should check
  items 9 to 13 and 24 against them.
- Baymard's Back study (S39): we opened the article before its terms, which
  forbid automated reading and paraphrase. Nothing from it is used.
- MeasuringU's review of evaluator agreement (S40) refused us.
- The page of S6 came back empty when a second reader checked every claim
  against its link on 2026-12-22, so its figures rest on one reading.
- A Microsoft field study of task switching and the 2007 page-revisit study did
  not load.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Frustration: still a common user experience](https://rucforsk.ruc.dk/ws/files/96339127/FrustrationWithComputers_TOCHI2023_AuthorVersion.pdf) | Morten Hertzum, Kasper Hornbæk, 2023 | 2026-12-22, part | rights with the authors; private study and research copy; ideas only | Causes, level, recurrence and time lost, 234 people | ours | measured |
| S2 | [Revisitation patterns in World Wide Web navigation](https://chi1997.acm.org/proceedings/paper/sg.html) | Linda Tauscher, Saul Greenberg, 1997 | 2026-12-22, part | copyright ACM; ideas only | 58% returns, Back 30%, last six cover 39% | ours | measured |
| S3 | [Can GPT-4o evaluate usability like human experts?](https://arxiv.org/html/2506.16345v1) | Guilherme Guerino and others, 2025-06-19 | 2026-12-22, part | CC BY 4.0 | Overlap, repeats and false problems of GPT-4o | ours | measured |
| S4 | [Will AI also replace inspectors?](https://arxiv.org/pdf/2510.17056) | Luis Campos, Leonardo Marques, Walter Nakamura, 2025-10-19 | 2026-12-22, part | CC BY 4.0 | False rates of experts and two models; their causes | ours | measured |
| S5 | [The cost of interrupted work](https://www.ics.uci.edu/~gmark/chi08-mark.pdf) | Gloria Mark, Daniela Gudith, Ulrich Klocke, 2008 | 2026-12-22, part | no licence seen; ideas only | Faster, same errors, more stress | ours | measured |
| S6 | [Task interruption: resumption lag and the role of cues](https://escholarship.org/uc/item/18b4r661) | Erik Altmann, Gregory Trafton, 2004 | 2026-12-22, part | no licence seen; ideas only | 3.8 s against 1.9 s; visible work helps with eight seconds' notice | ours | measured |
| S7 | [AI agents for web testing: a case study in the wild](https://arxiv.org/html/2509.05197v1) | Naimeng Ye and others, 2025 | 2026-12-22, part | CC BY 4.0 | 85% false, mostly tool limits; 19 of 32 found | ours | measured |
| S8 | [Undo and erase events as indicators of usability problems](https://static.googleusercontent.com/media/research.google.com/en//pubs/archive/34630.pdf) | David Akers and others, 2009 | 2026-12-22, part | no licence seen; ideas only | Undo exposes severe problems; self-blame; severity scale | ours | measured |
| S9 | [Response times: the 3 important limits](https://www.nngroup.com/articles/response-times-3-important-limits/) | Jakob Nielsen, 1993 | 2026-12-22, part | all rights reserved; ideas only | 0.1, 1 and 10 seconds, and what to show; updated 2014 | ours | asserted |
| S10 | [Dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) | W3C, 2026 | 2026-12-22, part | W3C permissive licence; ideas only | Escape closes; focus goes back to the opener | ours | rule |
| S11 | [Combobox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) | W3C, 2026 | 2026-12-22, part | W3C permissive licence; ideas only | Focus stays in the field; Escape closes the list first | ours | rule |
| S12 | [Interaction to Next Paint](https://web.dev/articles/inp) | Google, 2025-09-02 | 2026-12-22, part | licence not seen; facts only | 200 ms good, over 500 ms poor, at the 75th percentile | ours | asserted |
| S13 | [Button](https://design-system.service.gov.uk/components/button/) | GOV.UK Design System team, undated | 2026-12-22, part | Open Government Licence v3.0 | Double sends; avoid disabled buttons | ours | asserted |
| S14 | [Cumulative Layout Shift](https://web.dev/articles/cls) | Google, undated | 2026-12-22, part | licence not seen; facts only | 0.1 good; shifts within 500 ms of a click or key excused | ours | asserted |
| S15 | [Error messages](https://learn.microsoft.com/en-us/windows/win32/uxguide/mess-error) | Microsoft, 2025-07-24 | 2026-12-22, full | no licence seen; ideas only | Written for Windows 7: problem, cause, solution; keep input; explain disabled controls | ours | asserted |
| S16 | [Save UI states](https://developer.android.com/topic/libraries/architecture/saving-states) | Google, undated | 2026-12-22, full | licence not seen; ideas only | State people expect to be kept, and when a clean start is right | ours | asserted |
| S17 | [Principles of navigation](https://developer.android.com/guide/navigation/principles) | Google, undated | 2026-12-22, full | licence not seen; ideas only | Back in reverse order; a believable way back after a jump | ours | rule |
| S18 | [User control and freedom](https://www.nngroup.com/articles/user-control-and-freedom/) | Maria Rosala, 2020-11-29 | 2026-12-22, part | all rights reserved; ideas only | Back used to close layers; drafts; visible undo and exits | ours | asserted |
| S19 | [F-shaped pattern of reading](https://www.nngroup.com/articles/f-shaped-pattern-reading-web-content/) | Kara Pernice, 2017-11-12 | 2026-12-22, part | all rights reserved; ideas only | First lines and first words get most looks | ours | measured |
| S20 | [Satisficing and the use of keyboard shortcuts, record](https://api.openalex.org/works/doi:10.1093/IWC/IWT016) | Susanne Tak and others, 2013 | 2026-12-22, part, api | abstract only; no licence for the paper; ideas only | Shortcuts seldom used, even when known | ours | measured |
| S21 | [Recognition and recall](https://www.nngroup.com/articles/recognition-and-recall/) | Raluca Budiu, 2024-01-15 | 2026-12-22, part | all rights reserved; ideas only | Show choices and recent items | ours | asserted |
| S22 | [Animation duration](https://www.nngroup.com/articles/animation-duration/) | Page Laubheimer, 2020-02-09 | 2026-12-22, part | all rights reserved; ideas only | 100 to 400 ms; 500 ms drags | ours | asserted |
| S23 | [Web Content Accessibility Guidelines 2.2](https://www.w3.org/TR/WCAG22/) | W3C, 2024-12-12 | 2026-12-22, part | W3C licence; ideas only | Criteria on keys, focus, targets, hover, errors, names, status and motion | ours | rule |
| S24 | [Does animation help users build mental maps?](https://drum.lib.umd.edu/handle/1903/984) | Benjamin Bederson, Angela Boltman, 1998-12-18 | 2026-12-22, part | rights field empty; ideas only | Animated travel helped people rebuild the space and cost no time; abstract only | ours | measured |
| S25 | [Confirmations](https://learn.microsoft.com/en-us/windows/win32/uxguide/mess-confirm) | Microsoft, 2025-07-24 | 2026-12-22, full | no licence seen; ideas only | Written for Windows 7: when a confirmation is needed; undo instead | ours | asserted |
| S26 | [Empty states](https://github.com/carbon-design-system/carbon-website/blob/main/src/pages/patterns/empty-states-pattern/index.mdx) and [notifications](https://github.com/carbon-design-system/carbon-website/blob/main/src/pages/patterns/notification-pattern/index.mdx) | IBM Carbon team, undated | 2026-12-22, part | Apache-2.0 (repository) | Reason and next step; which messages may vanish | ours | asserted |
| S27 | [Confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/) | Jakob Nielsen, 2018-02-18 | 2026-12-22, part | all rights reserved; ideas only | Rare and serious acts only; name the result | ours | asserted |
| S28 | [Toasts](https://primer.style/accessibility/toasts) | GitHub Primer team, undated | 2026-12-22, part | licence not seen; ideas only | Why vanishing messages fail; let the result show itself | ours | asserted |
| S29 | [Error summary](https://design-system.service.gov.uk/components/error-summary/) | GOV.UK Design System team, undated | 2026-12-22, part | Open Government Licence v3.0 | Lead to the first wrong field | ours | asserted |
| S30 | [Cognitive walkthroughs](https://www.nngroup.com/articles/cognitive-walkthroughs/) | Kim Flaherty, 2022-02-13 | 2026-12-22, part | all rights reserved; ideas only | Four questions per step; one no fails it | ours | asserted |
| S31 | [Guidelines for human-AI interaction design](https://www.microsoft.com/en-us/research/blog/guidelines-for-human-ai-interaction-design) | Microsoft Research, 2019-02-01 | 2026-12-22, part | no licence seen; ideas only | Easy to dismiss and correct; show why it acted | ours | asserted |
| S32 | [Too many interruptions at work?](https://news.gallup.com/businessjournal/23146/too-many-interruptions-work.aspx) | Gallup, interview with Gloria Mark, 2006-06-08 | 2026-12-22, part | no licence seen; facts only | What 23 minutes 15 seconds measured | ours | asserted |
| S33 | [Theory behind heuristic evaluations](https://www.nngroup.com/articles/how-to-conduct-a-heuristic-evaluation/theory-heuristic-evaluations/) and [severity ratings](https://www.nngroup.com/articles/how-to-rate-the-severity-of-usability-problems/) | Jakob Nielsen, 1994-11-01 | 2026-12-22, part | all rights reserved; ideas only | About 35% each over six projects; work alone first; mean of three ratings | ours | measured |
| S34 | [Revisiting the evaluator effect](https://econpapers.repec.org/RePEc:taf:tbitxx:v:33:y:2014:i:2:p:144-162) | Morten Hertzum, Rolf Molich, Niels Ebbe Jacobsen, 2014 | 2026-12-22, part | abstract only; paper behind a paywall; ideas only | A third each; severity disagreement | ours | measured |
| S35 | [Heuristic evaluations vs. usability testing](https://www.humanfactors.com/newsletters/heuristic_evaluations_vs_usability_testing_the_relative_effectiveness.html) | Human Factors International, 2001-01 | 2026-12-22, part | no licence seen; ideas only | 54% false alarms, pooled from three small studies by others | ours | asserted |
| S36 | [Synthetic heuristic evaluation](https://arxiv.org/html/2507.02306v1) | Ruican Zhong, David McDonald, Gary Hsieh, 2025-07-03 | 2026-12-22, part | CC BY 4.0 | Finds, non-problems and weakness across screens | ours | measured |
| S37 | [Grounding persona-driven usability simulation in established standards](https://ceur-ws.org/Vol-4249/paper4.pdf) | Oussama Touir, Farah Barika Ktata, Makram Soui, 2026 | 2026-12-22, part | CC BY 4.0 | Precision 0.75 to 0.91 with a checking agent that ties failures to a standard | ours | measured |
| S38 | [Recommending usability improvements with multimodal models](https://arxiv.org/html/2604.25420v1) | Sebastian Lubos and others, 2026-04-28 | 2026-12-22, part | arXiv licence; ideas only | Plausibility rated, truth not checked | ours | measured |
| S39 | [Baymard Institute, terms](https://baymard.com/terms-and-conditions) | Baymard Institute, undated | 2026-12-22, refused | automated extraction and paraphrase forbidden | nothing | none | none |
| S40 | [The evaluator effect](https://measuringu.com/evaluator-effect/) | MeasuringU, undated | 2026-12-22, refused | not reached | nothing | none | none |
