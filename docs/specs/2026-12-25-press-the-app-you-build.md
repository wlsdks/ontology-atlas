---
title: "Press the app you build: a hand for every agent that leaves your mouse alone"
doc_type: spec
status: draft
area: agents
date: 2026-12-25
decisions: [c0c52617-d997-4159-9a8a-3f960f54fc8b, df337e60-218c-472d-8158-bcbb9774c6b2, 965e1e0e-4e36-441a-9828-938d30dfc9fd]
---

# Press the app you build: a hand for every agent that leaves your mouse alone

## Decision

**Test first, then build small.** An agent of any maker may look at and press **the desktop app the project itself builds**, in the background, through three tools of Atlas's own MCP server. The person
keeps mouse, keyboard and front window. macOS gives the permission to one small helper, never to Atlas. Atlas, not the agent, writes down what each press did. At least six agents have a hand of their own already, so a
hand alone is no lead; the narrow permission, one permission for all agents and the record are.

| Asked for (the owner, 2026-12-25) | Where it went |
|---|---|
| Atlas's own computer use | slice 1, for the app the project builds; other apps are slice 4 |
| Because many people use other agents | *The door*: the same three tools for each, permission asked once |
| Should it be built in the browser? | no: a browser reaches web pages only. The four shared parts of [the browser plan](2026-12-25-press-the-page-and-prove-it.md) are used here |

## Person and moment

A developer of a desktop app has asked an agent for a change and now has to start the app and press through it to see whether it is true.

- *Request*: the table above.
- *Episode* ([experiment](../experiments/2026-12-24-green-tests-then-the-built-app.md)): with 2,980 contract tests green, a fault stopped the main job in 3 of 6 walks through the built app. The walks needed a build of
  Atlas made for this (`pnpm walk`), which no other project has.
