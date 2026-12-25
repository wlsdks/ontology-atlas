---
title: Build the same thing once, when many agents work at the same time
doc_type: idea
status: draft
area: harness
date: 2026-12-19
description: "Harness shows what parallel agents build again for nothing, names the one setting or tool that stops it, and proves that the change cannot return another folder's result."
---

# Build the same thing once, when many agents work at the same time

**In one minute.** When several agents work at once, each gets its own copy of the project. Each copy
downloads, builds and checks the same things again, so the fans spin, the disk fills and every new
agent waits minutes before its first test. Most build tools can already share that work. The sharing
is often switched off, or nobody knows it exists, and no build tool sees all the copies and all the
agents together. Atlas does.

**Recommended:** Atlas does not become a build cache. It shows what is built again for nothing, names
the one switch or tool that stops it for this project, hands that job to the person's agent, and then
runs a proof a person can understand: break something in one copy, and check that the other copy does
not break. It measures before and after on that computer.

**The strongest argument against it:** this field is crowded and moving fast. For Rust, one free tool
released between August and today already shares, seeds, takes turns and cleans up. A person who
installs it needs no screen from us. The idea stands only if people do not know which tool to turn on,
do not dare to, and cannot tell whether it worked. Nobody has been asked yet.

**Words.**

- A *worktree* is one more working copy of the same Git repository. Each agent gets one, so that two
  agents do not edit the same file.
- A *build folder* is what a build tool leaves behind (`target`, `node_modules`, `dist`). It can be
  made again.
- *Reuse* (a *cache*) is taking a result made earlier instead of making it again.
- To *seed* a worktree is to give it another worktree's results before its first build.
- *Outside code* is the libraries a project downloads. It does not change under one version. *Own
  code* is the project itself, and it differs in every worktree.
- A *wrong result* is what must never happen: the tool says "nothing to build" and runs another
  worktree's code.

## Person and moment

1. **A developer who hands work to three or more agents at once** (the person of decision 1c8b10e1).
   They start a fourth. It installs, builds for two minutes, then waits for the others. The disk
   warning appears the same week. They delete folders by guess.
2. **Someone who builds with agents and does not know what a cache is.** The Mac is loud and slow.
   They think they need a bigger computer, or fewer agents.

**What was observed.** One person, the owner, on this repository, and they asked for this on
2026-12-19. No one else has been watched.

**What the screen must answer, in their words:**

1. What is being made again for nothing?
2. What does that cost me?
3. What can safely be shared?
4. What did sharing save today?
5. What may I throw away?

**What they do today.** They run fewer agents, buy a bigger disk, delete folders, or ask an agent to
"make the build faster". The last one can go wrong without any sign, as the next section shows.

## Measured on our own computer

One Mac with 18 cores, 2026-12-19, other work running, one run each. These are our figures and would
never be shown to anybody else as theirs.

**Time.** The first whole Rust test build in a new worktree:

| Start | Time | Processor time |
|---|---|---|
| Empty | 2 min 24 s | 567 s |
| With the outside code taken from another worktree (3 s, almost no new disk) | 1 min 1 s | 369 s |

**The wrong way is easy.** Taking the *whole* build folder also worked in seconds. Then the build tool
said there was nothing to build and ran the other worktree's old code. Cargo decides by file times
whether our own code is current, and the copy looked newer. So the hard part, and the value, is to
know what is safe to share and to prove it.

**The same outside code, many times.** Seven worktrees had a Rust build folder in the same layout.
Together they held 8,080 built pieces of outside code, of which 3,203 were different. The other 4,877
(60%) repeat a piece another worktree has. This is the most that could be saved, because some of them
had already been taken from a neighbour. Counting them took 0.3 s and opened no file but the lock
file.

**The size a computer reports is not the size you get back.** A Mac can let two files share the same
space until one changes. We asked the file system how much of each folder is held by that folder
alone:

| | Reported | Held by that folder alone |
|---|---|---|
| Eleven `node_modules` folders | 6.2 GB | 0.1 GB |
| Eight Rust build folders | 148 GB | 111 GB |
| of which the main checkout | 75 GB | 61 GB |

