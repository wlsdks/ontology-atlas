---
title: Menu bar
doc_type: feature
status: current
area: desktop
routes: []
---

# Menu bar

On a Mac, Atlas puts a compass in the menu bar while it runs, also once its window is closed. The compass says whether a Claude Code
session waits for you, and a small window under it, the panel, says which, and lets you allow or deny a
command of a task. Neither needs Work open. It is the first part of
[the menu bar control tower](../specs/2026-12-25-menu-bar-control-tower.md).

## The icon

It has five drawings, black and clear, which macOS tints for the menu bar.

| Drawing | Means |
|---|---|
| Needs you | a session waits for an approval or an answer; from two on, the number stands beside it |
| Trouble | a session list could not be read twice in a row, or a session failed or is in a state Atlas does not know |
| Working | sessions work and none waits |
| Quiet | every list was read and nothing waits, works or failed |
| Nothing known | no list was read yet, session status is off, or you have opened no folder in Atlas yet |

Everything here is in the language chosen in Atlas's Settings, also right after a start, before the window
opened. Until a window ever opened it is the first language of macOS that Atlas has.

The tooltip and VoiceOver say the same in words, such as "Ontology Atlas, 2 sessions need you".

## The panel

A press on the compass opens a small window under it. The program you work in stays in front. Escape, a
second press, or a click anywhere else closes it. It follows the Mac's light or dark look, not the one
chosen in Atlas, and stands on the Mac's own translucent material.

