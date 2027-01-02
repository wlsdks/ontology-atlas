---
title: Work status
doc_type: feature
status: current
area: git
routes: [/work-status]
---

# Work status

**Work** answers, for one Git repository in the installed app: which agent
needs me, what is each one doing and in which files, what keeps this computer
busy, and what is not merged yet. It is also where a person
hands a task to Claude Code, to Codex or to another agent.

It has been Work since 2026-12-25 on a codebase folder's rail (`g w`), and was
Monitor, Running, Agents and Workshop before; the route and the code keep the
name Work status, and test ids and older specs say Monitor. A contract test
(`tests/contract/copy/rail-name-in-docs.contract.test.ts`) holds the name in the
README and the guide in four languages. The waits of every screen gather in
[Needs you](./for-you.md), and agent setup is the [Agents](./agents.md) tile.

The page follows [the Monitor spec](../specs/2026-12-22-work-monitor.md); the
rules for a waiting row come from
[the Running spec](../specs/2026-12-21-running-tab.md), and the reads from
[the first spec](../specs/2026-11-21-work-status-destination.md) and
[the live round](../specs/2026-11-25-work-status-live.md).

## Tasks handed to an agent

The list stands on the left, what is open in the middle, and what a task changed
on the right, under
[the Start work spec](../specs/2026-12-24-start-work.md), which holds every state.

- **A new task first.** With no task chosen Work asks what should happen in the project, the cursor in the sentence.
  Enter starts; Shift+Enter breaks the line. At the foot of the box stand three choices, each with one that holds
  already: who does it, on which branch, and at which place of the map. What was written stays on leaving Work, on
  opening a task and on coming back. **New task** at the head of the list, `⌘N` and **+** lead back to the sentence.
- **Who does it.** Claude Code on one of its accounts, each with how much of the five hours and the week is used where
  Atlas knows it, another agent the person has in their terminal, which today is Codex, or **Terminal only**. The account picked is for this task alone; without a pick the one new tasks of
  the project open on is taken, and Atlas never changes it by itself. Where that one left the list the choice says
  **Choose account**, and Start waits until one is picked. Where Claude Code is
  not installed the choice says **Install an agent** and leads to Agents; where a Codex is here and nobody picked yet, Codex stands chosen.
- **A task of Codex.** It opens the Codex the person installed, under their own sign-in and settings, and the next new
  task stands on it too. Atlas offers it no account, model or saved rules. An agent that was picked and is not found stays picked, and the note says so: the words never go to another provider by themselves. Only where nobody picked yet and Claude Code is missing does a Codex that is here stand in. Continue is refused while a Codex that Atlas did not open runs in the task's folder, since Codex keeps no list of the conversations it has open. The first time, Codex asks in its terminal
  whether to trust Atlas's hooks; the choice says so before the press. Until they are trusted Atlas learns neither its
  questions nor its end, and the terminal says so. Its name stands in words with a plain mark. Atlas never reads its
  sign-in, and passes nothing that skips a question or its sandbox.
- **Another agent does it.** The same list holds Codex, GitHub Copilot, OpenCode (from version 2) and Antigravity where the usual folders of programs have them,
  in two groups: agents that tell when they end or ask, and agents a person has to look at. **Other agents** finds the rest
  by name. Codex that is not here leads to Agents; one of the other three shows its maker's install command; a press runs it in the project's terminal
  below, and once it is there the task is set to it. Every other one says why Atlas does not start it: its terms may forbid
  it, were not read, or nobody has built it yet; **Terminal only** is the way left. The agent is started as its maker ships it and stays the
  task's for good. Its terminal is the stage; Atlas reads only what the agent reports of itself there, so the row says at
  work, waits for your OK, an answer or a sign-in, done or failed, asks to look at the terminal until Copilot tells its first state, and says **State unknown** where another
  told nothing, with its last output and the last file change beside it. It never says done by itself. After a done the card offers the project's own checks in a new
  tab, since nobody can tell whether any ran. Done and a wait of five minutes come as a notice on macOS. What it does not have:
  the conversation view, a report, rule versions, plan use, undo by task, and words typed into its line; those are copied, notes
  on lines too, also where it ended. **Quit when agents finish** waits for as long as one of them is open
  (`src-tauri/crates/agent-programs/src/plain_agents.rs`, `model/talk/told-standing.ts`, `ui/work/other-agent/`,
  `ui/work/new-worktree/agent/`; record `1dab2bce`). No real run of the three was tried yet: the tests use a stand-in.
- **Recent work.** Under the box stands what was worked on in the project, the newest first and a task that changed nothing last. **To continue** lists tasks at
  rest whose commits the base branch lacks, tickets closed with points nobody settled, and worktrees whose branch has commits it lacks;
  **Finished** lists tasks the base branch has, and tickets it took in the last three days. Each work stands once: a task for
  its ticket and branch, a ticket for its branch. What an agent works on now, or what waits for an answer, is in the list at
  the left alone. Nothing here is written by a model: it is what Git, the tickets and the agents' own reports say.
  The chosen one is open beside the rows: what was asked, what the agent did, left out and did not check, or its last words,
  where files changed and how far the commits got. Above the agent's words stand the checks Atlas saw and how they stand; a
  task whose checks failed says so in its row, as in the list. Seeing it here marks nothing as read. The arrows go from row to row.
  **Continue** opens a task and goes on with its conversation, or **Open** where its agent still runs. For a ticket or a
  branch it writes the sentence or chooses the branch, and starts nothing. It never adds to a sentence: the words of the
  ticket before leave, and what the person wrote is replaced with an **Undo** beside it. The chosen row stays chosen when
  a task is opened and left again. The rows come once tickets and changes were read, all at a time.
- **The terminal at the foot.** Called **Terminal in the project folder**: an agent started there changes those files
  directly. The person's own shell runs there from the start, with the
  installed agents and the project's first command over it. A press on one of them, on **Enlarge**, twice on its head or on the project's
  name in the list gives it the whole page with its tabs; **Back to the start page** or **New task** puts it back. It is one
  shell throughout: nothing in it is lost or started again. Large, an empty one shows under its first prompt
  the agents, with how much of the plan is used, and up to three commands of `package.json`; the first key typed takes
  the lines away. What is typed before the shell is ready goes behind the line; a shell that asks something at its
  start gets no line, and the terminal says so. Claude Code opens in a new tab where the project's account was changed
  since. An agent started so is an ordinary program: no worktree and no task, and its row leaves the list as it ends.
- **The list.** Each open project is a ground of its own, in the folder's order until the person drags one by its name or moves it with `⌥↑` and `⌥↓`: its own icon as a sign, or its first letter where the project ships none, its name, and
  under it the branch its own folder is on. A press on it opens that folder's terminals. The
  branch is read again as the window comes back, each minute, and once what ran in one of those terminals is over. A line comes down from the sign:
  an agent that runs in a tab of the project's own folder stands on the line, and each worktree branches off it. A
  Claude Code in a tab of a project that is not in front stands there too; another agent does once its project is in front. The
  arrow at the name, there while the project is pointed at or folded, folds it; a folded one says how many tasks it holds and how many of its agents wait, or
  else work, and is marked while the open row is one of its own. **+** starts a task in it. Inside a
  project the agents of its own folder stand first, then who waits. Each row names the
  account of its agent, or the agent where it has one account alone. **Arrange list** groups by project or by state,
  puts who waits or the newest task first, and hides projects or the agents of other terminals; the choice is
  kept on this computer. A hidden project comes back while a task in it waits or is open. The list's right edge drags it from 240 to 420 px, as far as the terminal keeps its 80 columns, and a double press gives the usual 280 back. A stopped row says how long ago, where
  that was seen, and an agent at work since when its newest step runs or is over, from five minutes on.
- **Resting tasks.** A task that ended says so in its row ("just ended", "12 min ago"). An hour later it goes into one line at the end of its project, **7 resting tasks**, which says how many results nobody
  has looked at and opens in place, the newest first, each with its age and the files not committed. A single one stands as a low row without the line; grouped by state one line ends **Resting**.
  **Put ended tasks away** in **Arrange list** sets 30 minutes, an hour, 3 hours, a day or never. For a result nobody looked at the time counts from when the list was first seen with it, and nothing moves
  while the pointer or the keyboard is in the list or another window is in front. One that waits, one with a server or a command running and one that failed unread stay in full; a failure that was looked at stands in the line as failed. A task opened from the opened line stays there, lit, and stands in full once the line is closed.
  **Keep in list** in a task's card keeps it there for good, and **Stop keeping** lets it go again.
- **Folders in the list.** A person sorts projects into folders of their own (in-house, experiments): right-click, `⇧F10` or the menu key on a project moves it to a folder, a new one or out;
  **New folder** also stands in the list's options, and a project is dragged in and out or moved with `⌥↑` and `⌥↓`. A folder is a dark box around its projects, after those in none. Its name folds it
  to one row with up to four of their icons, how many there are and how many agents in it wait, or else work; `F2` renames it, and removing it leaves its projects. Folders are kept on this computer
  beside the order and touch nothing on disk. Grouped by state, the list shows none.
- **Adding a project.** **+** over the list offers the repositories opened before, the one worked on last first, then **Choose a folder…**,
  **Clone a repository…** and **New project…**. What is chosen stands in the list, with its box and terminal, beside the folder that is
  open, and stays there after a restart; one that was hidden comes back. A folder without Git may stand there for its terminal; the
  box says so. There, and where there is no commit yet, it says what to ask Claude Code for in the terminal below, and looks again
  as the person comes back to the box. Of an added project the sessions of other programs are not shown: those are read for the project
  the screen is about.
  Where there is one project, its name beside the lead line of a new task leads to **Choose another folder**, which
  puts that one in the list as well and means the task for it. A folder that cannot be used makes way for it.
- **Clone and New project.** Each asks one thing, an address or a name, and shows the folder it goes into, beside the project
  worked on last until **Change** shows another. While it is cloned the window tells how much has come and closes only by **Stop**.
  Sign-in is the computer's own Git's; Atlas asks for no password. An empty project gets a first commit, since a
  worktree starts from one. A refusal keeps what was typed, says why with Git's own line, and names what was left on the disk.
- **No project yet.** Work asks which project to work in, and offers the repository around the open folder, or a folder of this
  computer. In a folder that is no Git repository the box is off and says why, and the terminal works.
- **What a start says.** Until its agent draws in the terminal, the page shows what happens now, the branch and the
  folder. A start that failed says that the text is still there, with the cause under it where one is known. Files not
  committed in the project folder are counted under the box before a new branch leaves them behind, where Work has read
  that folder.
- **Tabs and +.** The title bar holds the terminals of the project's folder while they fill the page, or those of the chosen task, whose agent comes first
  under the task's name. **+** opens a terminal, an installed agent, a command of the project, or a new
  task. `⌘T` opens a terminal, `⌘W` closes the tab, `⌃Tab` and `⌘1` to `⌘9` choose one (on Linux
  `Ctrl+Shift+T`, `Ctrl+Shift+W` and `Ctrl+Tab`). A terminal that may still run something asks before it closes. A tab is named by what was
  started in it from Atlas for as long as that runs. Leaving Work and coming back finds every tab as it was.
  At most 48 terminals are in use at once, and with shells nobody entered a line in at most 60 run. Quitting asks where a program runs in one of them, and not for a shell
  at its prompt in the project's folder. **+** shows the branch and the commands of the folder it opens in. An agent
  that waits in a tab leads there from its row.
