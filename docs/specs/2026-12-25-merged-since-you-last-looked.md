---
title: "Merged opens on what landed since you last looked"
doc_type: spec
status: current
area: git
date: 2026-12-25
decisions: [a77709b5-5cc8-42c9-8307-290b46e75280]
---

# Merged opens on what landed since you last looked
**Decision: build option 1, smaller than asked.** Review › Merged gets one more period, "Since you last looked", and opens on it. Nothing is added to the Git screen: this replaces the mark and the "landed since" line of Part 2 in `2026-12-22-git-unfinished-work-and-what-landed.md`, and "what landed" in landing 5 of `2026-12-22-git-one-screen-two-jobs.md`.

## Today and problem
Person: a developer who hands work to several agents and comes back after an hour or a weekend. The moment is the owner's direction (**request**); **no episode found**. No policy brief was read; `pnpm decisions:find` was run.

Replay of `origin/main`'s real first-parent history in this repository (last look Friday 18:00, return Monday 09:00):

| Weekend | Merged since | Merged opens today on | Hidden from that view |
|---|---|---|---|
| 4 to 7 Dec | 35 | Sunday, 8 changes | 27 |
| 11 to 14 Dec | 116 | Monday, 6 changes | 110 |
| 18 to 21 Dec | 96 | Monday, 9 changes | 87 |

For an hour's return (84 replayed) the median is 1 new change among 10 already seen; in 27 of 84 nothing was new. So the default day hides most of a weekend and buries an hour. Two more facts from the code: Last work stands above the period (`ChangeBriefingPage.tsx`, the digest panel), and Review opens on To review whenever it has a question (`use-opening-tab.ts`), so a new period alone could go unseen.

## Ways compared
| Way | Gives | Why it lost |
|---|---|---|
| Do nothing | no cost | the table above |
| Open on a date range from the last day looked at | no new read | repeats the whole day after an hour; loses a merge dated before the look but fetched after it (longest wait here: 878 minutes) |
| The Git screen as specified | a mark beside the person's own commits | a second list of merges, on a tab that shows the current branch, behind unbuilt landings |
| **A period in Merged, kept as a commit** | the exact set, in the story, concepts and "Worth a look" that exist | chosen |

## What the person sees
On a visit the order is: **Merged** heading and period, then its digest, then Last work. Today Last work is first; this narrows decision 3e39dfe1, which put it on top. The period bar shows the period `Since you last looked`, the label `Since Fri, Dec 18, 18:04`, and under it the fetch line. **‹** goes back one look, **›** returns. Day, Week, Month, Year, Custom and By release stay; a period the person picks holds until the next visit.

| When | They see | They can |
|---|---|---|
| A weekend, 70 merges | tab `Merged · 70` if Review opened on another tab; then "70 changes merged · N files", the story, five concepts, at most three "Worth a look", columns by day, groups; not 70 rows | open any change, as today |
| An hour, nothing merged | `none`, then the fetch line, directly followed by Last work; no empty stage | "Go to the latest changes" (exists); `fetchInGit` |
| First visit ever | today's page (Last work, then the most recent day) and one line, `first`, once the mark is written | as today; the new period is not in the list yet |
| Fetch is old, or never ran | the fetch line is always there, with its age, also above 70 changes; no remote at all: no line | `fetchInGit`, only when the open folder is in this repository; else no link |
| The kept commit is not in the branch | `gone`, then the changes dated from the day of the look until today (the existing dated read) | Day, Week, Custom |
| The same, in a shallow clone | `cut`, then the same dated read over what the clone holds | run the command it names |
| The read fails | today's failure stage; the mark does not move | Try again |
| The mark cannot be read or written | today's page, without `first` | as today |
| Only commits Atlas made itself | counts as nothing merged (`atlas-commits.ts`) | as above |

The tab shows a number only for one or more. Zero and unknown both show plain `Merged`, because this computer cannot know that the remote is quiet. Website: none.

## When the mark moves
Rust holds, for each look, the tip commit that was on screen and the time. It keeps three: `earlier`, `base` (where the list starts) and `seen`. The page only reports events.

1. When the list has been drawn, with the window in front, for 10 seconds in all, and the person moved the pointer, pressed a key or scrolled since it was drawn, `seen` becomes the tip **on screen**, never a newer one. It is written then, not on leaving, so a quit loses nothing. While the page stays in front the time is renewed every 10 minutes.
2. The list does not change under the reader: `base` stays for the whole visit, and merges fetched meanwhile join it.
3. When Merged comes to the front (tab, app start, window focus) 30 minutes or more after the last kept time, a new visit starts: `earlier` takes `base`, `base` takes `seen`.

So a glance under 10 seconds moves nothing, a restart within 30 minutes shows the same list, and a window left open over a weekend eats nothing because nobody touched it. If a 12-second look did take the news, ‹ brings it back. 10 seconds, 30 minutes and 10 minutes are ours, unmeasured. On first visit rule 1 applies to whatever day is shown. Later, only this period moves the mark; reading Day or Week does not. Merged must read again on window focus, as Last work does (`useGitAnswer`); the dated read does not today (`use-briefing.ts`).

## Where the mark is kept
App data, a file of its own (`merged-looks/<format>/`), built as `last_place.rs` is: hashed keys, atomic write, 64 folders. Key: open folder, then repository and branch, so two connected code folders have two marks. A folder taken off the list loses its marks. Not inside `last-places.json`: its records refuse unknown fields and it keeps 8 folders. The app has one window. Two Atlas builds at once: the last write wins, and the worst result is a change shown twice or one press of ‹.