| Part, from the top | Shows |
|---|---|
| Those that wait | a raised row each, first those that waited before Atlas looked, then the longest wait: the project, the worktree beside it, what is awaited and for how long, and **Open**. A task that asks to run a command is a card, on which you [answer](#answer-a-task) |
| What Atlas can say | nothing needs you; or it cannot tell who waits, since when, with **Read again**; or no folder is open, or session status is off, with a button that opens the place to change it |
| Those to look at | sessions that waited when their list was last read, that may wait, or that failed |
| Working, Idle | one line each with the number and the projects, or, where all of them share one project, that project and their worktrees; a press unfolds the sessions in place of the names, and keeps that project's name. **Idle** is unfolded at each opening, the last to stop on top, each with how long it has been idle. One session alone stands in the line itself. Atlas cannot tell a finished session from an idle one |
| What Atlas did by itself | build cache it cleared under [the amount you set](work-status.md): how many GB more are free, and how long ago. A press opens [This computer](this-computer.md). Nothing stands here otherwise |
| Plan use | on a darker ground: how much of their plans Claude Code and Codex have used, and when each limit starts anew. See [Plan use](#plan-use) |
| This Mac | on a darker ground: how much of the processor and the memory is used and who takes the most, how much of the disk is left, how hot it is, how fast its fans turn, and which programs listen on a port. See [This Mac](#this-mac) |
| The foot | **Open Atlas** and **Quit**; above them, once Atlas is to quit when agents finish, that sentence and **Cancel** |

- **Moru** stands in the first row and shows what it says: he calls while somebody waits for you, has crosses
  for eyes where a session failed, types while agents work, holds a letter where Atlas did something by itself,
  and dozes where nothing goes on. Where Atlas cannot say, he just stands. He takes a pose once, within four
  seconds, and holds it; with Reduce Motion he holds it at once. The other rows keep the small compass, and so
  does the menu bar.
- **Open** brings the window to that session in [Work](work-status.md), in its own project, also when
  another project was open. A session in the background, or in a folder outside Git, is not in Work: its
  row has no button and says where to answer.
- **Times** count while the panel is open. One stands only where Atlas saw the change; a session that
  waited already when Atlas first looked says so, and stands first, since it may be the longest.
  One that worked or was idle already says **earlier**, and stands last.
- **Nothing jumps.** While the panel is open, a wait that ends, fails or can no longer be read keeps its
  row and says which, and what is new joins below the others, also in an unfolded line.
- **Not known is not calm.** While a list cannot be read, the panel says that Atlas cannot tell and when
  it last could.
- **What Atlas did** stands for a day, and longer until you have opened the panel once. Clears that
  follow each other within an hour are one, with the time of the last. A clear you pressed yourself is not
  told, nor one that freed less than 1 GB. It is kept in memory, so quitting Atlas forgets it; the act log
  still has it. This computer shows the disk and the project open in the window, which may not be the one that
  was cleared.
- **Long lists** scroll: the rows inside the panel, and an unfolded line past eight sessions.
- **Names.** Two projects of one name show the folders above them, as many as tell them apart. A long name
  keeps both its ends.
- **Keys and VoiceOver.** The arrows move between the rows, Tab also goes through the buttons of a card,
  Return and Space press, Right and Left unfold and fold. Each row is read as one sentence. With Reduce Motion nothing slides; Reduce Transparency
  and Increase Contrast are followed.

## This Mac

It shows at every opening and stands in its place from the first moment; the processor's figure comes after about
a second. A press on a row opens [This computer](this-computer.md), which says more.

| Row | Says |
|---|---|
| **CPU** | the cores in use of those the Mac has, as a bar with one cell a core. The light part and the name beside it are the session or program that takes the most; **other** is everything else |
| **Memory** | the same in GB, with a cell for every 4 GB, or 16 cells above 64 GB. **Running low** or **Not enough** stands there when macOS says that pressure on memory is high or critical, and not because much is used |
| **Disk** | the GB left on the disk of your home folder, and its size |
| **Heat** | what the hottest of the Mac's own sensors reads, what macOS makes of the heat, and the turns of its fastest fan. **Normal**, **Slightly high** and **Mac may slow down** are macOS's judgement, not one of the degrees: 100°C is normal under load. A Mac that tells neither has no such row, and one without fans has no fan |
| **Ports** | how many are open, and the first of them with the session or folder they run for, or else their program. A press unfolds them: the port, the program, and the session, the folder or macOS it runs for |

- **What is wrong is told apart** by an amber triangle and an amber, bold figure: little memory, little disk
  left, or heat that slows the Mac. A busy processor alone is nothing wrong. Little disk is less than a tenth, or, with
  [an amount to keep free](work-status.md) set, when clearing cannot keep it.
- **The name stays** until another session or program takes a core or a GB more, so two alike do not take turns.
- **It is read every five seconds while the panel is open**, and not at all once it closes. Nothing of it is
  kept or sent. With **Settings › Privacy · data › Memory, CPU, GPU, ports** switched off, none of it is read or shown, and before Atlas's window was opened
  once after this came, neither.
- **No port is stopped here.** This computer does that.
- **Not known is said.** What macOS does not tell reads *Could not be read*; one reading that fails keeps the
  figures before it.

[The decision](../records/decisions/2026-12-28-this-mac-in-the-menu-bar-panel-89b8db28-c9ed-4e17-86f6-4ebdf6feb19f.md)
holds the reasons.

## Plan use

A row for each account of an agent, with a bar for each limit of its plan: 5 hours and the week for Claude, and for
Codex the limits its plan has. Beside each stand the share used and when it starts anew. A press on a row opens
[Agents](agents.md), where the accounts are.

| Agent | Where the figures come from |
|---|---|
| **Claude** | Claude Code tells them to Atlas in a task's terminal, with each answer. An account that told none has no row, nor has one that is signed out or whose folder is gone. Where none told any and a session is listed, one line says that they show once a task in Atlas answers |
| **Codex** | Atlas runs `codex app-server` in your own shell as the panel opens and asks it, once a minute at most while the panel stays open. The usage panel at the foot of the window asks the same way, and the two share the answer. Codex asks OpenAI with its own sign-in; no message is sent to a model, and Atlas reads no sign-in. Where it is not installed, or not signed in with ChatGPT, there is no row |

- **Amber from 85%**, as in Agents, with a triangle beside the name.
- **A figure says its age** once it is five minutes old. Where Codex cannot reach OpenAI, its last figures stay, with
  their age. A limit that started anew since is left out, as its figure is of the one before.
- **Only as the panel is open.** No question begins once it closed; one that began ends by itself, after 8 seconds at
  most, and its answer stands there at the next opening. Codex's figures are kept in memory alone.
- **Settings › General › Plan use** turns it off. Then Codex is not asked, no row shows here, and the usage panel has no
  row for Codex. Before
  Atlas's window was opened once after this came, neither.
- **Other agents** do not show. Atlas lists no figure that an agent's maker gives no way to ask for, and three that
  do, Antigravity, opencode and Copilot, were not tried yet
  ([what each one tells](../research/2026-12-28-how-agents-tell-plan-use.md)).

[The decision](../records/decisions/2026-12-28-plan-use-in-the-menu-bar-panel-106f36e6-6bef-4b63-9dbf-c702495dcbae.md) holds the reasons.

## Answer a task

When the agent of a [task you started in Work](work-status.md) asks to run a command, its card shows the
project, the task, its folder, the whole command and the agent's own note. Under them stand **Allow once**
and **Deny**.

- **All of it or nothing.** Both buttons stand only under the whole command, in at most 12 lines as drawn. A
  hook at the end of a line says that a word goes on in the next, which then stands further in. Hidden and
  reversing characters, spaces other than the plain one and piled-up marks are written as their numbers, such as
  `\u{202e}`. A line under the command says so where it starts outside the task's folder,
  runs outside the sandbox or runs in the background.
- **What keeps Open.** A longer command, one given a setting Atlas does not know, one with a letter that reads
  from right to left, and every other request: a change to a file, a tool, a plan or a choice. The row says
  what kind it is and nothing of what it holds. Beside a command, one line says that there is more.
- **A press that counts.** A button takes a press once it stood in its place for half a second. Return never
  answers: Tab goes to a button and Space presses it. A held key does nothing. Where a part of the card is
  scrolled out of sight, Allow once brings it into sight and sends nothing.
- **What became of it.** The card stays in its place and says *Allowed once*, *Denied*, that it is too late to
  answer here, that nothing was sent, or that Atlas cannot tell whether the answer arrived. *Allowed once*
  means that Claude Code took the answer, not that the command has run. An answer goes on once the panel is closed.
- **One card for each task.** Requests that wait as the panel opens share the card of their task, the oldest
  first. One that comes later joins below the others as a card of its own. Where the row of that session
  stands already, it stays a row until the next opening.
- **Also without session status.** Atlas holds these requests itself, so they show while session status is
  off or a list cannot be read.
- **Nothing is kept.** The words of a request leave the panel as it closes. None of them goes to a log, a notice or the
  menu bar itself.

[The decision](../records/decisions/2026-12-27-answers-from-the-menu-bar-panel-cd4321b8-a007-46d3-9e87-3ffaceeae565.md)
holds the reasons.

## What it reads

It asks for the session lists that Work reads, under the same switch, **Session status** (Settings ›
Work, which the panel opens while it is off): when Atlas starts, a second after a session's file
changed, never oftener than every ten seconds, and every five minutes otherwise. It asks every minute
while one list cannot be read, or after sessions twice changed with no file telling of it, until one
tells again; **Read again** asks at once. Only sessions in folders you chose in Atlas count, in those it made for you, and in the
worktrees of their repositories. The state is kept in memory; no session name, id or text is. Switched
off, the panel shows no session at once.
[The storage rule](../../.claude/rules/surface-exceptions-workshop.md) holds the whole account, and
[the decision](../records/decisions/2026-12-25-session-list-read-for-the-menu-bar-96bb23b0-b84f-49ad-8559-737c159a6a5f.md)
the reason.

## With the window closed

Closing the window leaves Atlas in the menu bar and gives back what the page took. The first time, a line
under the icon says so and names Quit and the setting. **Settings › General › When you close the window**
brings the old way back: there closing quits Atlas.

- **No question.** Closing asks nothing, since what runs goes on and unsent words wait. A line under the
  icon then says how many terminals and chats run and that words wait, for six seconds. Quit in the panel
  and Command Q ask first. The Dock's Quit, a log out and a restart do not, because macOS does not let them.
- **Quit when agents finish.** With an agent running in Work or a chat, and no unsent words, that question
  has a third answer. The window closes, and Atlas quits once no agent has worked or waited for you for 30
  seconds. An agent whose state Atlas cannot read counts as working, and so does a Claude Code you started
  yourself in a task's terminal. Another program of yours is not waited for, nor is a command that Claude Code
  left running behind an ended turn. Opening
  the window or the panel's Cancel takes it back. It is not offered while the session lists are switched
  off in **Settings** or cannot be read, since nothing then tells when Claude Code is done.
- **Coming back.** The Dock or the panel's Open Atlas opens the window at the place you left; Open on a
  session's row opens it at that session.
- **What keeps the page.** Words that end with Atlas, an agent at work, an open terminal, a running schedule, an update
  being installed, a result of [Teach the AI](teach-ai.md) not copied yet, wiki pages being written by the
  model on this computer or waiting for a yes, and a summary under way in Review. The window is hidden then,
  and its page goes once none of them is left. The idle conversation of the agent that runs on an API key
  or a local model goes with the page.
- **Schedules** of the folder that was open still run, unseen.
- **A long wait.** A session that waits for five minutes is told once, by a notice that names its project.
  None is sent while Atlas is in front, nor with **Settings › Notifications** off for waits or for the
  system.
- **The end of a task.** An agent of a task that Atlas started tells of each turn itself, Codex too. Once one has rested
  for three seconds while Atlas is not in front, a notice names the project, how long it took where that was a minute or
  more, and the worktree: after work of any length, or from the length chosen under **Settings › Notifications › Finished** on. One
  that was stopped, failed or is gone is not told of as finished. Where Moru comes out for it, the notice is left out.
- **The end of long work outside Atlas.** With a length chosen there, a listed session that no task holds is told of too, once it
  comes to rest after working that long. The time runs from the first look that saw it at work, up to ten seconds late, waits for you
  included, and stands still while the Mac sleeps. At *Any length*, the default, none is sent for these, since every turn of every
  session would be one. Chats inside Atlas are told of by the page, which holds back what ended sooner.
- **Many at once.** Where four or more that would each get a notice come to rest in one look, one notice says how many and names three.
- **Sound.** **Settings › Notifications › Sound** has every notice of Atlas come with the system's own sound. It is off at first.
- **The Mac stays awake while an agent works**, with that switch on in **Settings › Agents** and the Mac on power. Every 30 seconds
  Atlas looks whether a turn of an agent in Atlas or a listed session works, and only then asks macOS, for ten minutes at most, not to
  sleep for lack of use. Waiting for you, rest and whatever Atlas cannot tell let it sleep, and macOS drops the hold when Atlas
  ends. The display may turn off and a closed lid still sleeps; no setting of the system changes
  ([why](../records/decisions/2027-01-02-mac-awake-while-agents-work-ff851189-4b5b-4c47-a58f-ffcf82f9bfa2.md)).
- **What it costs.** With no agent running and nothing that keeps the page, one process, held by every
  release to 60 MB, 0.1% of a core and one wakeup a second, the icon's 3.4 MB aside
  ([the budget](../specs/2026-12-25-atlas-at-rest.md)).

## Moru on the screen

A session that has waited for you for 30 seconds while another program is in front has Moru come out
above the Dock, in another way each time, and call you; a card over his head says which project
waits, for what, and how many more do.

- **What you can do.** Press him or **Open** to go to the session. **Later** sends him away, and he does not come
  for that wait again. He leaves by himself once the session has its answer, or once you open Atlas. He puts away
  what he holds and is gone within two seconds: with a small jump for joy after **Open** on a wait or on good news, with a heart when the session
  got its answer elsewhere, and with nothing more after **Later** or **Close**. The card folds after 20 seconds; pointing at him brings it back. It stays while the pointer is on
  it or on him, and no time passes while an app in full screen, a locked screen or a screen that sleeps hides him:
  whoever comes back finds it there and has its whole time. To and fro over him with the pointer makes him laugh.
- **When nobody is there.** Hidden for a minute by an app in full screen, a locked screen or one that sleeps, he dozes
  off. Whoever comes back just catches him asleep: he starts up and shows what it is. With Reduce Motion he only stands.
- **How he comes.** Six ways take turns for a wait, for work that ended and for good news:
  - he falls from the compass and rolls over, head over flippers;
  - a door rises, someone raps on it twice from behind, he looks out to both sides and steps through;
  - he hangs on to the edge of the Dock, looks about, ducks and springs up;
  - he falls, opens an umbrella halfway and sways down;
  - a parcel drops from the compass, its lid lifts while he looks out, and he bursts from it;
  - he tears the air open, which then closes behind him. This one comes once in nine times.

  None keeps the card waiting longer than the roll, about two seconds. For a fault and at night he falls and runs over,
  as calmly as before. Nothing of your screen is read or pictured: the tear and the door are drawings in his own
  window. With Reduce Motion he stands there at once.
- **His feelings.** What a wait is for comes first, as soon as the card stands, and then a trick, another one each time:
  a dance, a ball on his head, a song, a fish out of his flipper. From the fifth minute on he stamps, raps hard and then sulks. For a
  session that failed he has tears; for long work that ended he is proud and does a trick. Those two ask for nothing,
  and while he stands he shows it again every 3 seconds or so; he goes after 14 seconds in sight, or at once where nobody sees him and a session needs you.
- **What a wait is for** he shows as well: a sheet held up for an approval, a question mark over his head for a
  question.
- **While he waits on** he stands, and every 9 seconds holds up what it is for again, or raps on the glass or
  pleads; after two minutes only every 45 seconds. He makes no sound.
- **Long work** is what **Settings › Notifications › Finished** says, or 15 minutes where any length is chosen.
- **What he leaves alone.** Your keyboard, the program in front, and an app in full screen. With Reduce Motion he
  appears in his place and stands still. While he stands before you, no notice says the same.
- **His switch** is **Settings › Notifications › Moru from the menu bar**, on at first. Each of the three moments also
  has to be on there. **Moru brings other news** under it is the switch for the table below.
- **Not told apart yet.** He takes the screen whose menu bar is in use, and one session at a time.

### Other news he brings

| What happened | What he does | Open goes to |
|---|---|---|
| macOS says memory runs short, for a minute | boxes pile up on his head and press him flat | This computer |
| macOS slows the Mac because of the heat, for a minute | he melts, then sits in a block of ice | This computer |
| All cores 90% busy for ten minutes with no session of Claude Code at work | he starts, and runs about with a siren on his head | This computer |
| A fan near its top speed for three minutes | he sweats, steams and fans himself | This computer |
| The disk gets low | boxes wall him in | This computer |
| Build cache was cleared by your rule | he sweeps | This computer |
| A merge has stood still on a conflict for five minutes, in a folder where a session is and none works | two sheets knock together over him | that session |
| 95% of a plan limit is used; it starts anew | his battery runs down; it fills | Agents |
| A schedule failed | a gear breaks | Automations |
| A schedule found something to look at again | he goes over a little map with a lens | Automations |
| A schedule wrote documents | he holds out a letter | Automations |
| An update of Atlas is installed | he carries a parcel in | Atlas |

- **How often.** Each once, the most pressing first, ten minutes apart at least, and none while he is out or Atlas is
  in front. A shortage has to be gone for an hour before it is news again. A disk that was low and a merge that stood
  still as Atlas began are none.
- **What it reads.** Once a minute, on this Mac and into memory alone. With **Memory, CPU, GPU and ports** off
  nothing of the Mac is read; with **Plan use** off no plan is. No agent is asked for its figures, so a
  plan counts as it was last told. With his news off, none of it is read.
- **A busy CPU alone is no fault.** While a session works, ten full minutes say nothing.

### Shows and small surprises

- **A show.** Once long work is done, Moru has told of it and no session works or waits, he comes again with others: a
  large Moru, small ones, and friends with horns, ears or a hard hat. They fall out of the item one by one, dance and go
  back within about half a minute. There are five: a family in line, a concert, a tower that comes down, a large one with
  small ones behind it, and the friends' own turn. At most one a day, none while Atlas is in front, with **Reduce
  motion**, or where the screen has no room for them. A session that waits ends it at once. **Moru's shows** turns it off.
- **Fetch one yourself.** Press Moru in the panel five times within three seconds, with a folder open and while nobody waits.
- **Press a dancer** and it laughs.
- **Stroke him.** Move the pointer to and fro over Moru where he stands, and he laughs.
- **At night**, from midnight to five, he nods off in place of a trick.
- **On 24 and 25 December** he wears a Santa hat in a show, on 31 December and 1 January a party hat.

## When you log in to the Mac

Atlas opens in the menu bar with no window, so a session that waits shows before you open anything.

- **How it goes on.** The first time an agent or a terminal works in Atlas, Atlas enters itself in macOS's
  list of what opens at login, once, and a line under the icon says so. macOS shows a notice of its own. It
  does not where closing the window quits Atlas.
- **How it goes off.** **Settings › General › Open when you log in**, or System Settings › General › Login
  Items. Atlas never turns it on again by itself. Turned off in System Settings, it goes on again only there,
  and the switch in Atlas opens that page.
- **What runs.** The icon, its panel, the notice of a long wait and the schedules of the folder that was open
  last, as with the window closed. One that came due while the Mac was off runs a few minutes after the login.

## On Windows: Moru beside the clock

Windows has no menu bar, so Moru himself is the icon beside the clock, with a mark for a task that waits, failed
or is done. Windows may fold a new icon away under the arrow there.

- **He comes out.** Once a task started in Atlas has waited 30 seconds while Atlas is not in front, failed, or ended
  long work, he climbs out over the taskbar with a card that names the task and what it is about. **Open**, or a
  press on him, opens the task in Work; **Later** sends him off. He takes neither the keyboard nor the front, and does
  not come over an app in full screen. **Settings › Notifications › Moru from the taskbar** turns him off.
- **A click on the icon** opens a small panel: the tasks that wait, work and rest, **Open Atlas** and **Quit**. A right
  click has the last two alone.
- **Closing the window** leaves Atlas running beside the clock, with its terminals, chats and schedules; a notice says
  so the first time. The icon, or starting Atlas again, brings the window back. **Settings › General › When you close
  the window** has it quit instead. Where the icon could not be made, closing quits Atlas, so that nobody is left
  without a way back.

## Not yet

- A wait's time here and its age on Needs you can differ: that page counts from when it first saw it.
- Chats inside Atlas, Codex and other agents are not counted.
- Only a command of a task started in Atlas is answered here. A chat in Atlas, a session started elsewhere
  and everything you would type stay where they are.
- A task whose terminal cannot be matched to one session of the lists stands twice: as its card, and as a row. So
  it is with two Claude Codes in one terminal, where nothing tells which of them asks.
- A card names the task's folder by its last part alone, and does not say when a command starts in a subfolder of it.
- Where the screen leaves the panel little height, the head of a tall card, with its task and folder, may be scrolled
  out of sight as Allow once is pressed.
- Codex's figures stand here and not on Agents, whose row says only whether it is signed in.
- On Windows the icon tells of tasks started in Atlas alone: no session started elsewhere, nothing this computer
  spends, no plan, and no Allow or Deny, which the task's own page has. It does not open at login.
- On Windows he and the icon were not yet seen on a real taskbar: the rules are tested, the pages were looked at in
  a browser, and the Windows code is only compiled and linted.
- Linux has no such item, and closing the window quits Atlas there. Quitting has no third answer on Windows and
  Linux.