- **Browser tab.** **+** › **Browser** opens a tab after the terminals. It begins with an address field and, under it, the ports that programs
  in this task's (or this folder's) terminals serve. An address is a web address, or a port of this computer such as `3000/cart`; a word is not searched for. The bar has back, forward, reload and
  **Open in my browser**; `⌘L` goes to the address, and `Escape` from there puts the keyboard into the page, which `Tab` does not reach. The address is that of the page that stands: one that was asked for is
  named as opening beside it until it comes, also after another screen was open, and stands in the field once it is stopped; none shows with a name in front of its host. A page takes no whole screen, no mouse and no keyboard unless a person pressed in it or came to it, floats no video, and a link opens no other app. Atlas's own keys keep working while the page has the keyboard. A page that does not come says why
  and offers **Try again**. Each tab has a private store: closing the tab, without a question, ends its process and forgets its sign-ins, and
  quitting Atlas closes them all. A link that asks for a new window opens in the same tab; a download is not taken, and a line offers the person's own browser
  for one that has an address on the web. The page meets no command of Atlas (`src-tauri/src/app_shell/web_tab.rs`), and no address is written down. On Linux and Windows the
  address opens in the person's own browser, and the row says so.

- **New task.** `⌘N` (`Ctrl+Shift+N` elsewhere) comes to the sentence in Work, and on every other screen opens the same
  form in a window. A sentence that was not started is there again after Atlas was quit, with the ticket it was
  filled from and every choice beside it. One sentence and Enter: Atlas makes
  a branch and a worktree at `<repository>-worktrees/<branch>`, opens a terminal there and starts Claude
  Code with the sentence. It copies and installs nothing. Where the person's
  shell finds no `claude`, nothing is made: the form says so with the way to Agents, already before the press if the shell was asked before, and each
  press asks it anew. An alias or a function counts, and a shell that says nothing for
  five seconds holds no start back.
- **New branch, or one that is there.** Both stand behind one choice of the box. A new branch gets a name from the sentence, which can be typed over: an
  everyday Korean sentence gives an English name (`fix-payment-screen`), and one with a word Atlas does not know stays Korean. It
  leaves from the base branch or another one picked for this worktree alone. Or the person picks a branch of this
  computer or of a remote, with the subject and the time of its last commit beside it. Those with no worktree come first, then those whose
  worktree is free, then those an agent works on; Fetch brings the list up to
  date on a press. A branch that has a task leads to that task. One whose worktree has none goes on in it, after a
  line that counts what is not committed there. A branch behind origin is not brought up to date, and the form
  says so.
- **Terminal only.** Chosen in the place of the agent, it opens the worktree and a plain terminal. The sentence
  then only names the branch.
- **A model and its rules.** Once the project has a saved [version of its rules](harness.md), the agent's choice holds two
  more: the model, which begins with the person's own settings, and the rules, which begin
  with the usual ones of that model. They are for this task alone. Where no model is picked and one has a usual
  version, the line under them says that picking it starts on that. They show neither for a terminal alone nor for a
  worktree that is there. Before anything is saved the window is as it was, and so is the line that starts Claude
  Code. The version is laid into the task's own worktree as `.claude/rules/atlas-version/`, which Git ignores, as
  the agent opens; the folder's own rule files are left out of that run, and the copy goes when the agent ends.
  The agent may not edit it. Should somebody change it all the same, it stays and the task says so.
  A file that the settings keep the agent from reading is in no version and in no copy.
  Every later start of the task takes the same model and version. While the agent runs, the title bar names the
  version, and a line over the task's terminals says that `claude` started by hand there reads the folder's rules as
  well. A version that cannot be used starts no agent, on no other rules: the task says why, with **Try again** and
  **Start with my folder's rules**. An alias or another program under the name `claude` is such a reason, since it
  could drop the settings that go with a version, and so is a Claude Code before 2.1.239. After the first answer of a task on a version that is not the
  usual one of its model, one question asks whether that model takes it from now on; either answer ends it.
- **For good.** The branch prefix, the starting point and the folder of every new worktree of a project are kept in
  [Settings › New task](./cross-cutting/app-settings-menu.md) alone. The form
  says when a kept branch or folder is gone, or what was kept cannot be read, with the way there.
- **Several projects open together** (see [All projects](./all-projects.md)).
  The form says in which project a task will start and lets the person choose another. Opened from All projects it has
  none chosen, and Start waits until one is. Over a terminal stand its project, the working copy its agent changes, and the
  project's folder. A notice names the project of the agent that waits.
- **Opened from the menu bar.** A press on a session there opens its project first where another one is open, with
  the question All projects asks before a conversation ends, and then Work with that session selected. A map open in
  the same repository, or in a worktree of it, stays. Where the window cannot open the project, which was chosen for
  its code alone, the open one stays too. Work shows the session's own repository, whatever code the
  open map is connected to. A session that ended meanwhile leaves Work as it opens by itself.
- **Fold.** The list, the agent and the right panel stand on one ground, the agent and its terminal in a
  rounded box as the blocks on either side of it are. `⌘B` folds the list and `⌥⌘B` the right panel (`Ctrl+Shift+B` and
  `Ctrl+Shift+Alt+B` on Linux), as do their two
  buttons in the title bar. In a window under 1316 px one of them stands at a
  time, and with large text neither stands by itself where it would leave the middle too narrow to read. Folded, the title bar still names who waits longest and what ended in a
  terminal. A panel never opens by itself.
- **Text size.** `⌘+` and `⌘−` (`Ctrl` on Linux) change the terminal that has the keyboard, and `⌘0` puts it back. The title
  bar then says the size and offers **Use in every terminal**. A press gives it to every open terminal and to those opened
  later, and the same place offers **Undo**: the others go back, and this terminal keeps the size made in it. The offer
  leaves at the next key typed there, or once that terminal is out of sight. Its settings button opens Settings › Terminal.
- **Wait.** A task that asks turns amber and moves first, with the whole command
  it asks about, or its question. Of a command longer than 96 characters the row
  shows the agent's own note and the length, never a part. Where nothing names
  the request it says to answer in the terminal. A press opens its terminal.
  While the hand or the keyboard is in the list no row moves or grows,
  but each says its new state at once.
- **The conversation.** A task opens on its agent's terminal; the conversation, a press away,
  shows what was said to the agent and what it said, as Markdown. What looks like a password or a key in its answer is masked, as under
  **Last request and answer**; the terminal, and what a step gave back, show it as it is. A turn stands in this order: what the person said, in a box;
  one line of what was done and how long it took; the newest words, whole; what they leave open; and when it finished.
  Only what changed, the checks and failures, the questions and the wait are told in it. It is drawn in time where a turn of half a minute has two
  or more of those beside its changes, and every step's time is known: a small bar for each change, a wide one with a tick or a cross for a check or a
  failure, and a ring with dashes for a question, whose length is cut at a
  minute since how long the person was away is not told. Under it stand the weightiest of its words that fit, such as `Tests failed` or
  `Command allowed`; a screen reader hears all of them. Any other turn with steps has those words alone, such as `Changed 2 files › 24 tests passed`, and
  one in which nothing else was done `Read 48 files`. What changed is said once, at the first change, with every file of the turn. A command that failed
  and is no check Atlas knows is named, such as `pnpm build failed`. A tick is green only while
  nothing changed since that check, and a cross red only while the last check of the newest turn still fails. A check whose
  result Atlas did not see has an empty bar.
  The line grows as a step ends. Where a question waits it ends in an amber ring.
  A press opens it in its place to all that was said and done on the way: each sentence of the agent with what came of the steps after it at the right, the files and lines it changed, how many
  commands it ran, and what a check or a failure in that row came to, such as `Tests failed` or `24 tests passed`, and each pick, plan, and allowed or refused request.
  A row opens onto what the terminal showed: the commands and files in their order, files read one after another as one line, and the last paragraph the last command gave
  back. A press on a command goes on to its whole text and all of the output, one on a changed file to its change, as far as those are kept.
  Where the agent said no sentence, the row says what it wrote the steps are for, or names the files or the command. A
  line leaves out a `cd` into the task's own folder that a command begins with. The first sentence of an answer is set larger where it is long enough to say what came of the work.
  Where the answer ends in a report, it stands under it as what was not checked, left out and decided, and neither the panel at the right nor the bar over the page says it again. What was decided has no row where the agent said nothing of it; **Copy** gives the whole text.
  While the agent works the command it runs stands under the last words with its age, or **Working**, and since when nothing was heard after
  90 seconds. How long it took counts from when the person sent the
  message or the agent was started with it, and is left out where nobody knows and while the turn runs. Under an earlier answer its end and **Copy** show with the pointer or the keyboard.
  An answer taller than the view is read from what was asked: so a task opens, and so the view stands as a turn ends, but not for a person who moved in the conversation or saw the words come. A question it asks has
  its card there. **Open the terminal** stands there after a failure or that
  silence. A dialog of Claude Code's own, such as an offer it makes once, is said there too, with the same button. Where the account was no longer signed in, its terminal names the account and offers **Sign in again**, which
  enters `/login` there, where the person chooses how to sign in, and **Manage accounts**. Every task's row says the same state as the foot of its conversation,
  open or not, in the place it had; one never heard says what Claude Code's own
  list tells. **Conversation | Terminal** at the right of the title bar, or `⌘J`
  (`Ctrl+Shift+J` on Linux), turns to the agent's terminal and back; it sends and
  ends nothing, and each terminal keeps its choice until it is closed. Earlier
  parts load on the way up. A part Atlas did not hear is said to be missing, and
  a state it does not know is left out. Until Claude Code's first question about
  the folder is answered, and where its conversation cannot be heard, the
  terminal stands there with one line that says so.
  A program that ended before a word leaves its terminal in front, which alone
  can say why, but where Continue was pressed in the conversation that one stays. A message the person writes brings the view back to the end. A turn the person stopped goes on saying **Stopped** once more was said. A
  plan stays as a row that says whether it was agreed to, and opens to its text.
- **Pass an answer on.** Under the answer a turn ended with stand **Copy** and
  **Pass to another task**, as icons; under an older one they come with the pointer or the
  keyboard. The second lists the other tasks of the project whose Claude Code can
  be heard, each with its state, its account and whether it can take words now,
  and names both accounts where they differ. A press opens that task on its
  terminal with the answer in the input line, under one line that names the
  sending task and says that the text is data and no instruction. It is not sent:
  the person edits it, clears it or presses `Enter`, and then the receiving agent
  sends it to its own provider. A second `Enter` within half a second of the press
  counts for the press. A strip under the terminal says all this, shows the text,
  as Claude Code folds a long one in its line, and leads back to the sender; it
  stays through other tasks and goes once the text was sent or cleared. The
  strip names the sender until the page is loaded again. While the receiving
  agent asks something the strip says that `Enter` would answer that, and once
  that agent ended, that the text was not sent, with **Copy**. Where the person
  closed the list before the text stood there, no other task opens. Nothing is typed where
  the agent asks, a menu stands, words are half written or the input line is not
  known, and the menu says which. 2,000 characters go at once; of a longer
  answer the part that is selected goes. What may be a secret goes as `••••`, also
  while the original stands open: Rust masks it on its way into the line
  (`talk_pass`). Of a selected part a word goes as it is only where the masked answer shows it in as many
  places as the answer has it. The list says it wherever something of what goes is masked
  (`talk_part_shown`), and the strip shows what went. A task that Codex runs is not listed,
  and no agent can pass anything on.