- *Episode* (this repository's rules): the tester may not use Computer Use "or anything that prompts the owner" (`.claude/agents/qa-tester.md:44`), and a Computer Use session swallows Escape everywhere
  (`.claude/rules/testing.md:166`). So a hand that takes over the computer was tried here and put aside.
- *Belief, not observed*: that people outside this repository want it from Atlas. They are few: 4% of 25,767 respondents to a 2026 survey call desktop or enterprise software their main work
  ([research](../research/2026-12-25-a-hand-for-desktop-apps.md)). Web pages belong to the browser, phones to their simulators' own tools, terminals to Work.
- No policy brief was read, and the planner's three places were not walked.

## Today

Read at `e02cdc8f`. Atlas has no such function. Its release check reads its own window through macOS accessibility (`scripts/lib/verify-macos/window-accessibility.mjs`). Atlas already knows which processes a task started
and in which folder. The MCP server **has no way to the running app**; the browser's slice 3 builds one, and this plan uses the same.

## Problem and alternatives

| Way | Gives | Costs | Verdict |
|---|---|---|---|
| The agents' own hands: Claude Code, the ChatGPT app with Codex, Copilot, Gemini on the Mac | nothing to build | a permission, an app list and a Stop for each; nothing for the others; no record but the agent's word. Claude Code asks for its permission **on the terminal app, which here is Atlas**, and says that choosing single apps does not work well with it | stays usable; not what Atlas offers |
| Everything written by Atlas on the systems' open accessibility calls | full say; a first probe is 161 lines | menus, tables, web content and three systems are years of small cases: the one read has some 64,000 lines for macOS alone, tests included | the way out for macOS if the next one fails |
| Cua Driver (MIT) | the most complete; all three systems | sends usage figures by default; about 30 closed macOS calls; an optional part under AGPL | loses |
| Orca's helper (MIT) | proven in a rival | part of Orca; its background keys need closed macOS calls | loses; its lessons are used |
| **Atlas's own door, and behind it the open-source agent-desktop (Apache-2.0)** | works through accessibility and leaves the pointer alone by default; three systems; about 5 MB for a Mac; no usage reporting found in its source | young: 1.0 in October, 1.4.1 in December; not tried on macOS 27.3 as far as its texts say | **recommended** |
| Do not build | no new risk | desktop projects keep the agent's word | the answer if slice 0 fails |

**The belief that would sink it:** that accessibility alone, with macOS 27.3 told to allow one chosen app, is enough to read and press a real app, web content included. Others measured that such calls work for a chosen app and that sent
keys and clicks are thrown away. For an app whose window is a web page, as Atlas's own, we found no answer. *Probe and pass line:* slice 0, lines 1 and 2.

## The door and the hand

**Since 2026-12-27 this plan is wider** (record `df337e60`). The hand is our own crate `quiet-hand`, in a repository of its own, taken as
a Cargo dependency pinned to a release and built into the helper. Where this plan says *borrowed*, read that crate.

```
agent -- relay -- door -- desk -- helper -- the app
```

- **A server of its own, `atlas-hand`**, beside the vault's, because an organization's folder gets no vault server. Its tools are `look`, `press`,
  `write`, `set`, `menu` and `key`; a part is always named as the agent read it. There is no picture and no press at a point in the first delivery.
- **The relay** is the bundled MCP program in a mode that only joins the agent to **the door**, one local socket for one agent process. The
  door checks who connects by its process, takes one connection at a time, and asks **the desk** in Atlas, which decides everything.
- **Every act belongs to a turn.** A message sent from the panel opens one as Claude Code takes it up, and the turn is over once Claude Code rests, is stopped or ends. What
  is typed in its terminal opens none, as the panel cannot show it. Without an open turn nothing is read or pressed; a turn that may only read may only look; and an act needs a look at that app in the same turn, by the helper that still lives.
- **Atlas decides, the hand obeys.** The hand gets one app, one part and one act. It is built from pinned source with Atlas, never fetched, and only its background way is used: what would need the person's pointer or a sent key is refused, a part without an action of its own gets a click sent to that app's window alone, only where the app itself says the part lies, and what needs the front window waits for the person's word.
  No agent reaches it directly, so it can be replaced without an agent noticing.
- **The first road is a panel's conversation with Claude Code in the folder**, and Atlas says so on the tab. Terminals in Work and the other agents follow, each by a road of its own to the same door.
- **The helper** ("Atlas Hand") is a signed app of its own inside Atlas, with an identifier that never changes. It starts at the first call, answers only a program signed with its own certificate as Atlas, and ends 60 s after the last one, and before an update replaces it.
  At rest there is no process ([Atlas at rest](2026-12-25-atlas-at-rest.md)).
- **Why not Atlas itself:** macOS charges a program's access to the app that started it. With the permission on Atlas, every command in Atlas's terminals would have it too.

## Which app

**Since 2026-12-27: any app the person has picked**, by its identifier, in Atlas's own window. None is picked at the start, an agent
can only ask, and an app that is not picked is not even read. The rule below still says which copy is meant when a task tests the app
its project builds.

An app belongs to the project when one of three is true: the task started it; its program lies in the project's folder, the task's worktree or Xcode's build folder for this project; or its identifier stands in the project's own files.
It is recognised by its **process and path, never by name**, because an installed copy often shares the name (`scripts/lib/verify-macos/process-lock.mjs:134`).

**Never, also when asked:** the running Atlas and any program that runs an agent, since an agent must not answer its own question; terminals; code editors; password apps and Keychain; System Settings and the system's own permission windows; Finder; browsers.
Someone who builds Atlas may have the new copy pressed, not the one they work in.

## Flow

The owner approved the drawings of this on 2026-12-27.

1. On **Agents › Mac apps** the person picks apps, open or not. macOS is asked there once, for Atlas Hand and every app (revised 2026-12-27).
2. When an agent wants an app that was not picked, the chat asks: **Refuse · This conversation only · Always allow**. The card says that a press is
   real and that Atlas does not ask again before each one. A call waits up to 100 s; after that the agent hears that the person has not answered,
   and the answer, when it comes, sends one visible line that lets the agent go on.
3. While it works, a strip above the message box names the app, the time and each step, with **Stop**. A violet ring lies around the app and a violet pointer goes to each press.
   The person goes on typing elsewhere.
4. **Atlas writes each act down before it is sent and again when it is over**, so an act whose end nobody saw reads as not known, and is never sent again by itself.
5. When the turn ends Atlas looks once more and says what is there. A tick stands only where a text that was written is read more often than in any
   look before it was written, outside the field it went into. Otherwise it says that the screen changed, that nothing changed yet, or that it cannot tell. It never says "works".
6. When the person brings the app to the front, the agent stops touching it until another app is in front, or they press **Go on while I watch**. The agent then has to look anew.
7. **Stop** ends the turn: no further act starts, and one already sent is named. The person's next message, or **Go on**, lifts it. Refuse stands until their next message. A line that Atlas writes lifts neither.
8. When a step needs a real hand (dragging, a context menu, a canvas, a part without a name), the agent is told so, and so is the person, with the reason.

**Two agents.** One app copy has one hand at a time; the second agent hears at once who has it. Copies of two worktrees are pressed side by side, since nobody uses the pointer.

## Safety

| Danger | What holds | What is left |
|---|---|---|
| The permission reaches further than the app | macOS 27.3 can limit the helper to chosen apps; the rule above holds as well | on macOS 14 to 27.2 the system knows only all or nothing, and Atlas says so |
| Words in the app speak to the agent | passed on as quoted data, 80 characters for a name, with their source; only picked apps are reachable | a mark is no wall. In published tests agents followed planted words in 2 to 83% of runs, by model and test. Before a request that read one picked app presses in another, Atlas asks once more; within one app nothing holds it but the record and Stop |
| Passwords, cards | password fields are neither read nor written | a card field looks like any other; so the first question names payments |
| Sending, paying, deleting | they are real, and the card says so before the first act; no act is sent twice by Atlas | the app's name for a button does not prove what it does |
| Another program of the person's uses the hand | the helper and Atlas each check that the other has the same signing certificate and the right identifier, in every build; the door serves only what descends from its own agent, one connection at a time | a program that the agent itself starts, before the agent's own relay has connected, reaches what this conversation may reach |
| An agent adds an app by itself, or turns the hand on | no tool an agent has can do either | an agent's own shell may write over the picks in the login keychain and remove the file that says Off; an Atlas signed with a provisioning profile, which a release is not, keeps both where only it can write |
| The record holds private words | only the steps, how it ended and the one text that was written, cut to 80 letters, kept 30 days in Atlas's folder; what else the app showed stays in memory | what an agent is shown goes to its maker, as everything it reads |

## Updates, signing, stores

- macOS keeps such a permission for the signer and the identifier, so signed updates keep it, as two other makers write for their own helpers. A local build signed ad hoc asks again; contributors need a certificate of their own.
- Permissions given before 27.3 stay as they were, broad ones too. On 27.3 a choice may first hold for 24 hours.
- Atlas is given out outside the App Store and uses private WebKit settings already, so this adds no new bar. No text of Apple was read by an agent for this; a person reads Apple's page on per-app access before slice 1.

## Systems

| | Look and press in the background | Asked by the system | Does not work |
|---|---|---|---|
| macOS 14 and later | mostly; pop-up menus, dialog buttons and Save-like commands need the front (step 8) | accessibility; pictures apart | drag, context menus, canvas; windows out of sight have no picture |
| Windows | yes, by UI Automation | nothing: Atlas's question is the only lock | apps run as administrator; keys while the window is behind |
| Linux, X11 | mostly | nothing | some lists; context menus |
| Linux, Wayland | look and press by name | pictures: the desktop asks | keys; the picture of a single window |

The last three rows come from the hand's own documents and were not run. Work starts tasks only on macOS today, so macOS is first.

## States

Website: none

| State | What the person sees | What they can do next |
|---|---|---|
| Not picked | the card with its three answers | pick it; refuse |
| macOS allows one app and not this one | that this app is missing there | open settings |
| macOS not set, or taken back | `app.needsMac`, with the two steps | open settings; words only |
| App not running, or closed under the hand | `app.closed` | start it; the agent may start it by the project's own command |
| App hangs over 2 s on a question | `app.stuck`; the act counts as unknown, never as done | wait; restart the app |
| Parts without names | `app.unnamed`, with their number: a screen reader cannot use them either | hand that to the agent |
| Largest: over 5,000 parts | the first 5,000, and that there are more | ask for one area |
| Windows, Linux before slice 3 | no button | as today |

## Copy

The approved drawings hold the words, in Korean. They go into the message files `macHand`, `macHandTalk` and `macHandRecord`, and the
other three languages are written from them.

## Slices

| Slice | Alone it gives | Ends when |
|---|---|---|
| 0. One day on a Mac with 27.3 | the answers below | written into the research |
| 1. **The apps the person picked, any agent**, macOS | picking, permission, look, press, write, Stop, the record, kept ways | criteria 1 to 8 |
| 2. On the map | each place says when it was last seen in the app and on which code; **Press it again** as the person's choice, with its warning | own spec |
| 3. Windows, then Linux | the same | criterion 1 on each |
| 4. The pointer lent once, by a press | what a hand from behind cannot do, such as dragging | own spec and decision, only if people ask by name |

**A way may be kept, and is not promised to last.** In this repository only 84% of short labels were the same after 7 days and 67% after
28, so a way will break. Since 2026-12-27 a way that breaks stops before the step that no longer fits, tells what was done, and the agent
does the rest and keeps it anew. On four real apps 39 of 42 goes of kept ways reached the goal without a model, in 2.0 s (median); the
three others stopped before anything was changed, and none was called done that was not
([trial](https://github.com/wlsdks/quiet-hand/tree/main/trials)). These tasks were known by then.

**Slice 0, with its pass lines, fixed now.** [How it is done](2026-12-25-page-and-app-trials-on-a-mac.md) stands apart. A first probe was only type-checked. A sample app each in SwiftUI, Tauri and Electron, and a new copy of Atlas.

1. *The narrow permission holds.* The helper reads and presses the chosen app, is refused by another, and a command in Atlas's terminal has no permission. All three.
2. *Web content answers.* Of 20 things to press in the new Atlas copy, 18 are found by name and do what a click does; 9 of 10 Korean sentences are saved as written.
3. *Nobody is disturbed.* In 50 presses while a person types elsewhere: no change of the front app, no lost letter, no move of the pointer.
4. *It lasts.* After three signed updates of the helper and a new start of the Mac, no new question. macOS may ask again after 24 hours or later; Atlas then says so in one line and goes on from the same step. A person finds and sets the permission within 2 minutes.
5. *Fast and gone.* A look at 500 parts in under 1 s; no process 60 s after the last call.
6. *Any agent, and far enough.* Claude Code, Codex and OpenCode each finish three tasks with the same tools. Of 20 ordinary tasks over the sample apps, 14 reach their end with the app behind and 17 with step 8.
7. *Is it better?* The same 20 tasks with Claude Code's own function under **Choose Apps**. If that does them as quietly, only the record is worth building.

If 1 or 3 fails, it is not built. If fewer than 14 tasks of line 6 reach their end, nor is it: a hand that stops at every menu is what the owner calls "can it not even do this". If only web content fails, apps drawn by a web page go to the browser's view and native apps go on. If only the borrowed hand fails, the probe is grown into Atlas's own.

**Measured the same evening:** lines 1, 2, 3 and 5 passed. Line 6 was missed by the borrowed hand; line 4 held for updates only; line 7 and the other agents of line 6 were not judged.

## Acceptance criteria

1. **The right copy.** Given an installed app and a new copy of the same name, when the agent presses, then only the new copy changes. *Built app, new.*
2. **The record does not take the agent's word.** Given an agent that says "done" and never pressed after its last edit, then the task says not looked at since the last change. *Rust test, new.*
3. **Never means never.** Given each kind of app on the list, and the running Atlas with a question open, when an agent asks for it, then nothing is read or pressed and the reason is said. *Rust test and built app, new.*
4. **Hands off.** Given a run of ten acts, when Stop is pressed or the app comes to the front, then no act starts later. *Built app, new.*
5. **The person's hands stay theirs.** Line 3 of slice 0, again in the built app, and the rows of *Atlas at rest*. *New.*
6. **Not picked means shut.** Given an app that is open and not picked, when an agent looks at it, presses it or goes a kept way in it, then nothing of it is read and the answer says that the person has not picked it. *Rust test and built app, new.*
7. **The permission stays with the helper.** Given the helper may press, when a command in Atlas's terminal tries the same, then macOS refuses it. *Built app, new.*
8. **A way that breaks says so.** Given a kept way and an app whose button has another name, when the way is run, then it stops before that step, names it, and is not shown as done. *Built app, new.*

9. **No turn, no hand.** Given a turn that may only read, a turn Atlas started by itself, a call after the turn is over, or an act without a look in the same turn, then nothing is pressed and the answer says why. *Rust test, new.*
10. **Nobody else.** Given another program that starts the helper, or connects to the door beside the agent, then it gets no answer. *Built app, new.*

## Risks

1. **macOS changes again.** The rules changed in 27.0 and in 27.3. The hand can be replaced and the release check on `macos-15` cannot see 27.3, so each release is tried by hand on the owner's Mac.
2. **Few people need it.** So it comes after the browser and shares its parts, and slice 4 waits for people who ask.
3. **A young part.** Updates are read before they are taken; its licence text goes with Atlas.

## Forecast

40% that slice 0 passes in lines 1 to 3 and 6. If it does, 50% that in the second week after slice 1 the owner's tasks hold records of presses on 5 days. Read from the tasks' own log on that Mac.

## Owner question

**None open.** On 2026-12-27 the owner left the last ones to the lead, to be decided for the person who uses it. **When a request has read one app and
wants to press in another, Atlas asks once more, also where both are on *Always allow***: Refuse, or This request only. Planted words were followed in 2 to 83%
of published runs and a sent mail does not come back, while the card costs one press in a request that spans two apps. Looking asks nothing more.
It falls if people press it away unread: when in the owner's own use nine of ten such cards are answered within a second, it protects nobody.

The hand was open since slice 0: the borrowed one reached the end of 5 of 20 tasks with the app behind, our own small probe 16 ([figures](../research/2026-12-25-a-hand-for-desktop-apps.md#tried-on-a-mac)).
The owner chose our own on 2026-12-26 (record `df337e60`), which overturns point 2 below.

Decided by the owner on 2026-12-25 (record `c0c52617`), each as recommended:

1. **Reach:** at first only apps the project builds. *Overturned by the owner on 2026-12-27: any app the person has picked.*
2. **Hand:** the open-source agent-desktop, behind Atlas's own door.
3. **Order:** after the browser's first slice, and only if slice 0 passes. *The owner asked for it on 2026-12-27 without waiting for the browser.*

## Revisions

- 2026-12-25: first draft, then a review that took it to be wrong. It removed pressing again by itself, added recognition by path and by the project's own identifier, found that a window behind cannot do pop-up menus, dialogs and Save-like commands (step 8 and line 6), and added the comparison with Claude Code's function.
- 2026-12-25: the owner decided the three questions; how slice 0 is done moved into a page of its own.
- 2026-12-25: slice 0 measured. The hand is an open question again; pop-up menus and dialogs did open with the app behind, against step 8 of the flow, in SwiftUI and Tauri but not in Electron.
- 2026-12-26: the hand is our own crate. Its first version ended 34 tasks on samples in SwiftUI, Tauri and Electron in each of three rounds, against which it was also built. Why presses failed in Electron is known: for about two seconds after accessibility is switched on, Chromium answers "done" and drops them, and the attribute `AXLanguage` shows when that is over.
- 2026-12-27: the owner widened the reach to any app the person has picked, for people who write no code too, and wants the hand inside Atlas with nothing to install apart. The permission stays with the helper: on Atlas itself every command in its terminals would have it. Kept ways came in, with criteria 6 to 8. On apps the hand was not built against it reached 45 of 48 tasks from behind. While it works, a violet ring lies around the app and a violet pointer goes to each press; the hand draws both.
- 2026-12-27: the owner approved the drawings and asked for the build inside Atlas. Three reviews, by the person, by time and by an attacker, were joined in a fourth, which narrowed the plan. The door now knows the turn, which ten of the findings lacked; an act needs a look in the same turn; an act is written down before it is sent; the tick has a stricter rule; the picks moved from a file into the Keychain, where an agent cannot write itself an app; and both sides check each other's certificate in every build, so that no release is the first to run that check. The three `*_app` tools became the six of the hand, without a picture. A hand without Atlas, as an app of its own, was wished for and is not planned.
- 2026-12-27: an independent security review of the joined slices. An act that failed after it was sent is told as not known, never as not done. The running app has to meet the signing requirement kept with the pick. Opening an app is an act with a line in the record. The yes for a second app covers the apps read when it was asked, in that request. A click sent to the app's own window stays, held to where the app says the part lies.
- 2026-12-27: a trial in a keychain of its own showed that another program can write over the kept picks, and that the access list does not tell who wrote them. Since macOS 27.3 the person can let the helper reach chosen apps alone, and then a planted pick reaches no further; where it may reach every app, nothing holds it. So the build switch stays off in releases until the picks lie where only Atlas can write, for which the data protection keychain with an access group is to be tried first.
- 2026-12-27: the first trial with the real helper changed how the permission is given. The owner wants what other tools of this kind have: one registration that holds for every app. So the way shown leads to macOS's permission for the whole Mac, and which app an agent may use is asked by Atlas alone; macOS's list of chosen apps stays possible, and the page says that each new app then needs another visit. The cost is the second wall of macOS 27.3: a planted pick is no longer held by it. The switch therefore stays off in releases until the picks lie where only Atlas can write. Seen on macOS 27.3.0: a helper that asks is neither listed nor asked about, and stands under the plus as a recent request; an app added by hand is set to "Ask First", for which macOS shows its own window; an app that was not chosen gets no window; the entry held after a new build with the same certificate and identifier. Calculator was pressed from behind to 78 + 5 = 83. Blender shows only its window and three window buttons, so the hand can press nothing in it. An entry with chosen apps has no switch for the whole Mac: the person removes it and adds it again. Stop in the middle of 17 presses left Calculator at 123, and nothing followed. A real Claude, asked in plain words for 1250 times 12, found the hand, asked for Calculator, pressed it out and answered 15,000 in 31 s. Not tried yet with the real helper: two apps in one request, and the permission for the whole Mac.
- 2026-12-27: a panel now talks with the person's own Claude Code in a terminal, so the hand moved there. One door a run; it opens to the program that leads its terminal, never to the shell. Where Atlas asks before every write, an act goes only with an answer given in Atlas: one given in the terminal, or one Atlas cannot match to a single call, leaves the door shut. No hand comes with a repair, a round, a run without tools, Codex, or where the folder's `.mcp.json`, one above it or `~/.claude.json` names a server `atlas-hand` or cannot be read. Tried with stand-ins only, not yet with a real Claude Code.
- 2026-12-27: three reviews of the hand in the panel's talk. An agent is lent `write`, `set`, `menu` and `key` beside `look` and `press`, and each counts as an act. A look opens a closed app only in a turn that may act by itself. "This chat only" ends when the chat's agent ends. A turn that ends in any way calls back its own act where that still waits in the helper, and leaves another chat's alone. What the person writes next closes the questions of that chat which they passed over. A look that took too long is not asked twice. After a pick, and while macOS's page is open, Atlas asks macOS by itself. An opening tells the chat whether its agent has the hand, and by which file another server has its name; that is looked for in the settings folder of each account Atlas knows. A helper agent has no hand: Atlas reads in no report of Claude Code which message a helper's call belongs to, so one left from a stopped turn could act in the person's next one. The chat says when it has no hand and why, a turn's steps stay in sight once it is over, and an app that is not Apple's shows its identifier. The record on this disk proves nothing against another program of the person's, which the rule now says.
- 2026-12-27: the owner opened System Settings from Atlas and took that for the end. So a small window of Atlas now stands beside it while the permission is missing, and shows in pictures what to press; the steps in the chat and on the Mac apps tab name all five confirmations and the last Allow. It presses nothing, takes no keyboard, follows the window, and says that the work goes on only while a call waits for the permission. Seen drawn into pictures, not yet beside the real System Settings.
- 2026-12-27: the person can turn every agent's use of the Mac off and on, for now on the Mac apps tab and, where an agent has just wanted an app, over the message box. Off refuses every call before the helper hears of it, stops what runs as Stop does, closes open questions and ends the helper, so the light round the app goes. It stays off over a restart. What was stopped does not go on by itself once it is on again: the person writes, or lets it go on. Where the disk does not keep it, Off holds until Atlas ends and the page says so. No trouble with Atlas's own act log holds Off or Stop back. An app it was stopped in says so over the message box, with the press that lets it go on. The small window with the same switch, always on the screen, and its keys come next. Tried with planted parts and a faked desk only, not yet in the app.
- 2026-12-27: the small window with the same switch is built. It comes once the first app is picked and stands at the bottom right of what the Dock leaves free: the width of the Dock cannot be read, since its only window covers the whole screen. It says where an agent works, what it did last and what waits, takes no keyboard, and over an app in full screen it is there only while an agent works or waits. Control-Command-Period does what its switch does, through Tauri's own plugin and with no permission; the page names the keys only while macOS gives them. A second press right after Off does not turn the hand on. It can be hidden on the Mac apps tab, which turns nothing. Seen drawn into pictures, not yet on a real screen.
- 2026-12-27: a review of the small window, repaired. The keys turned the hand on again where the window was out of sight, as over an app in full screen: they now turn it on only once the person could see for 1.5 s on this screen that it is off, else they show it, and for 4 s after each turn it is shown over full screen too. Off, Stop and the switch on the page wrote their line before anything stopped, so a disk that hung kept an agent going; what runs is now stopped first. An agent at work comes before one that waits, whose question or missing permission is a dot on the icon, so Off is always in reach. It says "Stopping" until the helper has answered for an act that was out. While an act is with the helper it names that act as under way, where it said the agent was looking. Seen on a real screen before these repairs; how macOS tells that the window is covered is not yet seen on a real one.
- 2026-12-27: the picks and Off move into a keychain group of Atlas's own, record `40771278`. An Atlas signed for it keeps both in the data protection keychain, in a group of its own signature; removing the file turns nothing on, and an item that cannot be read, or is missing while there are picks, counts as off. Whether macOS guards the keychain's database file against a delete or an older copy is not checked. A trial or a walk keeps the login keychain and the file. A release built with the hand is signed only with a provisioning profile that fits, and a workflow's build without the entitlement offers no hand. Built and tested with stores in memory and planted text; not yet tried with a real profile, which the owner makes.
- 2026-12-27: one switch allows every app, record `44b705f2`. The page, now called Atlas Hand like the program macOS lists, opens with the macOS step and its one press, with nothing picked. Whether macOS allows the hand can only be told by the running helper, so after each start of Atlas it is not known until an agent uses an app or the person presses: the page then says that it was not checked where the last kept turn went through, and that it is still to be set up where there is none. With every app allowed the list to pick from is folded away and the apps agents used stay in sight. Settings › Agents leads there and says how the hand stands. Tried with planted parts and a faked desk only, not in the app.
- 2026-12-27: repairs after the review of every app. Off holds in memory before the keychain, the act log or a signature is asked, and says when it was not kept. A no of the person goes before a wider or earlier yes, in that conversation, until a yes to that very app. The list of apps that run commands grew from Blender and GIMP by 15 beginnings of identifiers, read in Obsidian on a Mac and in the public source of the others; Microsoft Office was not confirmed and is not on it. The page says that a look into a second app is not asked about.
- 2026-12-29: releases have the hand, without a provisioning profile, record `fa353794`. The owner asked why it was not in 2.19.0 and wants it given at once, as other tools of this kind do with macOS's permission alone; Orca's helper, installed on the same Mac, holds no profile either. What the profile would have held is said in the table of Safety. The way with a profile stays built and is used where one is named.