**It does not fit the present rule.** `local-first.md` allows the last *map* place in an "only" list. The mark is the same kind of thing (a bookmark that no answer rests on, lost without harm), but reading "map" as "Merged" would be a silent stretch. So: change that bullet to "each folder's last place: map, Merged; lost without harm", and add one decision record that covers the bullet and the narrowing of 3e39dfe1. The always-loaded rules stand at 19,995 of 20,000 bytes, so that file must give up as many bytes as it gains. `docs/ARCHITECTURE.md` "Four things are deliberately not shared" becomes five. The per-concept version (`2026-11-27-when-people-cannot-keep-up.md:505`) still needs a vault file: it says what a person answers for, which others rely on; this mark says only where one reader stopped.

## Copy (`changeBriefing`, new unless noted; the other languages are in `messages/`)
| Key | English |
|---|---|
| `sinceLook` (period) | Since you last looked |
| `since.label` | Since {when} |
| `tabs.mergedNew` | Merged · {count} |
| `since.none` | No new merges in this computer's copy of {branch}. |
| `since.fetched` | Last fetch {when}. What was merged on the remote since then shows after another fetch. |
| `since.fetchedNow` | Last fetch just now. What is merged on the remote after it shows after another fetch. |
| `since.seenBefore` | See the last changes again |
| `since.neverFetched` | No fetch of {branch} is recorded, so merges on the remote may be missing here. |
| `since.fetchInGit` | Fetch in Git |
| `since.first` | Next time, Merged opens on what was merged after this visit. |
| `since.gone` | {branch} no longer has the commit you last saw, as after a force push. This shows changes dated {day} or later. You may have seen some, and changes with older dates can be missing. |
| `since.cut` | This copy of the repository holds only part of its history, and the commit you last saw is outside it. This shows the changes it has from {day}. To get the rest, run git fetch --unshallow. |
| `since.earlier` / `since.later` (‹ ›) | The look before / The latest look |

## For the builder
- Rust finds the set: the kept commit is an ancestor of the tip, then first-parent changes after it, in `ChangeBriefing`'s shape so the digest, Commits & PRs and patches read it unchanged.
- Not an ancestor: `--is-shallow-repository` picks `cut` or `gone`. Tried in a scratch clone: after `fetch --depth 2` the old commit object is still there, so "does it exist" is the wrong test.
- In a shallow clone Git lists the whole tree as the oldest commit's files, and `briefing.rs` has no shallow handling. Leave that commit out of the files here.
- Fetch age: `last_check` in `incoming.rs` reads the checked-out branch; it must be asked about the branch Merged reads. A repository without a remote answers "none".

## Acceptance criteria (all `new`; beside `src-tauri/src/git/briefing/tests.rs` and `ChangeBriefingPage.period.test.tsx`)
1. Given a mark on commit C and 70 later first-parent merges over three days, 3 of them dated before the look, when Review opens on To review, then the tab reads `Merged · 70`; Merged says 70 and stands above Last work.
2. Given those 70, when Merged is in front 9 seconds and Atlas quits, then 70 again. After 11 seconds with a pointer move: 70 again at 29 minutes; at 31 minutes `since.none`, and ‹ shows the 70. After 11 seconds without input: 70.
3. Given nothing new and a fetch 14 hours old, then `since.none` and `since.fetched` with that age both show, and the tab has no number; with no fetch record, `since.neverFetched`.
4. Given a force-pushed branch, `since.gone`; given a clone re-cut by `git fetch --depth 2`, `since.cut`; neither shows a tab number or counts the whole tree as changed files.
5. Given a visit that moved the mark, then `git status` in the open folder is unchanged and the mark's file holds no path; removing the folder from the list removes its marks.

## Out of scope, risks, forecast
Out: a Fetch button in Merged (it needs the connected repository, not only the open folder); a mark for a repository chosen with Change repository; marks per change or concept; any notice outside Review.
**Risks.** (a) Looked is not read: hence the frozen list, the input condition and ‹. (b) The person never reaches Merged: hence the tab number; if that fails, Later 1. (c) Half the list is what they merged themselves: not solved.
**What would make this wrong**: people returning go to Work or Git and never open Review, or learn what landed from the agents' own reports. No replay can show that.
**Falsifier, 2027-01-18.** After the weekends of 9 and 16 January the lead asks the owner what they missed and where they looked. If they changed the period first, or answered from another screen, both times, remove the period and mark. The lead also compares one real return with `git rev-list --first-parent --count <kept commit>..origin/main`, less Atlas's own commits; any difference is a defect. Forecast: 65% kept.
**Later**: 1. one line on Work that opens this period. 2. Fetch in place. 3. "Not by you".
**Owner question**: None.

## Revisions
- 2026-12-25: one order for every period, drawn on this repository's real weekend: period bar, count and story, Worth a look, On the map, Every change, Last
  work. In the order above, the concept cards pushed Worth a look below the first window, and a first visit would have turned the page over on the second one.
- 2026-12-25: `since.none` no longer repeats the time in the bar above it; `since.fetchedNow` was added; the heading Merged is for screen readers where the tab
  already shows it; the calendar is absent in this period, which has no anchor date.
- 2026-12-25: a list drawn when newer merges arrive stands until they are read, and the commit kept is the one it was read at.
- 2026-12-25, after an independent review of the build: the commit kept is the one the drawn list was read at, in the dated lists too; the ten seconds run from
  the first sign of a person in the window in use, not from the drawing; reading any part of Merged renews the visit, which otherwise turned under a reader of
  its commits; without an integration branch each checked-out branch has its own mark.
- 2026-12-25, after a designer who had not seen it tried to refuse the built screen: nothing new leads back to the last list that held something, by name, and
  a quiet visit no longer takes the place of that list; the fetch line says what to do instead of what is missing; in a shallow clone the change that cannot be
  compared is not said to lie outside the map, and one sentence covers both effects of the cut. Left for later: the chart of a single day's bar.