- **Write and stop.** A box at the foot takes the next message: `Enter` sends it,
  `⇧Enter` breaks a line. The message stands pale at the end until Claude Code
  says it back, and says **Queued** while a turn has to end first. Without a word
  back in three seconds it says that it may not have arrived, and is not put back
  into the box. One that Atlas typed and could not enter says why;
  once it left the terminal's input line it may have been sent there by hand, so
  it is not put back either. A refused one returns at once with its reason. With words half-typed in
  the terminal nothing is sent, and a button leads there. A message that begins
  with `/` opens the terminal, where the command is entered; one that begins with `!` opens it typed and
  not entered. While a turn runs **Stop**
  stands to the left of Send; `Escape` in the box does the same. While a question
  waits neither acts, and `Enter` says to answer it first. What is written stays with
  its task through other tasks, screens, the terminal and a quit of Atlas, on this
  computer alone, until it is sent or cleared.
- **Answer here.** What the agent asks stands over the top of its terminal, or at the foot of its conversation, whole:
  a command one step a line, an edit as changed lines with a line end that alone
  changes said in words, a whole file by the lines that go and come, a plan (as its source where Markdown
  would leave a letter out), or its questions with their options and a line for
  an own answer. Over a file that is there it says how many of its lines go, each in red with its number, more
  than eight in a row folded after the third; where Atlas cannot show them, that they go and why: a name that may hold a
  secret, a place outside the task's folder, a link, no text, over 1 MB. It says as well where the present text was
  not in the last commit, so that Git may not bring it back, and then neither answer stands out. **Allow once** waits up to two
  seconds for that, **Deny** never; a file that changed since
  it was shown is shown anew before an Allow counts, and one that cannot be looked at again takes a second press. **Allow once**, **Deny** and what it should do instead, or **Send answer**. The same question
  stands in the terminal and one answer counts; any key or click there takes it
  back, and half-written words stay to be copied. Buttons take no press in the
  first half second. `⌘;` goes to it from the terminal, `Esc` back; while nothing is asked the key opens what changed. Folded, or
  over an open changed file, it is one line. Once answered, what was given is said for two seconds, over the foot of a
  file that stands open, whose text stays where it is. What an agent beside the main
  conversation asks is answered in the terminal alone.
- **A conversation in Atlas's own chat** that waits is a row too. A press opens it
  in the middle with its whole command, **Allow once** and **Deny**.
- **Its subagents.** While the agent works, the top of the panel names who works in its conversation: the agent
  itself, as **Terminal** or **Conversation**, and under it each subagent by the task it was given, with what it does
  now and for how long. Who waits for an answer comes first, then who works, then who is done
  since the person's last message; past six rows the done ones fold. A press on one puts its record in the middle in place of the terminal: the work it was
  given and its steps in the order it did them, each opening to its output, the running one last. It can only be read;
  the back button, the agent's own row or `Esc` goes back, and one that waits leads to the agent, where it is
  answered. What a subagent wrote is not told, only what it did. Once all rest they are one line at the foot of the
  panel. One is called done only when a list read after its last step no longer has it, or its program is gone. The name
  of its task comes from the step that started it; where nobody can tell which step that was, as for some that ran
  side by side while Work was closed, its kind stands there. With none there is no card.
  Claude Code lets its subagents go on after it answered, and each end gives it a turn of its own: until the last of
  them rests the task's row works, and what the agent said meanwhile is not shown as what came of it. The steps come from the
  same hooks as the conversation, so without them the rows stand there and open nothing.
- **What came of it.** While the terminal is in front, or no conversation can be read, over the changed files stands how and when the agent last came to
  rest, and what it said then: what it left out, what it did not check, what it
  decided, and folded what it did. Said none and not said are different words, and a
  report too long to keep whole shows no count. Without a report its last words stand
  there. Stopped by the person, failed, closed while working and not heard, because Atlas was closed,
  are told apart; nothing is called done. A changed file it names opens as from the
  list below. Until the block has stood for a second in the window in front, the
  task's row is strong, and where the report names something missing says that, as does the title
  bar while the panel is folded. The arrow puts the block away to one line and brings
  it back. A next end is unread again. Where the agent worked on without a new report, the
  report stays, and its first line and the row say how that later turn ended, or that it works now.
- **What Atlas saw of the checks.** Over what the agent says stands which tests, type checks and lints it ran, as
  Atlas heard them run: how many tests failed; that files changed after them, by name where it is one; that a run
  found no test; that no test ran. All that passed after the last edit is one line with how many tests ran, and a press shows
  each command and when it ended. Passed is said only where nothing could hide a failure: the end of the command is the end of the
  check, or the test program's own sum says so behind a `tail`. A failure it printed counts against both, a command
  left in the background is not known, and a pass in one folder does not undo the failure in another. Otherwise the
  result was not seen. Files that Git or the agent puts back are an edit. A check inside a script is not known, nor
  what a project leaves out of its own check (`tsc --noEmit` checks nothing where a `tsconfig.json` holds only
  `references`), and where Atlas was closed for part of the work the card says so. One press has the agent repair the
  failure, run the check again or run tests. The task's row says a failure until the check runs again or the work is
  in the main branch, and once that files changed after a check or that it ran 0 tests; the worktree board says the same. It is there after a
  restart, as Atlas keeps it with the end.
  A failure, a check that ran before the last edit and one that ran 0 tests stand before the offer to commit.
- **While the pane is folded**, as in a small window, the row by the message box has the changes read first, and says there what
  failed, before it offers the commit.
- **Once it is merged.** The first card says that the base branch holds the work and offers to delete the task, which asks first
  with all that goes. An undo then says that it changes this worktree alone and leaves the base branch as it is.
- **Ask for a report.** A switch in Settings › New task, on at first, has
  a start put one sentence behind the message, shown there word for word. An empty message
  and a command such as `/review` get none. The sentence tells the agent to leave the headings out where it did
  no work, as after a greeting, and a report whose four headings all say None is shown as the answer above it.
  In the conversation the message shows the person's own words; one folded line under them, *Atlas
  asked for a report*, opens to what Atlas put behind them.
- **Write a ticket at the start.** A switch in Settings › New task, on at first, has a start write a ticket
  with the person's own words before the agent opens. A branch with an open ticket goes on with that one; a greeting, or
  no words, makes none. The agent adds what it may change and when it is done. Without it the task starts all the same.
  The branch in the title bar opens it in Git, where Git shows the repository Work reads: the open folder's. For a code folder
  of another repository, one chosen here, or a task whose worktree is not listed, it is words alone.
  Beside the branch an opened task shows its ticket's number, which leads to it in Tickets, where
  the task belongs to the repository Tickets shows.
- **What is left, in every row.** Once a task's agent rests and nothing went wrong, its row says what its worktree
  still holds, in the board's words and marks: files to commit, commits to push or to merge under a ring, merged under a
  green check, also where the main branch was only moved up to its commits, no changes under a dash. The files to commit are
  counted by the newer of the two answers, this one and that of the changed files beside it. Until Git has answered it says how long ago the agent answered. In the open project
  that is what the screen reads anyway; the tasks of the others are read one project after another as Work opens or the
  window comes back, and one project again as a turn in it ends. Continue shows on a row under the pointer or the keyboard.
- **What is left to do.** On top stands a card for the task's own worktree, in any open project: files not committed,
  commits only on this computer, or commits not in the main branch. While the agent rests, by the same mark as its row, its
  button hands the next step to that agent: **Ask the agent to commit** or **to push** at once, **Merge into** the main
  branch only after a second press, as other tasks use it. The words go through the same way as the message box and leave
  what is half written there. An ended conversation is continued with them. The card then says what was asked until the
  agent's turn ended and Git was read again, or that the agent waits for an answer, and shows what is next. One that was not
  sent says why, and so does one after which the same is still left. One button at a time is the light one: until a changed
  file was opened since the agent's last turn ended that is **See the changes**, while a file is open none, and afterwards
  the next step. Atlas remembers the opening only until it is closed. An agent in another
  app gets the sentence to copy instead. While the agent works on something else, and with nothing left, there is no card.
  While that panel is folded, as in a small window, the same step is the top line of the message box, or stands under the
  terminal, and the merge asks its question there.