A cleaner that offers to free 6.2 GB of `node_modules` would free almost nothing, and the next agent
would install them again. The right column is the least you get; deleting two folders that share only
with each other frees more. The walk over 890,000 files took up
to 10 s a folder and 46 s for all. Of the tools below, uv counts this way for its own store in a
preview, and mbx says that its sizes can differ from what is freed. The others do not mention it.

**Other waste seen the same days.** An out-of-date helper program made each test wait 15 to 30 s.
554,000 leftover test files lay in the temporary folder. 54 builds of one helper program in three days
became one build per set of inputs (33 s to 0.28 s). A check that had passed on the same inputs is no
longer run again (a Rust crate 38 s to 4 s, a browser test file 23 s to 3 s). Two heavy steps at a time
finish 8 to 14% more work a minute than one; three or four finish no more than two
(`docs/engineering/verification-techniques.md`, `docs/specs/2026-12-12-shared-machine-resources.md`).

**What this killed**

1. *"Copy the build folder for every new worktree", as a general button.* It returned wrong results.
2. *Cleaning as the headline.* It treats the symptom, others do it well, and the sizes mislead.
3. *One figure for waste taken from folder sizes.* For `node_modules` it is about sixty times too large.
4. *Our own shared store for compiled code.* At least three exist and are free.

## What others already do

Read on 2026-12-19, on their own pages. Nothing is copied. Sizes and speeds are theirs.