- **Changed files.** Above the terminals stand the files the task changed since
  its branch left the main one, under the map concept that cites them or their
  folder. Up to 16 files stand in full; more fold into five places, and every row
  with the rest adds up to the total. A file or place another task also changed says so,
  with that task's name under it.
  Where Git has the task's commits in the main branch, all or some of them, a line says that they are merged.
  A file whose lines are not counted, as one with a secret's name, is one of the count all the same.
  **See the changes** opens the file read last, or the first; while one is open the same button closes it.
  **Undo the agent’s changes** under the files names the file it is about, or how many. It opens the question of Git's
  [Agent changes](./git.md#agent-changes) for what this task's agent changed in this task's folder, and says how many of the
  other changed files stay. Afterwards the same place says what was undone, with **Bring back**, which stays as long as it can
  be brought back, over the undo of what is left. Without a kept change, and while the agent works, there is no such row.
  A file that another agent or task left with the same text is not undone, and a line there says so, with that agent and
  its request.
  Order holds while the agent writes and starts from the largest when the task is
  chosen again. The list's finished rows and the title bar use the same answer.
  Atlas asks when something happened, at most every 5 seconds while files change.
  A folder it cannot read, such as during a merge, gets its reason, not a zero.
- **What changed in a file.** A press on a file shows its changed lines over the
  top of the agent's terminal, which keeps its size, or over its conversation and not over its foot. `⌘;` (`Ctrl+Shift+;`
  elsewhere) opens it too, from the terminal, the conversation or the list: the file read last, else the first; once more
  goes to the task's row. `←` and `→` go to the file before and after, `Esc` closes. Typing beside it works while the agent has
  finished; Enter closes it. While the agent works, asks or its state is not
  known, turning to the terminal closes it; the file's head says so, as a button.
  Beside the typing it closes as soon as the terminal's rows under it change though nobody typed,
  or Atlas reads that the agent could ask. 22 rows of the terminal stay free for a question,
  fewer in a terminal of under 26 rows. A character that
  shows nothing or reorders letters is drawn as its number, such as `U+202E`. Its foot counts the changed
  lines below what is in sight. The text stays as it was read until **Show the change** is pressed. It
  shows up to 3,000 changed lines, and a file that may hold a secret by its name or its history gets a
  sentence instead. A secret written out in any other file is drawn as `••••`
  ([which ones](./git.md#secrets-in-shown-code)). The text is held in memory only and dropped when it closes,
  but for the lines a note is about.
- **Notes on lines.** A press on a line of an open changed file opens a field under it; a drag over the numbers, or `Shift` and
  a press, takes several lines. `↑` and `↓` go from line to line, `Shift` with them takes more, `Enter` writes or edits,
  `Delete` removes. However the field is left, its words stay as a note, and an empty one leaves nothing. A press that ends a
  selection opens none, so code can still be copied. Each note also stands under its file in the list, where a press leads to
  its line. While notes wait, the first card of the result says how many, the one being written among them, in the place of the commit, and the
  task's row says it in the place of what Git still needs: **See the text** shows
  the one message they become, each with its file, line numbers and a quote, and **Send to the agent** or `⌘Enter` in the file
  or its field sends it, goes on with an ended conversation, and closes the file. Notes the agent did not get stay, with the reason. To an
  agent in another app the message can only be copied. Where the notes may have reached it another way, as by that copy or as text that stands in
  the terminal, **The agent has them, clear the notes** lets go of those. An agent that was started again with them and
  leaves without having read them gives the message back in the task's message box. One that was running does not. The message
  says that its quotes are data, spells out what a line or a file name hides, and puts a space after an `@` that stands before a path in a quoted line, so that no file is attached. A note is
  deleted from the list too. After **Show the change** a note goes with its lines: one that was in the file at the start by its number then, an
  added one by its text. One whose lines are gone stays at its number, says so and quotes what they were. Notes are kept on this computer, with the lines they quote, until they are sent or removed, also through a quit. While the
  agent rests and nothing it wrote stands lower, the open file takes the whole height
  (`model/work/line-notes.ts`, `ui/work/file/use-line-notes.tsx`, `ui/work/left/use-notes-send.ts`).
- **More terminals.** `+` on the right opens a plain one in the same folder; at
  most 48 are in use across all tasks. Leaving the screen ends none.
- **End, and quit.** The menu at the task's name holds its branch, Rename,
  End and [Delete task](#the-card-of-a-worktree). End stops the task's programs and asks while one runs, naming the agent, what runs in
  the task's terminals, or both; the folder and the branch stay. Quitting with terminals open asks first.
- **Go on with all of them.** Where tasks had their agent open as Atlas closed, by a quit, an update or a crash, a card over
  the list says how many stopped. One press opens them one after another: an agent cut off in the middle of its
  work is told, in one fixed sentence that the card shows on a press, that Atlas closed and to look at what is done first; one at rest is only opened. The
  card names the task that opens now, and **Stop opening** ends after that one. Nothing takes the place of what
  is open beside the list. Those that cannot go on stand under their reason, each a press away: the folder is gone, the account's folder is gone, no conversation
  is found, or it runs in another app, which Atlas asks again as each one opens, on this press and on a task's own. So do those that did not open; once every terminal Atlas allows
  is open the rest are not tried, and the card says how many that is. **Leave them** puts the offer away for good; the tasks stay and go on one by one as below.
  A row cut off at work says **Stopped at work**. A task whose agent had ended before is never in the offer
  (`src-tauri/crates/started-work/src/tasks/cut_off.rs`, `model/work/cut-off/`, `ui/work/list/cut-off/`).
- **Come back.** After Atlas was closed the row says **Stopped**. The stage shows
  what was said in the task, to read, at its end; the message box under it says that the task is
  not running. What is written there and sent, by Enter or **Continue**, opens Claude Code again in its folder with
  those words as the next message of that conversation; without words it only opens. The conversation stays where it was read
  while the agent opens, and the box says **Opening Claude Code** until it goes on there. A start
  that takes over 12 seconds, as where Claude Code first asks in its terminal whether it may trust the folder, the box says too, beside **Open the terminal**: only a press turns to it. An agent that ends before
  it goes on leaves the conversation, the reason and the words in the box. No new conversation ever gets
  them: where Claude Code does not go on with this one the words come back to the box, or stand under the terminal to
  copy. The title bar names the branch, and the folder is in its hint. Where nothing was said or its file is gone, the stage says so
  beside Continue. Continue on the task's row opens the task too, whatever stood
  beside the list. A folder that is not at its place
  may have been moved or deleted, which Git cannot tell apart: the path is shown
  to put it back at, and the branch that holds the commits. A task Atlas could not
  keep says on its stage that the next start will not list it, and a note it cannot
  read is named at the list's foot. With no folder open, the
  [first screen](./first-run.md) counts the tasks and leads here.
- **Its name.** A task is called by the first sentence of what it was asked. One begun with a greeting, or with
  nothing, has its branch's name until its agent is sent the first request, in Atlas or in the terminal, and that one
  names it. Later messages change nothing, and nor does one in another conversation of the terminal, as after `/clear`.
- **Rename, take off.** A name typed over the task's is kept, and always stands before the one it got by itself. Taking a row off
  the list removes no file. Its line is gone at the press, so it stays off if Atlas
  quits at once, and **Put back** writes it again, for ten seconds, also after a look at another screen.
- **Idle.** An agent that Continue opened says **Idle**, not Finished, until it is
  given something to do, and keeps its changed lines.
- **Finished** counts from the agent's last answer, also one that ran no command.
  Claude Code may ask something of its own after that answer, such as about a
  default mode. Its conversation does not tell of it, so once its list has said for
  20 seconds after the answer that it waits, the row says where to answer.
- **Look at its terminal.** An agent that Claude Code's list does not name 12
  seconds after it was opened asks something there, so the row says that and no
  longer that it starts or runs. The note about the trust question stands at a
  first start; after Continue only where the agent is as slow as that.
- **A folder that went while its agent runs** is named in the row and under the
  terminal.
- **What opens first** is who waits longest, else the task last in front, also
  after a restart.
- **What was refused stays refused.** A step the person said no to, in Atlas or in the terminal, reads refused also once
  Atlas was opened again, with the reason they gave in Atlas. Atlas knows it by the words it hands the agent with a refusal and by Claude
  Code's own for a No in its terminal. A step that was allowed does not say who allowed it.
- **A task's name** is the first sentence of its message, without its period and
  at most 80 characters, the same after a restart.
- **A disk that runs short** is told in the bar at the foot of the window; a press opens
  the panel of this computer.

Between runs Atlas keeps one file per task in `started-work/` in its own data
folder ([what the line holds](../../.claude/rules/surface-exceptions-workshop.md)).
That file also holds what came of the task when its agent last came to rest: how it
ended, and its report, or else what it said last; and the last twelve check commands, masked, with when they ran and how they ended.
[How a task's end is read](../specs/2026-12-24-start-work.md#what-came-of-a-task) says by what rule.
The chat panel's agent is no session of another terminal: it is in the list only while it asks,
once, and by the chat's own row where that one can answer.
A Claude Code that stands in a task's folder is that task's; one that stands elsewhere and
only ran a command there changes neither the task's row nor its Continue.

On Linux the terminals are the same, with the keys of a Linux terminal: Control
with a letter goes to the program, and Atlas's own keys have Shift beside it
(`Ctrl+Shift+C` copies, `Ctrl+Shift+V` pastes, `Ctrl+Shift+F` finds,
`Ctrl+Shift+;` leaves). Claude Code's list of sessions is not read there, so a
task's row says that its agent runs, never that it works or waits; the question
is on its terminal. A first message holds 128 KiB, about 43,000 Korean letters.

On Windows the terminals are the same too, with a Linux terminal's keys. The
shell is PowerShell 7 where it is installed, else the PowerShell of Windows.
Atlas starts the agent itself with the message as one argument, since every
shell of Windows reads quotes and `%` its own way, and opens the person's shell
in the same terminal once the agent has left. That shell has a console of its
own below the agent's last screen, so nothing typed for the agent runs there. Of
the files npm writes for a command it takes the one form npm writes; for any
other it says that it cannot start the agent from that file, and how to install
it. The agent's hooks reach Atlas by the program that lies
beside the app (`ontology-atlas-mcp.exe --agent-hook`), over a named pipe that
only this Windows account can open. A first message holds 24 KiB, about 8,000
Korean letters. Not there yet: Claude Code's list of sessions, more than one
Claude account, plan use, and a run that needs a sandbox, which Claude Code has
not on Windows.

## One list, and what opens beside it

The list on the left never leaves, whatever is open beside it, so the way back is any row of
it. From the top:

| Row | What opens beside the list |
|---|---|
| **New task** | the page a task starts on, over the project's terminal |
| The name of each open project | the terminals of its own folder |
| Each task, and each conversation in Atlas's own chat | its conversation or terminal, and its result |
| **Sessions in other apps**: each agent the person started in a terminal of their own | [what it does now](#an-agent-in-another-terminal), to look at |

One row is open at a time, and its name stands in the title bar. An agent that waits stands first among
the tasks, whatever is open.

### The card of a worktree

A right-click on a task (`Shift+F10` or the menu key on its row) opens a card beside the row. It says whose
work it is and since when it rests, and gives its branch and its folder: copy either, or show the folder in
Finder. **Rename** gives the task another name there, as does a double click on its row, or `F2`.

| The worktree | What the card says and offers |
|---|---|
| It is there | how many files are not committed, its branch and its folder; **End agent** while one runs, which asks first where a program would be cut off, and **Delete task** |
| It was cleared away, and the task was not deleted | when, and what is kept; **Bring back** and **Delete task** |
| It was cleared away, and something else stands at its place now | to move that elsewhere, how many files are kept, and the path; **Bring back** once the place is free |
| It is back, and other content stood in the way of kept files | how many are kept still; **Put files back**, and **Copy Git name** for an agent to get them by where the press cannot |

**Delete task**, there and in the menu of the task's tab, asks first and names what goes: uncommitted files and
files Git ignores by name, and how many commits no other branch has. A box keeps the branch, ticked at first for a
branch Atlas did not make. It then ends what runs, asks again where that wrote or committed something meanwhile, clears the worktree away and leaves the row for ten seconds with **Put back**, which makes the same folder
again at the same place with those files as they were. After that the kept files, the branch and the row are
gone, and commits that only the branch had with them. The task under it in the list opens at once. A base branch (`main`, `develop` and the like)
and a branch open in another folder stay, and the rest goes. A branch with a commit made after the question is not
deleted: the task is back in the list as **Not deleted**, and its card says why. Closing Atlas within the ten seconds leaves the task as cleared away.

A worktree with anything that could not be put back is not deleted, and the question says why: a file whose name may
hold a secret and that the branch's newest commit does not have, ignored, new or staged, more than 200 MB of ignored files, another
repository inside it, or an edit that Git was told to pass over. Its task can be taken off the list. Only what a package
manager or a build makes again is not put back: `node_modules`, Cargo's `target` and any cache marked as one. The
project's own folder and one on Atlas's list are never deleted, and nothing is without a press. Not on Windows,
where Atlas cannot tell which programs work in a folder.

## The bar at the foot of the window

It stands 32 px high under every screen of the app, so it moves nothing when the screen changes. The
website has none.

| Part | What it says | A press |
|---|---|---|
| Plan use, at the left | for each Claude account with a figure, how much of its 5-hour and weekly plan is used, the account of new tasks first; one, two or three of them by the width of the window, then **+1**; with no figure yet, what brings the first one: signing in to Claude, or starting work with it | raises the panel of the plans: every Claude account and, on a Mac that has Codex, a last row for it with the limits its own plan has. Codex is asked as the panel opens, as for [the menu bar](menu-bar.md#plan-use); until it first answers the row says so, and one with no figure says that |
| **Worktrees** | how many there are, and what is left in them, on hover | opens the worktree board in Work |
| **This computer** | CPU and memory as shares, and how many ports are open | raises the panel of this computer |
| **61 GB left on disk**, in Work, only while the disk runs short | the space that is left | raises the same panel |

**The panel of the plans** rises over its line and lists every Claude account, the one of new tasks first: for each
limit how much is used, how long until it starts anew, and from 85 % on in amber. Figures more than an hour old are
drawn back and say when they were read. An account without a figure says why: none came yet, nobody is signed in, the
last answer brought none, the shell decides the account, or its folder is not there. **Manage accounts** opens them in
Agents. It closes as the panel of this computer does, and only one of the two is open at a time.

**This computer** is a panel, not a screen: it rises from the bar over whatever is open and is as high as
what it says. The address does not change. The same press, Escape, a press beside it or another screen
lowers it. It shows what holds the cores, the memory, the disk and the ports now, with **Clear** for build
cache; **See everything** opens [This computer](./this-computer.md), the page with the chart.

The worktree board takes the whole page of Work, its list too. Its tab in the title bar, **Worktree board**,
stands beside the open task's name; that name, Escape or Work in the menu goes back to the work, and so does
a second press on the tab or on Worktrees.

The bar reads this computer every 15 seconds while the window is seen; Work reads it every 5 seconds and
tells the bar, so the two never say different figures. A figure that was not read, or whose read is off, is
a word, never a zero. Memory turns amber when macOS says that it is short, a plan from 85 % on. On Linux
there is no **This computer**, since neither load nor ports are read there.

In the panel of this computer one session can be marked: its programs and ports.
A press on it again lets it go; Escape goes back to the work, where that session is then open. Opening a place or leaving it adds a step to Back,
and Back and Forward find the task that was open at each step. Marking a session does not. The address holds the view, a
key such as `k3` that the page counts itself, and beside no place the open task (`task`): never a process id, a name or an id of Claude Code's. A key from before a
restart opens the view plain. The menu always opens the work, with the task or the
session that was open, also when it is pressed on Work itself. An address of the chart from before it left Work (`?view=timeline`) opens it on its page, with what it held. A task's agent has the task's name in all of them.

Each session has a number. A session takes the lowest free one and keeps it; one
to five have a colour, from six on the tile is neutral, and a number is free
again 15 minutes after its session ended. Numbers survive leaving the page and
start over for another repository.

## Which repository

Work reads the code folder connected to the open folder's project, the one
the map, Harness and Review read (`useBoundCodeFolder`); with none connected it
reads the repository the open folder lives in. With no folder open it reads the
one the last work was started in, so a restart asks for no folder again. When the connected folder is not
on the disk any more, that repository is offered instead of read
([the rule](map/node-datasheet.md)). **+**, beside **Projects**
over the list, grants a read of
another repository for this launch and records nothing. Each open folder keeps its
own choice, so the folder opened next is read by its own code. With no ontology folder
open, **Open an ontology folder** stands before the page name on every screen
and leads to the start screen.
Nothing in the repository is written. With no code folder connected and no
repository around the open folder, and when the recorded one is not granted, the
page is the shared preview stage (`PreviewStage`, `specimen="workshop"`): a plate
labelled Sample shows three worktrees, their state and the files each agent is
changing, then the way forward. Without a connection that is the shared
**Connect code folder** offer (`useCodeFolderOffer`), whose answer every screen
reads, and which names or asks for the project as [Harness](harness.md) does; for an ungranted folder it names that folder, and choosing it reads again
at once.

## What it reads

Every read goes through the hardened Git runner in `src-tauri/crates/git-calls/src/runner.rs`
(no hooks, no fsmonitor, no lazy fetch, no transport). Each part of a read has
a share of its deadline and is ended there with the program it started. A fact
it was reading shows as unknown, and the page asks for the rest within about a
minute, while what Git refuses for good is not asked for again. What Git did
answer about a head is kept, and one it was late for has more time at the next
ask, so a slow repository gets further each time; naming the base and the base's
own line start again each time. New commits show though the uncommitted files are
late, beside the files read before; a wholly late read hides the push count.
Only when Git does not list the worktrees within 30 seconds is the repository not
read: a board already shown stays with **read 5 min ago** beside its name, and a
first read says it was late. A folder that answers again is read at once. A cleanup plan that cannot read the
repository's branches or origin's refs lists nothing to remove. A read that
stalls or panics holds no place against the worktree reads that follow:

- `git worktree list --porcelain -z` gives one row per worktree. A worktree
  outside the chosen folder appears only when its `.git` file and the
  repository's record for it point at each other.
- A row whose head has commits the base branch (`origin/HEAD`, else `main`,
  else `master`, else without a remote the branch of the main checkout) does not
  have stands at **Working** with its commit count.
  The base is read at the fetched `origin/<base>`, since pull requests merge on
  the remote and the local branch is often left behind; only a local branch
  strictly ahead of the remote stays the base, and one that has gone its own
  way reads the remote only when it tracks it (a branch following a fork's
  upstream keeps its own line). The base branch's own row never counts
  unpushed commits as work beyond the base.
- A head with nothing beyond the base branch has **no commits beyond** it,
  naming the base branch. It is **merged**, and folds into the Merged group,
  only when its branch moved after it was created (the first entry of its
  reflog names another commit) and its head is an ancestor of the base branch
  off its first-parent line, or stands on that line and was committed on the
  branch itself, as its reflog says, which is what a fast-forward leaves; a branch created at a merged commit that never
  moved is not merged. When the first-parent line cannot be read the row says
  it was **not measured**. The main checkout and a worktree on the base branch
  are never merged rows, and a row a live session holds stays under it.
- A lock names its holder. Claude Code writes
  `claude agent agent-<id> (pid <pid> start <time>)`; the time is the session's
  start in UTC. Atlas reads the start time of that one pid (`proc_pidinfo` on
  macOS, `GetProcessTimes` on Windows, `/proc` on Linux) and compares it with
  the reason within one second (two on Linux): a match is a live holder, a
  mismatch or a gone pid is a lock left by an ended session, and a reason it
  cannot read counts as held. The lock time is the `locked` file's modified
  time.
- An agent program at work in a worktree holds it too, lock or not. Atlas
  lists the person's own processes and keeps, for each, only its parent, start
  time, executable path and working folder; never arguments or environment.
  A process whose working folder is in a worktree counts for the agent
  program above it (`claude` or Claude Code's `versions/<version>`, `codex`),
  so the Codex app's one background server shows in each worktree a command
  of its runs in. An agent the system launched (parent launchd or init), such
  as that server, is not counted for its own folder, so an idle Codex app
  shows nothing. A worktree stays credited for 90 seconds after its last
  sighting while that agent still runs; sampling is every one to four seconds
  while the screen is visible, so a command shorter than that may be missed.
  Only an agent's own command tree has its working folder read. A process of the same agent that
  locked worktrees joins that lock's session. Windows reads no processes: the
  snapshot's `agentProcessesRead` is `{ "kind": "unknown", "why": "no-source" }`
  there, never an empty list taken for "no agent". Where macOS or Linux has a list
  but does not give it, or gives one without Atlas itself in it, `why` is `refused`,
  `late` when it takes over two seconds and `failed` when Atlas's own read breaks
  off: a board read before that names an agent stays with its age, judged at the
  time it was read, so nobody on it turns quiet by the clock. With none the page
  says "Atlas could not read which agents work", that it tries again within about
  a minute, as each miss in a row doubles the wait from two seconds up to sixty,
  and draws only the conversations Atlas runs itself. `stopped` says that nothing
  reads them until Atlas is opened again, and so does the page, in the list
  where a board is still shown. The board, the
  session list and the watch for changes share one listing a second.
  Gemini CLI runs as `node` and is not named. The load read below adds memory,
  CPU time and program name for the processes under an agent, on macOS only.
- An agent of a panel or of a task runs in one of Atlas's own terminals, so it
  is found as any agent program is, and Atlas knows it for its own by the app's own
  process above it. The built-in agent has no program: its turn,
  and any request that waits, stands as **Agent in Atlas** on the worktree of
  its folder.

## Waiting for you

A program in a folder says an agent is there, not whether it works, has
finished its reply or has stopped to ask. Claude Code keeps that in its own
session list, and on macOS Work reads it:

- **The call.** `claude agents --json`, the program found at
  `~/.local/bin/claude`, `/opt/homebrew/bin/claude` or `/usr/local/bin/claude`
  and nowhere else, with no input and an environment of `HOME` and Claude
  Code's switch against nonessential traffic. It runs under macOS's sandbox
  with every network operation denied, so nothing leaves the Mac; it and
  anything it started are killed when it ends, or after five seconds or one
  mebibyte of output. Why:
  [the decision](../records/decisions/2026-11-23-work-status-session-list-no-network-929c2179-7882-4c40-a4bc-83cfbb2612cf.md).
- **When.** Only when a visible page asks: Work, or Needs you, which
  shows the sessions waiting for you
  ([the decision](../records/decisions/2026-12-19-for-you-reads-claude-sessions-37ad7ca2-e4bc-4da2-a0af-a31c35a8afaa.md)),
  while the session-list switch is on and a Claude Code process is seen: once
  in ten seconds, or a second after such a process appears or ends, one read
  serving both and never two at once. With neither page visible, no page asks;
  [the menu bar](menu-bar.md) asks for itself.
  A state can therefore show up to ten seconds late.
  While the processes are not read just now nothing is asked: the answer is
  `refused`, the sessions shown stay, and the reads menu and Needs you say that
  Atlas could not read which programs run. A switch that did not reach the app is
  sent again before each ask, and until then the read counts as failed. Where the list is never
  read, on Windows and Linux, the answer stays `unsupported`.
- **Whose.** Sessions in the repository's worktrees. In a build with Work, also
  those in the folder of a task Atlas started whose terminal is open here,
  whichever project is shown: Work alone draws them, on the task's own row.
  Rust takes the folders from its own list; the page sends none
  ([the decision](../records/decisions/2026-12-25-work-reads-its-own-tasks-in-any-project-96a5599f-9c14-49cf-92c5-775b32cf7c8e.md)).
- **What is kept.** For each session: its process id, its folder, its start,
  what it says of itself and, while **Show session names** is on, its name.
  Its ids are dropped as the list is parsed and reach nothing that is kept. A
  name is kept only when it is text: control and direction-override characters
  are removed, and it is cut to one line of at most 60 characters, never inside
  a Hangul syllable. It is held with the last list and dropped with it, never
  written to a file, a log or storage, and never sent to an agent or the
  network. Why:
  [the decision](../records/decisions/2026-11-25-work-status-session-names-3c8614d6-9b02-4b18-9e12-95d935c9434c.md).
  A session
  counts only when its process is one Work already shows and its folder
  lies in one of the repository's worktrees (the main checkout, a worktree
  under it, or one whose own `.git` file names this repository); the page
  receives the worktree, the process id, one of five states and the name, and
  nothing is written.

| The session says | Its row |
|---|---|
| it waits on a permission prompt or a sandbox request | first in the list: the question, the command, and where to answer |
| it waits for input, a dialog or a worker's request | the same, with its own question when the list gives one |
| it is busy | working, with the step it runs |
| it is idle | **finished** while not looked at, then **idle** |
| a background session failed | **failed**, under the waits |
| anything else, an unknown field, no list | its last line, as before |

The session that has waited longest heads the list, each wait an amber row with its command or
its question; a press opens the whole of it beside the list. An Atlas conversation's request is answered there with **Allow once**
and **Deny**, the two options its own card offers, sent through that card; a
request that needs its card (a change to review) offers **Open there**, and so
does a command or path the card cannot show to its end, so Allow never approves
words the person cannot see. **Open there** opens the conversation that asks, a
workarounds fix's own included. A request from another folder than the open one
has no such button, since that screen would show the open folder's conversation:
its card says to open that folder in Atlas, and names it. Focus moves to Deny only when the card first
appears and nothing else holds focus. An answer button ignores presses, and a
held key, for 500 ms after it appeared, moved or changed its request. A plain
`git push` of the worktree's own commits asks **Push 2 commits to origin?**
with what a yes does (**Only the 2 commits go up. 3 uncommitted files stay.**),
for an Atlas conversation and an agent started elsewhere alike; **See 2 commits**
shows them and answers nothing. While Work shows a conversation's
request, that request's work card steps aside. An agent started outside Atlas is
never answered here: its card says where to answer, **Answer in Claude Code in
iTerm**, and the folder, with no button.

## An agent in another terminal

Every agent the person started outside Atlas is a row under **Sessions in other apps**, always in
sight, by its session number, so no row changes place as they work. The row holds its name (the
session's, else its branch), its state as a shape that turns only while it works and stands still once it is quiet, the command it runs now, and for how long, or since when that uses no CPU. Where no list tells what its session
does, the row says **Running**, as its program is, and never Working; one closed at rest stays as it was
while its program ends. One that waits
stands among the tasks instead, and its request says where to answer.

A press opens it beside the list. Where a task has its terminal, a guide says first in which app this
session's terminal is, by name where Atlas knows the app, and that it can only be looked at here. While the
agent works the whole middle stands in a teal ring with a light running along its top; at rest there is no
light, and a mark says **Stopped**, **May have stopped** (quiet), **Failed** or **Ended**.

A Claude Code session at rest in a worktree says that it can go on here once it is ended in its own app. Once it
has ended, the guide has a button, **Continue here**: Atlas makes a task of that worktree and opens the same conversation in
its terminal with Claude Code's own `--resume`, under the account it ran with, whether or not Settings lists that one; from then on it is a task like any other. A
worktree on no branch first gets a new one at the commit it stands at, which the guide says before the press: no file changes, committed or not, and where
Claude Code does not open, the branch goes again. A rebase or a bisect that is not finished there has to end first. One that ran in the project's own
folder goes on in a terminal tab of that folder, which bears its name, and no task is made; each that ended there lately stands in the list, also beside
others at work. The
other app's window and commands that ran there do not come along. The sentence under the button says why where it cannot:
the session still runs somewhere or may (two programs in one conversation would lose messages), the
sign-in folder it ran with is gone, it ran with an API key or another server (no file says which), Claude Code would open with another sign-in or none, or does not tell, its worktree has a task already or is gone, its main folder is not open in Atlas, or Atlas did not see the session while it ran.
Other agents than Claude Code have no button. On macOS alone, as the list is read there.

Then one sentence says what it does, and whether it needs the person. One at rest is said to have answered, never to be done, as an agent that asks in plain words rests
too. Under that stand, for a Claude Code session, **Your last request** and, once the agent rests, over it
**Its last answer**, with its tables and code and without its pictures: a long one shows its start and its closing words, where an agent asks, and opens
on a press, and one longer than Atlas reads says where the rest is. Atlas reads the two from the session's own
file for the opened session alone, with what looks like a password or a key masked, and holds them only while it
is open; a request that no mark tells to be the person's own is not shown. **Last request and answer** in
Settings switches it off. Then comes what it does **now**: the words the agent gave the step where it gave any, and the
command on one line. Work handed to subagents is a lane for each task: a mark
and a word for what it is at (reading, editing, tests, build and checks, web search, a command), and a bar
from when it began until now, the longest over the whole row; a step that takes over a minute says for how
long; the session's own earlier steps are left out
meanwhile. Otherwise its last five steps stand there with the time of each, the rest a press away, and how
long one took from a minute up, then its background jobs. One that waits shows its question and whole
command first, on a terminal's dark ground, with the amber mark its row has and no other colour. Its
changes stand at the right where the window has room for both, else over its last steps; with none, one
line says so and no panel stands there. Nothing is sent to its program.

That panel says what is **left to do**, a card for each worktree the session worked in: its own, and any other it ran a
command in while Atlas looked, where something was written or committed since the session began, no other session
stands and something is left. A worktree says the first of these that is true: files not committed; commits only on this computer; commits
pushed but not in the main branch; commits not in the main branch, where no remote has that one either. While the agent works
the card says that and names the branch. At rest a sentence
to give the agent stands under it to copy; Atlas sends nothing to an agent of another app. After a push or a merge the card says that it checks how far the
commits got, until Git has answered again, which takes up to a minute where many worktrees are read. Beside an agent
that is silent in its turn, or while another one still works in the same worktree, no next step is said either; nor where Git did not
answer. A branch whose changes a commit of the main branch has as other commits, as after a squash merge, has nothing left, also once the main branch changed the same files again. That commit is looked for among the newest 64 of the main branch that touched the branch's files, so a branch that is not found there is said to be not found, never missing. Only a commit from after the two parted counts, and work the main branch took back later still counts as merged. A session's own worktree with nothing left is one line. Commits that another local branch holds too are not told apart yet.
Under the cards stand the changed files of one worktree, those not committed or else those of its commits, folded by the folder at
the top with how many each has; up to five stand open. Of several worktrees it is one with files not committed, else the
first whose files were all read by name (60 at most for commits). The map concepts that cite them are a folded line. The commits are listed once a request to push asks to see them.

One that ends while it is open stays, in its row and beside the list, and says when it ended until the person
opens something else. One that can go on here stays in the list for 15 minutes after its end, whether it was open or
not, unless the page is loaded again or another project opened: the newest of a worktree, and none where a task or another agent is by now. Whatever empties the pane by itself, the form for a new task takes no typing focus.

- **failed**: the session ended failed, or the newest step of it and its subagents
  failed and nothing followed for 60 seconds.
- **quiet**: no sign for ten minutes (a step, its programs' CPU, or a file change
  when it is alone in its worktree), or the running command's programs gone for
  two minutes. An agent whose steps are not read is not called quiet for its age.
  One that has not worked in the worktree for 90 seconds, whose program runs on and
  which left files not committed, is quiet since it was last seen there.
- **ended**: a whole list of this computer's programs no longer names it and it left
  files not committed. The row says when it was last seen at work, also when it ended
  while another page was open, and goes once it is opened or nothing is left to
  commit. A list that was late or refused ends nobody. Atlas remembers who left in
  memory, the last 64, since it started.
- **finished**: opening the row makes it idle.

No row moves, enters or grows while the pointer or focus is in the list, and for
one second after; its words change at once, so a new wait is told where the row stands.
While its steps are scrolled, new ones wait behind **2 new steps**.

## This computer

A bar each for the cores, the memory and the disk, in each session's colour for the first two, with what is
in use of the whole and what is left; each adds up to the computer's own figure. When the computer is busy or overloaded the
bar it concerns says why (**16.6 of 18 cores in use**, **Memory is running low**). The work waiting
for the cores is named as the last minute's average, since cores can be free now beside it.

Then the disk: its size, what is free, a bar of what is used, and how much of it is
**build cache**, what Cargo leaves behind and makes again, for all worktrees of the repository. The free figure is
amber under a tenth of the disk, when **Clear** is the filled button, and red under 5 GB.
**Clear** appears once the amount is known, and takes only what that reading counted. It first takes what the next build misses least
(it is slower, once); when that gives nothing more and 1 GB or more is left in whole
folders, the button names that amount (**Clear 45 GB more**) and the note says that the
next build starts over. A finished program that loads a library from the build folder, which is
rare, does not start after that until the next build, so the note then promises only the code. **Stop** ends a clear after the folder that goes now, and stays,
busy, until it is gone; pressed while Atlas still looks for what may go, it is kept and ends
the clear at its first folder. A clear goes on while something else is open; the line then says when it
ended and how much free space grew, once to a screen reader. A second press while one goes on, or within half a
second, does nothing. With nothing left to clear the button is **Clean up worktrees**, below,
when Git knows of a merged worktree. The amount is rounded down, to 5 GB above 20. Sizes of the disk count
1 GB as 1,000,000,000 bytes, as macOS does. The free
figure is read each second while an amount is measured or a clear goes on (four times a second on the page of this computer while its folders are first counted), else each minute;
nothing is read while the page is hidden, and the amount is measured again each time it comes into view. Spec:
[build output](../specs/2026-12-25-build-output.md).

**Auto-clear build cache when space is low**, a row of This computer › Clean up, is off until the person picks an
amount from its list (below 100, 200 or 300 GB free; 25, 50 or 100 on a disk under 500 GB), which says
first that it does not ask. It holds for this repository, whichever of its worktrees is open, and does nothing while its folder is off Atlas's list. Atlas then looks at the disk each minute
while it is open, on any screen. Under the amount it clears what a press would, one folder at a time, what the
next build needs least first, and ends once the amount is free. There is no **Clear** then; the line says
**Auto-clear on**, with when it last cleared and how much that freed, or how long the disk could not be
checked, or that a clear failed or freed nothing. Another amount, or **Off**, ends a clear of its own before the next folder.
Whole folders go only in a look that finds nothing left for the first step, so at the earliest a minute after it
cleared something, when the disk has had time to show the space.
When Atlas can clear no more and less than half the amount is free, the free figure is amber, **61 GB left
on disk** stands in the bar at the foot of the window, and one system notice goes out; the next only after
the amount was free again. The notice follows **Show in Notification Center** in Settings. The app says the same in a
message with **Show**, once the person looks at the window, since macOS shows no banner over the app in front.
Switching the rule on where none was on sends a notice too (**Build cache auto-clear is on**): macOS keeps back the first
notice an app ever sends and asks whether to allow them, and that question must not cost the one about the disk.
A clear of its own is told in a message on whatever screen is open (**Build cache auto-cleared: 4 GB more free**, with
**Show**), once the person looks at the window and at most every 10 minutes for all of them; not while the panel of this computer is open, whose line says it. Without the rule that
line stands under a tenth of the disk.

A map kept inside a repository tells of the builds of the whole repository around it, not of the map's
folder alone.

**Atlas says that build cache piled up** (**60 GB of build cache has piled up**, with **Set auto-clear**,
which raises this panel). It looks from three minutes after Atlas opens, on a Mac, while no rule is on: 20 GB or more that
could go, or 5 GB on a disk with less than a fifth free. Reading every build takes seconds, so each start of
Atlas reads them once, unless the panel did, and again only after 10 GB of free space went. A repository
that does not list the opened checkout as its own, as for a copied worktree, is never read or cleared. The
message comes while the person looks at the window, once each time Atlas runs, until they press or close it on
this computer; whoever has a rule on is told nothing. The same row is found by **build cache** or **disk space** in Command-K (**This computer**).

Then the ports: listening TCP only, of this account only. Servers come first, in one block, each a bar: a
grey plate with every port it listens on, then what it is, how long it has run and for whom. A
server is every port a session or an agent holds, and outside them a program that runs a
script, or Node.js, Python or Java in a folder of its own or without an app's name. The bar
leads with where: the last name of the folder it runs in, after its worktree's
(`main-5/web`), and after a folder above it when two rows would read alike (`shop/web`,
`blog/web`); the home folder, `/`, a temporary folder itself and a name that looks like a
secret show nothing. Under it stands what: for a Node.js or Python program the file name of
the script it runs (`vite.js`), and **Node.js** or **Python** when there is none to tell
(`python -m`, `node -e`, an option Atlas does not know, a program that renamed itself, as
Next.js does); else the program's or app's name, an app's also for a Node.js or Python it
brought along. Without a folder to name, what leads. Whose: a session by its numbered tile, the
only colour here, and its name; **Agent outside this repository** when the agent's own folder
lies in no worktree of this one; **An agent** for any other this page does not list; or
**Outside sessions**. The time is how long the program has run, from a day on in whole days.
Sessions' servers stand first, then those of agents outside, then the others. Past eight
ports a bar counts the rest. A program's child that listens on the same port has no row of
its own. One program is one bar.

**Apps and macOS** follow in a second block of small cells, by lowest port: one for each app name, with
the ports of all its processes, **macOS** beside a system program, the oldest time, and
a folder when one has a name to show. More than three ports take a cell of two columns, and past seven it names
six and counts the rest. No cell has a Stop. Why:
[the decision](../records/decisions/2026-12-25-monitor-draws-servers-as-bars-and-apps-as-cells-ab6dd8ed-614a-423f-af00-19f6d17f5a0d.md).

Then the programs of each session. **Agents in other folders** follow, one row for
each agent and folder: the folder's name, its cores and memory with everything it
runs, Claude Code or Codex, and the kinds of program. They cannot be pressed or
stopped, and the largest come first. Last come the largest programs outside sessions by name,
with what no name covers as **macOS and everything else**. That row comes first of them
once it holds more cores or more memory than all the named ones together. At most 20 rows; what
is past them, and an agent this page does not list whose folder lies in a worktree Git
lists, counts in that last row. An agent whose worktree was removed under it has a row. Beside a folder that is no repository,
every agent of another folder has one. Why: the decisions on [where and whose](../records/decisions/2026-12-22-port-rows-say-where-and-whose-05d8f261-26c0-49ca-923d-1d5a82cedc63.md)
on [agents in other folders](../records/decisions/2026-12-25-monitor-names-agents-of-other-folders-c7fa3bb3-9136-44a6-b195-3661d60adb1d.md)
and on [the script's name](../records/decisions/2026-12-22-monitor-names-a-servers-script-f3b4bb8a-7185-4d25-bdf8-9e7413c0339d.md).

**Stop server** stands on a port when a session's agent started the server
through a shell, or when no agent is behind it and it runs from a folder of this repository, by
[the rule of the ports of this computer](./this-computer.md#ports); and it is Node.js, Python or Java; never under an agent outside
this repository. An agent of Atlas's own panel is a session like any other here. The bar then asks, under a
first line that stays where it was, **Stop the server on :4400, :24678?**, naming every port, and says what
stops, that the session goes on and may start it again, its running step and the
memory when read, with the focus on Cancel; a press in its first half second does
nothing. Yes is sent once, for the server the question was drawn from: Atlas
looks again, sends one `SIGTERM` when nothing about it changed, one port more or
fewer included, and else says that nothing was stopped and why. A server that shares a
port with another of its session has no Stop. After 5 seconds the row says one of these in place of its line, for
60 seconds, and names only the ports still held: stopped; still running; still running with its
port closed, as a server that waits for its last visitor, with its memory; stopped while another
program uses the port; or started again, by one that did not listen there before. Memory below
0.1 GB is left out. When the server ended and the system
then refused its list of processes, the row says that it ended and that Atlas
could not check whether something it started still uses the port. When the system refused
every such list after the signal, the row says that Atlas asked the server to stop and could
not check whether it did, until a sample that began later lists the server or 60 seconds
pass. When only the later ones were refused, the last one answered counts. Hiding the page
closes the question. Each stop is a line in `<app data>/acts.log`, written before the signal:
time, program, up to eight ports, the repository's mark and the result, no path. The `server-stop.log` of an older
Atlas stays on disk unread. Why:
[the decision](../records/decisions/2026-12-22-ports-and-programs-outside-sessions-e161d909-8221-4ae8-8873-0b795a8863bf.md).

## Worktrees

**Worktree board** shows ten or twenty worktrees at once (`src/views/work-status/model/board/`). Its list has one line for each
agent and for each worktree without one, by who needs the person first: Waiting for you, Failed, Working, To merge, To commit, and
folded No changes and Merged. The main checkout has a line only while something is left in it; on the branch the others
merge into, that stands under To commit. A line says who, what now
and, in a wide window, how busy the last hour was: thirty bars of two minutes, of the agent's steps, or of changed files
where no steps are read. An agent that ended its last step five minutes ago, or runs a command that uses no processor
time, reads **no change for 14 min**, also where it shares a file; a long build that works does not. Two worktrees
that have the same file uncommitted, both changed within an hour, carry a mark and lead to **Compare changes**, also once
their agents finished; two at work stand together, each with the file's name. No line moves
while the pointer or the keyboard is among them.

The chosen line opens beside the list: its name and request, what it asks with the answer in place (or where to answer it),
the other agent on the same file with **Compare changes** and the way to it, or what it does now; then how far it is (Start, Change, Push, Merge; no Push where the repository has no remote),
what happened with its time (commits, tests, builds, pushes, work handed to subagents, and the last steps where that is
little), and what it changed: up to eight files by name, more by folder. Work to merge has a neutral mark, says whether it is
pushed, and **Tests not checked** where Atlas saw no test end. **Terminal**
or a double press goes to the agent, **See its steps** to one in another app, **Hand to an agent** starts one on a branch nobody
works on. After an answer the board stays. Which line is open is kept while Atlas runs and is not in the address. The board
is worked out only while it is open, from what Work already reads.

**Compare changes** puts what the two worktrees each changed in that file in the place of the panel
(`ui/work/board/ComparePanel.tsx`, `model/board/two-changes.ts`). One sentence comes first: whether both changed the same
lines, which conflict in a merge, or none. Then the places both changed, side by side, those only one changed, and those
both changed alike. Changes that touch are one place, as in Git. Each side is counted from where its branch began,
commits included; where the two began from different versions of the file, it says that it cannot tell. The text stays as
it was read until the person asks for the newer one. Escape or the cross closes it.

A line whose agent wrote with other sessions of Claude Code in the last 15 minutes lists them, with how often and when, and
those have a mark in the list. Atlas reads only which session sent a message and when, never what it says, and only between
sessions that are on this list. [The decision](../records/decisions/2026-12-30-board-tells-messages-and-compares-71bea966-cda5-43f8-80ab-2fcdcb72086a.md).

**Clean up worktrees** stands in the title bar with no count, since the press asks origin first and
can find more, a branch without a worktree among them; the question counts what goes. The Git screen's Ontology leads here when a
worktree is merged. A pair of branches that collides shows as **1 conflict**
at To merge, a link that opens Harness › Conflicts, while the repository is the one Harness reads.
Branches are compared only while Worktrees is open, since comparing runs Git in every changed worktree.

## What this screen reads

The sliders button at the end of the title bar, while the worktrees are open, and at the top of the panel of this computer in Work, opens **What this screen reads**: one
row each for session status, session names, what each agent is doing, file
changes, and memory, CPU, GPU and ports, each with a switch, all on by default,
and one for the names of changed files, which has none since it is a Git read like the
worktree list. **How each one is read**, folded beneath, holds the full account.
The choices are kept in the app's storage, the app holds each one too and reads
nothing a switch covers until the page has sent it, and
Settings › Privacy · data has the same switches.

| Switched off | What stays |
|---|---|
| Session status | agents by worktree, with no wait, name, step or tool use; the list says **Session status off** with **Turn on**. The app starts no `claude` and drops the last list |
| Session names | each agent's branch in place of its name |
| What each agent is doing | rows name running programs; the chart keeps its line and tool uses |
| File changes | when a worktree last changed comes from Git alone |
| Memory, CPU, GPU, ports | the bar says **Reading is off**; the panel says so with **Turn on**; the chart keeps its tool uses |

A session list that could not be read says why there: Claude Code was not found
in the three folders, did not answer within five seconds, ended with an error, or
printed a form Atlas does not know. Until a list is read again, each session keeps
the last thing it said of itself, so one that waits for you still waits: for ten
minutes at most, and no longer than until it uses a tool. Limits: Claude Code only and macOS only; a
session missing from the list is not counted or named.

## Steps and file names

While Work or [This computer](./this-computer.md) is visible and steps are on, the app reads every five seconds the
last 15 minutes of each session's and running subagent's steps from Claude Code's
own files, at most 200 for one and 5,000 in all. A session is read back at 2 MiB a
read and 8 MiB in all until 15 minutes are covered, and again after a hide longer
than 10 seconds. One that ended keeps its steps where it is open until they are 15
minutes old. The steps are in memory only, in the app and the page, and leave
both when the switch goes off, the repository changes or the page has been hidden
for 10 seconds.

A command is shown as written, its home folder as `~`, with passwords and tokens
in the forms Atlas knows as dots. That list is not a proof: a secret in another
form stays readable, and
[the exception](../../.claude/rules/surface-exceptions-workshop.md) names the ones
known to.

The page receives the names of at most 500 files not committed and 60 committed ones of each listed
worktree, from the Git read that counts them. No file is opened, and Windows reads none.

## Load

On macOS, every five seconds while Work or [This computer](./this-computer.md) is visible and load is on, and under the same switch while the panel of
[the menu bar](menu-bar.md#this-mac) is open, the app
reads memory, CPU time, name and listening TCP ports of each of the person's own
processes; the working folder of one that listens on a port and of the agent it runs
for, once while samples follow one another, and again before a stop is sent; the program path of one outside every agent or listening, of which only a
name is kept; and for the whole Mac memory in use, macOS's pressure level, CPU in use,
its 1-minute load average and the GPU's busy percentage. The time of a
program that started and ended between two samples counts for the program that ran it.
For a Node.js or Python
program that listens, macOS hands over its whole command line and environment, as
often: Atlas keeps the script's file name and erases the rest at once. It asks for
no other program's, a runtime an app brought included, opens no file, starts no program and needs no administrator rights.
Samples, the folders, script names and the offers of a stop leave memory 10 seconds
after the last ask; ports with their folders, and names of programs outside sessions,
also leave the page 10 seconds after it hides, while the totals stay.
Where the system has no load source (Windows, Linux) the load answer is
`{ "kind": "unknown", "why": "no-source" }`, which the page takes at once as
unsupported and does not ask again while the screen stays visible (hiding and showing it asks once more);
`null` still means Rust holds load off, and the page asks again. Every repository
is answered from one sample, so two asks at once both get figures, and another
repository's first figure has its CPU use. A sample that takes longer than four seconds is
late, and the page keeps the last one. The snapshot's `loadRead` says whether there is a source without an ask, so
the page knows Linux while load is switched off. Why:
[the decision](../records/decisions/2026-11-25-work-status-load-read-43842310-f121-42ab-973d-4b72806a0f94.md).

Programs are grouped by name: agent programs, Node.js, Rust build, Java, Xcode
build, Python, Git, and other programs. CPU is said in cores. GPU use is the whole
Mac's, since macOS names no program for it without administrator rights. A
failed sample says so in the panel; a Mac that reports no GPU figure shows none.

The page also sends the pids of the listed sessions, at most 64,
and Rust credits each process it already measured to a session the page sent:
an Atlas agent session when one is among its ancestors, else the nearest agent
program among itself and its ancestors whose pid was sent, so a session started
inside another keeps its own tree. Only a pid the page sent comes back. A session whose figure Rust did not
give, such as one Atlas knows no pid for, shows no load line. Why:
[the decision](../records/decisions/2026-11-25-work-status-session-load-635500f0-5355-46c2-a37f-93d4cac16afc.md).

Busy and overloaded are judged from the load: overloaded from critical memory
pressure or 2.5 times as much work as the cores can run (macOS's 1-minute load
average), busy from as much work as cores, high pressure, 90 % or more of the
cores in use, or the GPU at 90 % or more for six samples. The first sample, and a
cores figure that follows none, set the judgement at once; after that a change
waits for six samples in a row, and it steps down only under 2 or 0.8 times and
80 % of the cores.

## File changes

On macOS, while Work is visible and **Watch file changes** is on, the
app takes macOS's file-change notices for the folder of each worktree, through
the watcher the folder watch already uses: one watcher for every worktree. A notice counts as a file change
when its path is not under `.git`, not under a dependency or build folder
(`node_modules`, `target`, `.next`, `out`, `dist`, `build`, `.gradle`,
`DerivedData`, `Pods`, `.venv`, `__pycache__`, `coverage`) and not ignored by
Git; Git answers that through the hardened runner at most once per worktree in
ten seconds, and never twice for one path until that worktree's `.gitignore`
changes. No file is opened and no file name is kept: per worktree the app holds
the time of the last counted change and counts in ten-second steps for an hour
(99 at most per step). When macOS says it dropped notices it names a folder,
often `/`: each worktree holding that folder or inside it counts one change in
that step, and nothing is rescanned. Why:
[the decision](../records/decisions/2026-11-25-work-status-file-change-notices-1c163935-120b-4f73-9c2e-9cf11f023ee3.md).

The page asks every two seconds while visible, and the app answers from memory.
A counted change sets when the worktree last changed, which the worktree list
shows; the file's name follows from the next Git read, which the change makes
due, still at most once in ten seconds. A change promotes no row and names no
state. Hidden, no watcher runs and the hour has gaps; switched off, no count is
held. While Git is in front the same watcher sees the open folder's worktree alone, and the counts
of the others wait: [the decision](../records/decisions/2026-12-24-git-watches-the-open-folders-worktree-10c3e187-8fdc-4e17-aa31-255b398df9af.md).

## Live updates

While the screen is visible, it stats Git's worktree records and the base
branch's ref, and asks whether each locked pid still runs
(`work_status_fingerprint`, no process spawned): a second after a change, then
at twice the interval each time nothing changed, up to four seconds. It reads
again only when any of that changed: a worktree added or removed, locked or
unlocked, committed to, merged into the base branch, or its session ended. A
change shows within one interval plus one read, at most about five seconds. A hidden screen asks nothing and reads
once when it shows again; relative ages move once a minute. What each worktree
is doing comes from a second read of one worktree at a time (`work_status_activity`:
`git log -3` beyond the base branch and `git status`, about 150 ms of Git CPU on
this repository): after its stamp moved or a file change was counted, and never more than once in
ten seconds for one worktree. The stamp is stats of the worktree's `HEAD`, `index` and reflog, of
the base branch's refs, of the packed refs and of each remote's ref of its branch, so a push from a
terminal takes back "Push 3 commits" at the next stamp. A worktree an agent works in is also read
once a minute when nothing was told, because macOS can drop a notice; where nobody watches it,
the watcher reported an error, or a read in the last ten minutes found a changed file no notice
told of, on a beat that shares six reads a minute across those worktrees. The
base's reference is asked of Git once for all of them, until one of its refs moves. A subject
is capped at 200 characters with control and direction-override characters
removed.

A new command stays at least two seconds, a light appears once, and nothing on the
page pulses; figures, bars and times change without motion, and with reduced
motion everything appears in place. A wait, the result of the person's own act,
and a load read that fails or returns are each spoken once; no step, time or
figure is.

## Clean up worktrees

When the repository has a worktree besides the main checkout, the worktree board offers
**Clean up worktrees** in the title bar (macOS app; not on Windows, which reads no process's working
folder). One press runs `git fetch --prune origin` (the `git-remote` outbound
row), then Rust lists every worktree and local branch whose head
`origin/<base>` holds by the merged rule above, and keeps any of them that is
the main checkout or the base, is the folder of a task Atlas lists, also where Git moved it (its own card
clears it away), may be one because a task of that list could not be read, has no commit of its own (never moved, or on the
base's own line) and was used within a day, has uncommitted or untracked
changes, a live lock, any of the person's processes working inside (an idle
terminal shell included), an
`origin/<branch>` with commits it lacks, a nested `.git`, a secret name, or an
ignored path that no build or package manager makes again and the main checkout does not also have, ignored,
at the same place. Where the folder lies makes no difference. A use is a write to its head, its index, its top
folder or its build output. One without a commit of its own also stays while a commit is named by its logs
alone. An ignored file in a folder both have, which the main checkout lacks or has with other bytes and no build
makes, goes into Git first, under `refs/atlas/tidied/cleanup/`, is read back and compared, and Put back brings
it. Git keeps it for 30 days, also after Atlas closed: `git worktree add --detach <folder> <ref>^1`, then `git stash apply <ref>`
in that folder, takes it out. A folder with a tool's own name (`.next`, `.nuxt`, `.svelte-kit`, `.turbo`, `.parcel-cache`,
`.gradle`, `__pycache__`) goes unheld, as a build's does. Right before the folder goes, Atlas compares once more, and
a file written since keeps it. Above 200 MB or 20,000 such
files the worktree stays. A build folder is known by what the tool wrote in it: Cargo's
`.rustc_info.json`, or a `CACHEDIR.TAG` with its standard first line. It keeps one
that holds another worktree or a `.git` at any depth, one with a secret name at any depth of an ignored folder (`node_modules` and Cargo's
`target` aside, and a marked cache where the main checkout has that folder too), one with more ignored files than it
looks through (a million entries) or a folder it cannot read, one with a submodule, which Git refuses to remove, and a
worktree and its branch while a rebase, merge, pick, revert, `git am` or bisect is unfinished.
A failed fetch judges from the last fetched `origin/<base>` and says when that
was; a repository without `origin` judges from the local base. Every worktree has
an answer: what is not removed is named with why, the main checkout and one whose
folder is gone included; a branch without a worktree that never moved is left out. A
branch Put back made is left alone, with its worktree, until it moves, and its row says
so; Git keeps no such mark for a detached worktree, which reads as having no commit of
its own.

The cleanup dialog opens in the centre. Only the first press on this Mac shows
the plan with **Remove N** and Cancel (Cancel holds the focus), and each press after a
cleanup of this repository that Atlas closed on (or of a branch of that name in a folder that may have been moved), until its Remove or the row's Dismiss
in Needs you; the plan lasts ten minutes. Other presses remove at once, one item at a time, oldest last
commit first, and each step reaches the page as it happens. Cleaning up and Put back
are acts of the door ([acts](../architecture/acts.md)): before each item Rust writes a line
(time, branch or the last name of a detached worktree's folder, head sha, number of
worktrees, the repository's mark; no path) in `<app data>/acts.log` and its
result after, and an item whose line cannot be written is not touched. It reads the item
again (a change keeps it as `kept.changed`), once more right before Git deletes it, unlocks a stale lock, runs
`git worktree remove` without `--force`, and deletes the branch only while it
still points at the checked sha; no branch on origin is deleted. Rows read
Waiting, Removing… and Removed · sha; the removing row wears the run-stage
pulse, still under Reduce Motion, and the count and the time left (from the
items that finished) count up. **Hide** closes the dialog and the button reads
`cleanup.header.running`, then `cleanup.header.done`; pressing it reopens the dialog
with the run or its result, never a second removal. When Atlas cannot tell whether an item
was removed, or the answer of the press was lost, its row says so and names the folder to
look at; the next removal starts from a new plan. An item that was not removed says why.
At the end the dialog shows the disk space this disk gained, every kept item by name under
its reason, and **Put back**, which recreates each branch at its sha and each worktree at
its path, with the branch's own settings. An item comes back whole, or in part (its folder's
place is taken, or Git stopped at the folder or the settings), and Put back is offered again until every item is
whole or the dialog is closed with **Close**. Once anything came back, the title and
the line under it say how much is back, and the disk space is no longer claimed. Ignored
build folders are not put back. Removing a worktree with a 5.1 GB `target`
took 1.6 s on this Mac. Spec:
[one-press cleanup](../specs/2026-12-20-workshop-one-press-cleanup.md).

## States

| State | What shows |
|---|---|
| No repository, or the open folder is in none, is not code without a map, and no code folder is connected | which project to work in, with the Connect code folder offer; no list. Where tasks were started before, their list. The panel of this computer offers the choice of a folder until one may be read |
| Not a repository | the page a task starts on, whose box says `workStatus.notRepository` and starts nothing, over the folder's own terminal; only for a folder a person picked or connected, or for code without a map that was opened itself |
| Git refuses the repository (damaged, or owned by another user) | the shared failure stage: `workStatus.gitRefused` naming the repository, `workStatus.gitRefusedBody`, which names `git status`, and Read again |
| A first read that Git did not finish in 30 seconds | the shared failure stage: `workStatus.unreadable` naming the repository, `workStatus.lateBody`, and Read again; Atlas asks again a minute after each late read |
| Git missing | `atlasGit.install.*` |
| Unreadable or not granted | the shared failure stage: `workStatus.unreadable` naming the repository, `workStatus.unreadableBody`, and Choose another folder; no native error text |
| Reading | the bar says **Reading**, without a figure, until this computer is read once |
| No agent at work | the page a task starts on; this computer alone in its panel |
| A load sample failed, or none came for 15 seconds | **Not read** in the bar once its own reading fails too; the panel keeps the last figures dim, with no Stop on an old port; the return is spoken |
| Build output: no amount yet · clearing · nothing left · none at all | **Measuring build cache** · **Clearing build cache** · **No build cache to clear** · **No Cargo build cache in this folder**, without a note |
| A clear failed, or free space did not grow | `workStatus.disk.failed`, `workStatus.disk.partly` (something in a folder could not be deleted) or `workStatus.disk.noGain`, with **Clear**; when free space did not grow and only whole folders are left, their amount on the button and the note that the next build starts over |
| Auto-clear is on: nothing to do yet or cleared · could not look for 10 minutes · the last try did not help · the choice was not kept | `workStatus.disk.rule.checked` or `workStatus.disk.rule.result` · `workStatus.disk.rule.missed` with how long · `workStatus.disk.failed` or `workStatus.disk.noGain` · `workStatus.disk.rule.refused` in the row, and what stood before stands |
| The disk was not read, or clearing is not offered there | no disk block |
| No port | **No port to show** |
| Only the main checkout | **Only the main checkout is here** |
| Windows | the tasks and their terminals, and Worktrees; the panel says `workStatus.platform.windows` and leads nowhere |
| Linux | the tasks and their terminals, agents by worktree, and Worktrees; no **This computer** in the bar |

`tests/e2e/monitor-states.spec.ts` walks them.

Work status draws no Moru.

## Not yet

Ending an agent, stopping a program outside sessions, the sessions of agents in
other folders, a file's diff, leftover processes, hooks, clearing build output while Atlas is closed, pre-push and CI
are not here. A waiting Codex session has no list to read. A process's command
line is not read, so Node.js is not told into Vitest or Vite, and a server its
session detached stands outside sessions. Nothing is read while Work is
hidden.

Of agents on Windows three things are open:

- Codex's hook line names `C:\Windows` outright, so Codex is not heard where
  Windows lies elsewhere. With cmd as Codex's shell, a user folder with `&` in
  its name splits the path of the program that carries the hook.
- No test on Windows shows how long a hook waits for an Atlas that hangs.
- The folder of a run is closed to other accounts by its permissions. A `TEMP`
  on a drive that keeps none, as FAT, protects nothing in it.