| Tool | What it already solves | Where it stops |
|---|---|---|
| [mbx](https://docs.rs/crate/mbx/2.3.0) (MIT, 2.3.0 today; [introduced](https://jdx.dev/posts/2026-09-05-introducing-mr-boxington) 5 Sep 2026) | Rust: one store for all worktrees, seeds a new one with outside code only, one pool of compiler slots for all builds, cleans up by age and disk, previews a clean, explains a miss. **This is our problem, solved, for Rust.** | Rust, with a guide for C and C++. The person must know it exists. It sees builds, not agents. |
| [kache](https://docs.rs/crate/kache/2.5.1) (Apache-2.0, 2.5.1, 7 Dec 2026) | Rust, C and C++: shared by content, with stats and a check command | The same |
| [sccache](https://github.com/mozilla/sccache) | Older shared compiler store | By default paths must match, so worktrees miss; a setting strips them |
| [pnpm](https://pnpm.io/git-worktrees) | A shared package folder; a new worktree's install is mostly links | One setting, and the warning that agents sharing it must trust each other |
| [uv](https://docs.astral.sh/uv/concepts/cache/) | Python: one stored copy of each package, linked into environments | Python only |
| [Turborepo](https://turborepo.dev/docs/core-concepts/caching) | Shares results between worktrees by itself | Switched off by one old setting (`cacheDir`); a stored file that names a folder can point at another worktree |
| [Nx](https://nx.dev/docs/kb/change-cache-location) | One store per project for every copy, by itself | Switched off by `cacheDirectory`; not used where the folder cannot be written, as in some agents' sandboxes |
| [Next.js 16.3](https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopackSeedCacheFromWorktree) | Seeds a new worktree from the latest one | Experimental and off |
| [Gradle](https://docs.gradle.org/current/userguide/build_cache.html) | One store for every copy on the computer | Off; a forgotten input gives a wrong result |
| [Bazel](https://bazel.build/remote/caching) | One folder for every copy | Off; does not see a compiler outside the project |
| [Xcode 26](https://developer.apple.com/documentation/xcode-release-notes/xcode-26-release-notes) | A compiler store | A build setting; we found no statement about worktrees |
| [Cargo itself](https://goals.rust-lang.org/2026/cargo-cross-workspace-cache.html) | A store across projects is an accepted goal for 2026 | Nightly first, simple libraries first, stable later |
| [Worktrunk](https://worktrunk.dev/step/) (MIT or Apache-2.0) | Copies ignored files into a new worktree without using new disk | For Rust it advises the whole `target`. A plain copy of that kind is what gave us the wrong result. We did not test Worktrunk itself. |
| [Claude Code](https://code.claude.com/docs/en/worktrees), [Codex](https://learn.chatgpt.com/docs/environments/git-worktrees), [Conductor](https://www.conductor.build/docs/reference/scripts) | Make the worktrees; copy listed files; run a setup script; Codex keeps the newest 15 | Codex's page says each has its own dependencies and caches. None shows what is repeated. |
| Cursor's prepared cloud environments | A saved machine each agent starts from | In the cloud. Its pages moved while we read, so this rests on search results only. |
| [Agent Task Queue](https://engineering.block.xyz/blog/the-missing-piece-for-local-ai-development) (Block, Apache-2.0, 14 Jan 2026) | Agents' heavy commands take turns | One at a time, and an agent may go around it |
| [poo](https://github.com/morajabi/poo) (MIT) | A Mac app and command that finds worktrees and build folders that repeat, skips those in use, backs up and cleans | Cleans after the fact; does not stop the repeat |
| [Dev Drive](https://learn.microsoft.com/en-us/windows/dev-drive/) (Windows) | A disk for builds where copies share space | Windows |

**Where using them is better than building.** Rust: mbx or kache. Packages: the package manager's own
shared folder. Repeated results in a JavaScript workspace: Turborepo or Nx. Cleaning: poo, or Atlas's
planned clean-up, which must then show the honest size. **Atlas should point to them by name.**

**What no build tool has, and Atlas could**

1. **It sees everything at once.** Every worktree Git lists, every agent session in it, the load each
   one makes by kind of program (Workshop reads this now), and every check on the path (Harness reads
   this now), in any language.
2. **It can say "you already have this, switched off".** Seven of the tools above share work only after
   a setting, or stop sharing because of one. The setting is in a file Atlas can read.
3. **It can prove safety in a way a person understands.** Tools explain their keys. None says "I broke
   something there, and here it stayed whole".
4. **It can say what it saved without selling.** Before and after, on that computer, with the number
   of builds counted.

## Ways to do it

| Way | Gives | Costs | Verdict |
|---|---|---|---|
| **A. Nothing.** Point to mbx and poo in the guide | Most of the saving for Rust, today | The person must come looking, and know the word cache | The one to beat |
| **B. Show the repeat, name the switch, let the agent turn it on, prove it** | All five questions for every language where a tool exists | A table of tools that goes stale and needs care | **Recommended** |
| **C. Atlas seeds new worktrees** | Works with no tool installed | Atlas writes in other folders, and owns every wrong result in five languages. Cargo's folder layout is not a promise. | Only for a language with no tool and only after B. None today. |
| **D. Atlas makes agents take turns** | A calmer computer | Works only if the agent asks first. Improve already proposes this habit; Block's queue and mbx already do it. | Leave it with Improve; add the tools' names there |
| **E. Never run the same check twice, across sessions** | Large: our own figures above | Needs to know everything a check reads. We keep that list by hand for this repository. | Not for other people's projects. Name Turborepo, Nx, Gradle or Bazel, which have the list. Counted on 2026-12-25: 10 to 17% of the unit test time our agents typed ([the count](only-the-tests-that-matter.md)). |
| **F. Clean with a preview** | Disk now | Already planned (`docs/specs/2026-12-17-dev-environment.md`, slice 3, at Workshop's load indicator) | Not a second one here; give it the honest size |

**What belongs where.** Harness answers "is this project set up so that work is shared?" It changes
rarely. Workshop answers "what is happening now?": the load, who is building, what may go to the
Trash. So the repeat and the switch are in Harness; turns and cleaning stay in Workshop.

## The smallest first slice

For someone who has never heard of a cache, one sentence and one button are enough:

> Your 6 worktrees each built the same outside code. The next one will do it again.
> **Ask an agent to share it**

The first slice does this for **two** kinds of project only, Rust and JavaScript packages, because we
can count the repeat there without running anything. Every other language Atlas recognises shows its
real disk use and "Atlas cannot tell yet whether this is repeated".

1. When the person opens Harness › Checks in a repository with two or more worktrees, the Tools stage
   (specified, first on the path) has one more part, **Shared between worktrees**. Reading starts only
   now and runs no program but Git.
2. Atlas shows one row for each kind of build folder: how many worktrees have one, how much is the
   same, what it holds on disk, and whether sharing is on, off or unknown.
3. When they select a row, they read in one sentence what is repeated, what would share it, what that
   tool is and who makes it, and what could go wrong.
4. When they press **Ask an agent to share it**, the request fills the conversation. It names the
   setting or the tool, the files it may change, and the proof below. Nothing is sent until they press
   send. Installing a tool follows the Tools spec's own press, never this one.
5. The agent changes the setting on a branch and runs the proof. The person merges.
6. When the files on main show the setting, the row reads **On**. Atlas counts worktrees made after
   that moment, and says what the next one still built again.
7. **The proof fails.** The request tells the agent to stop, put the setting back and say what
   differed. The row reads `proof.failed`, and the button offers the next option.
8. **The evidence is missing.** Where Atlas cannot see the layout, the row says so. It never says
   "nothing is repeated".

### The proof, which a person can read

The agent makes two new worktrees, A and B, away from everybody's work.

1. With both made, it breaks one line of own code in **A** so that one test fails, and builds A.
2. In **B**, which is unbroken, it builds with sharing on and runs the same test. It must **pass**.
3. It repeats the other way with two fresh worktrees: B is built first, and the broken test in A must
   **fail**.
4. It changes one outside library's version in A. B must still use the old one.
5. It builds B once more without sharing. The tests' names and results must be the same.

Steps 1 to 3 are the fault we met, and the order matters: it appears when the other worktree is built
after this one was made, because then its results look newer than this one's code. Then both worktrees are removed. Our own seeding script, being
built now, uses the same planted fault, so its cases are the acceptance cases here.

**What the proof cannot show.** It tries one line and one library. A build step that reads something it
does not declare, such as the date or a file elsewhere, can still give a wrong result later. So the
row says when it was proved and with which version of the tool, and reads "Prove again" after either
the tool or the lock file's format changes.

## The main screen

```text
 Harness    Improve   Context   Guardrails   [Checks]   Conflicts
 -----------------------------------------------------------------------------------------
  [Tools] ----- Edit ------ Commit ------ Push ------ Pull request ------ After merge
 -----------------------------------------------------------------------------------------
  Shared between worktrees                       | Rust build
  6 worktrees of this project                    |
                                                 | Your 6 worktrees each built the same
  Made again in every worktree                   | outside code. The next one will do it again.
  > Rust build             in 6      111 GB      |
                                                 | What would share it
  Shared                                         |   mbx, a free tool. It keeps one copy for
    JavaScript packages    in 6      0.1 GB      |   all worktrees and leaves your own code
                                                 |   separate.
  Not known                                      | What could go wrong
    Website build          in 3      1.2 GB      |   A worktree could run another one's code.
                                                 |   The agent checks this before you merge.
  Sizes are what each kind holds by itself.      |
                                                 | [Ask an agent to share it]
```

The figures are an example. Someone new reads one heading and one button. A developer opens the
setting, the file and line it is in, the proof and the list of worktrees.

**Why in Checks.** "Before the first check can run" is the start of the path a change takes, and the
Tools stage is where that is already planned. A sixth tab would hold one list that changes twice a
year. If the Tools stage is dropped, this part becomes a row in Improve.

## States

The website shows Harness's app-only page in every state. In the macOS app:

| State | What the person sees and can do |
|---|---|
| No repository, or no permission to read it | Harness's existing stage that connects one |
| One worktree only | `one`; no figures, no button |
| Reading | Rows appear as each folder is read, `reading` with {done} of {total}; leaving stops it |
| Too many files to count | The row says `tooMany` with what was counted; no guess |
| Repeated, a switch exists | `off`, the setting's name, **Ask an agent to share it** |
| Repeated, a tool must be installed | The same, with the tool, its maker and licence; the Tools stage installs it after its own press |
| Repeated, nothing known shares it | `noTool`; no button |
| Shared already | `on`, with the file and line that say so |
| On in the file, but the repeat goes on | `onButRepeats`, **Ask an agent why** |
| Switched off by a setting in this project | `turnedOff` with file and line |
| Proof not yet run, or out of date | `proof.none` / `proof.old`, **Ask an agent to prove it** |
| Proof failed | `proof.failed`; sharing is named as unsafe here |
| No agent connected | The button opens Agents |
| A worktree disappeared while reading | It leaves the count; nothing is said |
| A folder cannot be read | `unreadable` with its path; other rows stay |
| Not macOS | Counts as above; real sizes read `sizeUnknown` |
| Largest | 40 worktrees, 300,000 files a folder, the limit the planned clean-up uses |

## Words on screen

English only here; the Korean draft is kept for the spec.

| Key | Where | English |
|---|---|---|
| `title` | Part heading | Shared between worktrees |
| `count` | Under it | {n} worktrees of this project |
| `group.again` / `.shared` / `.unknown` | Headings | Made again in every worktree / Shared / Not known |
| `row.in` | Row | in {n} |
| `size.note` | Under the list | Sizes are what each kind holds by itself. The Finder shows more, because worktrees can share the same space. |
| `detail.again` | Detail | Your {n} worktrees each built the same outside code. The next one will do it again. |
| `detail.part` | Detail | {same} of {total} built pieces are the same in another worktree. The rest is your own code and older builds. |
| `detail.what` / `.risk` | Detail | What would share it / What could go wrong |
| `risk.body` | Detail | A worktree could run another one's code. The agent checks this before you merge. |
| `ask` | Button | Ask an agent to share it |
| `ask.reach` | Under the button | The agent changes {files} on a branch, builds in two new worktrees and removes them. What it reads goes to its provider. Nothing is sent yet. |
| `one` | Empty | One worktree. Nothing can be repeated. |
| `reading` | Status | Reading build folders, {done} of {total} |
| `off` / `on` | Row | Sharing is off / Sharing is on |
| `turnedOff` | Detail | {tool} would share this by itself. {setting} in {file} turns it off. |
| `onButRepeats` | Detail | Sharing is on since {date}, but {n} newer worktrees built the same again. |
| `noTool` | Detail | Atlas knows no safe way to share this. |
| `tooMany` | Row | Over {n} files, not counted further |
| `sizeUnknown` | Row | Real size not known here |
| `proof.ok` | Detail | Checked {date} with {tool} {version}: a fault in one worktree did not reach another. |
| `proof.none` / `.old` | Detail | Nobody has checked this yet / {tool} changed since the check on {date} |
| `proof.failed` | Detail | A fault in one worktree reached another. Do not share this here. |
| `saved` | Detail, later | Since {date}: {n} new worktrees. First build {before} before, {after} now, on this Mac. |
| `saved.early` | Instead of it | {n} new worktrees since {date}. Too few to compare. |
| `unreadable` | Row | Atlas could not read {path}. |

## What is read, kept, sent and written

| | |
|---|---|
| Read | Git's list of worktrees; in each, the names and sizes of known build folders, and for Rust the names of the pieces inside; lock files; the few settings files in the table of tools. No source, no file text from a build folder. |
| Run | Git only. No package manager, no build, no tool's own status command: they can run the project's programs. |
| Kept | Nothing. Everything is read again. Later, for the comparison, one line per new worktree on this computer: when it was made, whether sharing was on, how long its first build took. Deleted with the folder's state. |
| Sent | Nothing by Atlas. The request and what the agent reads go to that agent's provider after send. |
| Written by Atlas | Nothing, in any slice below. The agent changes the project's settings, in a change the person merges. Undo is undoing that change; the shared store itself can be deleted at any time and is made again. |

**Which exception it needs.** Reading build folders in every worktree is not allowed today. The
fourteenth exception (`.claude/rules/surface-exceptions-workshop.md`, specified, not built) covers
sizes in worktrees of sessions Workshop hosts, and the Tools spec already asks to widen it to every
listed worktree. This idea needs that widening plus: the piece names for Rust, the settings files, and
the read from Harness. One decision record for all three. Because Atlas writes nothing, no write
exception is needed. Way C would need one, with a log line before the act and an undo.

## Where the work runs

Rust, at background priority, one folder at a time, only while the part is open. It stops when the
person leaves. On our computer, which is a large case, names took 0.3 s and sizes 46 s; so counts show
first and sizes fill in. It must never start while the computer is busy by the rule Improve uses
(memory normal, under half busy). The table of tools is data with a date and a source link for each
row; a test opens a small project for each row and checks that the setting is read as on and as off.

## How automatic it can become

| What | First | Can become automatic | What still asks |
|---|---|---|---|
| Seeing the repeat | On opening | Once a day, quietly, as Improve's check does | Nothing |
| Turning sharing on | A press, a send, a merge | No. It changes how the project builds for everybody. | Always |
| Proving it again after an update | A press | Yes, once allowed, when the computer is idle | The first permission |
| Seeding each new worktree | — | The tool does it by itself once on. That is the point: after one merge nobody presses anything. | Nothing |
| Heavy steps take turns | Improve's note | The tool's own pool | Installing it |
| Cleaning | Workshop's press | Only folders of worktrees Git no longer lists, to the Trash, once allowed | The first permission, and always for anything in use |

## Slices, and what each proves

| Slice | What a person gets | What it proves, or we stop |
|---|---|---|
| 0. By hand, no screen | Nothing | Turn on mbx here, run the proof, compare ten new worktrees before and after. If our own script is as good, say so. Ask five people who run three or more agents whether they know their tool can share. |
| 1. The repeat and the switch, Rust and JavaScript packages | The screen above, the request, the proof | People learn something they did not know, and turn it on |
| 2. What it saved | Before and after per new worktree | The saving is real on computers that are not ours |
| 3. More languages | Gradle, Turborepo, Nx, Next.js, Python, Xcode, one at a time, each with its own proof run by us first | The table can be kept true |
| 4. The honest size in Workshop's clean-up | Cleaning says what is really freed | Can ship on its own before slice 1 |

Slice 4 is worth doing whatever happens to the rest: the planned clean-up would otherwise promise
space that does not come back.

## Acceptance criteria for slice 1

1. **The moment.** Given this repository with five worktrees in the installed app, someone who does not
   know the word cache opens the part and says within 30 seconds what is made again and what to press.
   Recorded walk. *Fails if* they answer with a size only.
2. **The count is true.** Given fixture worktrees with a known overlap, including one library in two
   versions and one project library with the same name, the counted repeat equals a hand-made table
   (Rust test). *Fails if* own code is ever counted as shareable.
3. **The size is true.** Given two folders that share all their space, each reads about zero, and after
   one byte range changes it reads that range (Rust test on macOS). Free disk before and after a real
   delete agrees within 5%.
4. **On, off and turned off.** For each row of the table, a small project with the setting on, off and
   overridden is read correctly, and an unknown version reads unknown (Rust test over a case file).
5. **The proof can fail.** Run on a copy of the whole build folder, the request's proof reports a fault
   that reached the other worktree; run on mbx's own sharing, it passes (script, by hand, before
   release).
6. **Nothing runs and nothing is written.** Opening, selecting and leaving start no program but Git,
   change no file in any worktree and make no request (Rust test with a process and file watch).
7. **It costs less than it saves.** On 14 worktrees and 900,000 files counts show within 1 s, the
   window drops no frame, and leaving stops the walk within 200 ms (performance test on the minimum
   macOS version).
8. **Recovery.** Given sharing on and then the change reverted, the row reads off, and a new worktree
   builds from empty with the same test results (walk).

## How we measure that it helps

Only on the person's own computer, only from what was counted there: the first build of worktrees made
before and after, at least five of each, shown as two middle values with the number behind each. Load
differs, so the screen says when it was busy. Never our percentages, and never "you could save".

## Reasons to drop it

1. Of five people who run three or more agents at once, four already share or say the wait does not
   bother them.
2. With mbx on, this repository's new worktrees gain less than 30 s each. Then the repeat is not the
   problem, and our own code is.
3. Two tools in the table change their setting within three months and the screen is wrong each time.
4. Cargo, pnpm and the agents' own apps turn sharing on by themselves. Cargo has it as a goal. Then
   only the honest size is worth keeping.
5. The proof passes once for a setting that later gives a wrong result.

## Questions only the owner can answer

1. May Atlas recommend a named tool made by someone else, and say who makes it? I assumed yes, with its
   licence and more than one choice where there is more than one. Without it, this idea shrinks to the
   size and the switch.
2. The Tools stage and the widened clean-up are specified and not built. Do you want this as part of
   that work, or first on its own? I assumed as part of it.
