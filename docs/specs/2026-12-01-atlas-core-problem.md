---
title: Atlas core problem definition
doc_type: spec
status: draft
area: architecture
date: 2026-12-01
decisions: [b6aa98bb-dbd1-4ab4-9d92-86d7fcd5e2e5]
---

# Atlas core problem definition

**In one minute.** This is the problem, stated before any design. Atlas has three things to get
right at once, and this document says what "right" means for each in a way that can fail.

- **Goal 1, agents inside Workshop.** The person runs many coding agents and today goes back and
  forth between terminals and Atlas to see which one needs an answer. Solved means: an agent starts
  on a press in a real terminal inside Workshop, a row says what each one is doing or why it waits,
  the person answers in its terminal, and what it changed is one press away.
- **Goal 2, bots a person makes.** A person gives a helper a standing job as one Markdown file in
  the vault. Solved means: a bot that arrived by `git pull` or was edited does nothing on this
  computer until the person allows it here, a request outside what its file allows is refused in
  Rust and recorded, and ceilings refuse instead of shortening.
- **Goal 3, one structure.** Every screen and domain is built the same way, so the two goals above
  do not become two more apps inside the app. Solved means: a fact shown in two tabs is the same
  fact, every message between the page and Rust is a Rust type with generated TypeScript, every fact
  has one owner, and each of these fails in CI when it stops being true.
- **Why Atlas and not another tool.** Other tools already run many agents in terminals and run
  bots on a schedule. Atlas earns a place only by what they do not do: a waiting agent's reason
  that can be trusted, review of what it changed in the product's own terms, bots whose limits hold
  in Rust and whose results are drafts, and all of it local with no account (section 1, "What
  only Atlas does").
- Section 5 lists the forces no answer may break (local-first, the written exceptions, measured
  memory and CPU); section 6 ranks the questions the design must answer.

It proposes no structure. The [architecture](./2026-12-01-atlas-core-architecture.md) answers it and
the [slice plan](./2026-12-01-atlas-core-slices.md) orders the work.

Marks on every claim:

- **MEASURED**: counted by a command, given beside the number, on `main` at `9ea189662` plus the
  fourteen Workshop files of a parked redesign that is not for `main`. Each count is taken again on
  `main` by the first slice that lowers it. Commands that count signatures read whole signatures,
  not a window of lines.
- **VERIFIED**: read in the named file and line.
- **PRIOR**: measured by an experiment (E*n*) or by a reviewer's probe; taken as evidence, not
  re-run. The experiments and probes are kept outside the repository; their numbers are quoted here.
- **REPORTED**: written by users of comparable tools in their public issue trackers, read on
  2026-12-01 (issues ranked by reactions and comments). It says what people ask for, not what
  Atlas does. The study notes are kept outside the repository and no tool is named here.
- **ASSUMED**: not checked. Each is listed again in section 7.

Words. **Page**: the WebView and its TypeScript. **App process**: the Rust program that owns the
window. **Vault**: the person's Markdown folder. **Repository**: a Git checkout. **Hosted session**:
one agent program in a terminal Atlas started. **Turn**: one request to an agent and everything it
does until it stops. **Run**: one turn that Atlas started for a standing job. **Fact**: something a
screen shows that is true or false of the person's computer.

---

## 1. Who uses Atlas, and when

The owner judges every feature from two people at once. Neither is traded for the other.

**A. The developer who builds through agents.** One person, 20 to 40 agents and 20 to 30 worktrees
at once, no hand coding (VERIFIED `docs/specs/2026-11-21-work-status-destination.md:12, 84-95`, the
owner's words). Their moments:

| Moment | What they are asking |
|---|---|
| A1. Starting a piece of work | Where does it go (worktree, branch), which agent takes it, is it running? |
| A2. Several agents running | Which one needs me now, and for what? Which is stuck? Which is done? |
| A3. Answering | Take me to that agent, at the question, and let me answer there. |
| A4. Reviewing | What did it change, in files and in meaning (map, Changes, Git)? |
| A5. Finishing | Merge, clean the worktree, end what is left over. |
| A6. Coming back | After a quit, an update, a crash or a night: what is still running, what happened? |
| A7. Standing work | What runs for me without a press, what may it touch, what did it cost and produce? |

**B. The person who is not a developer and reads the map.** A planner, a lead, a new teammate. They
open the app to understand a product. Their moments:

| Moment | What they are asking |
|---|---|
| B1. First open | What is this product made of? Where do I start reading? |
| B2. Reading | What is this part, why does it exist, what depends on it? |
| B3. Something changed | What changed since I last looked, in words I can judge? |
| B4. Waiting for me | Is anything waiting for my yes or no? |
| B5. Delegating (later) | Can I give a helper a job in my own words, see what it may touch, and read its result before it counts? |

Person B must never need a terminal, a path or a process id to get an answer, and must never be
shown one unless they ask. Person A must be able to get under every summary to the exact tool, file
and log line. That pair of demands is the layering rule every screen has to meet.

Goal 1 serves person A. For person B its one demand is that a Workshop row's headline can be read
without a path, a process id or a protocol word. (It may say "look at its terminal": that is where
person A answers.) Goal 2 serves both. Goal 3 serves mostly the maintainer; its one person-facing
claim ("a fact shown in two tabs is the same fact") has one verified instance today, the two
repository keys of problem 3.9.

**The moment that hurts most today** (owner, in the task): going back and forth between an outside
terminal and Atlas. Atlas sees agents; the person acts on them somewhere else.

### What only Atlas does

A desktop tool that runs many agents in terminals across worktrees already exists and is widely
used, and so do self-hosted bot workspaces. What their users ask for most (REPORTED) is, in order:
seeing several agents at once; a "needs me" signal they can trust; never losing a session silently;
staying fast with many terminals; and input that behaves like a native terminal. Bot users ask for
narrow permissions, a draft before anything leaves, hard cost ceilings, and software that stays
local and open. A Workshop that only matches the first list gives person A no reason to switch.

Atlas is different in four ways, and each slice must carry at least one of them:

1. **Review in the product's own terms.** From a waiting or finished agent, one press reaches what it
   changed, in files and in the map's words: which concepts, decisions and wiki pages its change
   touches. Reviewing is the most frequent act after answering (problem 1.12), and Atlas already owns
   Changes and the map; no terminal tool does.
2. **A status that can be trusted.** A row says why an agent waits, from a closed list of reasons,
   says so when Atlas cannot tell, and never claims "needs you" without evidence (goal 1, criteria 3
   and 4). Users of other tools turn their notices off because they are noisy (REPORTED).
3. **Bots with limits that hold.** A bot's permissions are refused in Rust, its results are drafts,
   and its ceilings refuse instead of shortening (goal 2).
4. **Local, with no account, for good.** Data stays ordinary Markdown in the person's folder; nothing
   needs a sign-in or a licence server (`.claude/rules/local-first.md`). Bot users' loudest complaint
   is a project that closed its source or added a sign-in after they adopted it (REPORTED).

*Fails if* a slice's acceptance is met equally by a tool the person already has and the slice adds
none of the four; such a slice is cut or reshaped before it is built.

---

## 2. Goal 1: work with agents inside Workshop

### The job

Keep many agents moving without leaving Atlas: start one in a worktree, see at a glance which one
needs an answer and why, open its terminal, answer there, and get from its row to what it changed.

### What goes wrong today

| # | Problem | Evidence |
|---|---|---|
| 1.1 | Workshop shows sessions and cannot act on them. Starting an agent, creating a worktree, typing to an agent and answering it are written non-goals. | VERIFIED `docs/specs/2026-11-21-work-status-destination.md:912-918` |
| 1.2 | Session state is read by running the person's Claude Code under a sandbox on a timer, so a waiting agent shows up to 10 s late, and only for Claude Code. | VERIFIED `.claude/rules/surface-exceptions.md`, the fifth exception ("once in 10 s") |
| 1.3 | Workshop asks for state on five page timers: 102 calls a minute when nothing happens. The calls cost about 14 ms a minute; what hurts is the lateness, and that every timer has its own cadence and safety rule (19 page timers in the app). | VERIFIED `src/views/work-status/model/use-work-status.ts:5-7`; PRIOR a reviewer's count |
| 1.4 | Nothing Atlas starts survives the app. The agent processes it does start (map conversations) are ended at shutdown. | VERIFIED `src-tauri/src/acp/session.rs:15` |
| 1.5 | A process that holds a terminal takes its program with it when it dies; the app restarts on every update, crash and development rebuild. | PRIOR E3 `survival.sh` |
| 1.6 | The person's agent tools are not on the path of a program started from Finder, so a naive start does not find `claude`. | PRIOR E11 (login-only shell: not found; login and interactive: found) |
| 1.7 | One agent can be told, by text planted in what it reads, to act on another. Any channel Atlas adds between sessions is a new way to do that. | PRIOR a reviewer's probe: a peer check by executable was passed 10 of 10 |
| 1.8 | A person's "no" to an approval produces no event from the agent tool, so a state light can stick. | PRIOR E15 |
| 1.9 | Typing Korean in a web terminal is a known source of defects. | REPORTED: a tool built on the same web terminal library keeps receiving Korean input bugs (a syllable appears only after Space; text doubled, then gone; characters dropped). ASSUMED for Atlas's own WebView until the typing probe |
| 1.10 | "Needs you" has many causes: a tool approval, a question, a plan to approve, a sandboxed command asking for network access, a tool server asking for input, the folder-trust dialog, a finished reply, a turn that failed, a usage limit that ended while the Mac slept, sign-in. With subagents, events arrive from several agents at once, and an approval carries no id that a later "tool finished" could be matched to. | PRIOR two reviews (the tool's hooks reference, read); PRIOR E15 (no tool id on the approval event); MEASURED E18: the main agent's reply finished while a helper still ran with an approval open inside it, a helper's result came back as a turn beginning that nobody typed, and the question tool arrived as an approval request |
| 1.11 | In a folder the person has not trusted, the agent tool's trust dialog comes before every hook, with "No, exit" preselected. A session in a new worktree is silent from its first moment, and a stray Enter ends it. | PRIOR E2; MEASURED E17 (zero hook events, the tool exited 0.8 s after Enter) |
| 1.12 | From a session there is no path to what it changed (moment A4) or to finishing the work (A5). Reviewing is the second most frequent act after answering. | By construction: Workshop rows link to no change list today (VERIFIED the non-goals above) |
| 1.13 | Starting work at scale: forty agents are forty presses and forty typed prompts; the owner's usual way is a lead agent that starts workers. | PRIOR a review |
| 1.14 | Seeing several agents at once is the largest request users make of a multi-agent terminal tool: several worktrees' terminals side by side, or one project per window. The first version shows one terminal at a time. | REPORTED (the two most-voted feature requests) |
| 1.15 | With twenty agents, the person works through a queue of waiting ones. There is no way to go to the next agent that needs them; they scan the list each time. | REPORTED (a request for a key to the next waiting agent) |
| 1.16 | Notices fail in both directions. A notice for every finished turn or helper teaches people to turn notices off; an auto-approved prompt that still raises "attention" does the same; and a missed real wait is the opposite failure. Atlas has no rule for when it raises a system notification. | REPORTED (several reports, both directions) |
| 1.17 | Losing agents is the loss people feel most. In reports, a restart dropped nearly every session while an orchestrating agent believed they were still running. The first version ends every agent on quit, update and development rebuild: loudly, but every time. | REPORTED; the first version's trade, 7.1 of the architecture |
| 1.18 | A holder that outlives updates can leave older copies running: hidden agent processes and large amounts of swap. On this Mac, three terminal holders of different builds of one such tool were alive at once on 2026-12-01, the oldest for 3 days 17 hours. | REPORTED; MEASURED `ps` on the owner's Mac |

### Solved means, first version (each can fail)

The owner decided on 2026-12-01 that the first version is light: terminals live inside the app,
agents end when Atlas quits (and Atlas's own Quit asks first), every start is the person's press and
typed prompt, and reviewing is one press away in Changes for that repository.

1. For a worktree, one press starts the person's agent tool in a real terminal in that worktree,
   with their shell's environment at login. (Not promised: variables a per-folder hook of their
   shell would add on entering the folder.) *Fails if* the tool is not found, or a variable planted
   in the app's environment reaches the agent.
2. One click on a row opens that session's terminal at its live screen; what the person types
   reaches the agent as it would in their own terminal, Korean, Shift+Enter and paste included.
   *Fails if* any line of the typing probe's checklist fails in the real WebView.
3. When an agent stops for the person, the row says so and says why, with no timer on the page and
   no clock advanced in the test. It never says "needs you" when that is false, with one case
   accepted and written down: a permission notice the tool sends after its dialog was already
   answered, which shows until the next finished reply. **That includes the first moment**: an agent
   that has just started and sits at its prompt has a row that says it is waiting for the first
   prompt, not that it is running. And an agent the person interrupted does not go on saying
   "working". *Fails if* a scripted stand-in agent that asks a question shows any other headline, a
   freshly started one says "Running", one interrupted with Escape still says "Working" with no word
   since, a question dismissed with Escape still says "Needs you", a question of two parts leaves
   "Needs you" after its first key with nothing else happening, or the trace of the real turn (E18),
   replayed as words, gives a headline other than the one written beside each step. The stand-in
   agent proves the engine; whether the table of an agent tool's words is right is proved by the
   real turn and by the walk on a beta, and the criterion says so.
4. When Atlas cannot tell, the row says what it does know ("a key was pressed in the terminal, no
   word since"), and that state is bounded: it never outlasts the next word. The stand-in agent's
   script knows what is truly open at every step. *Fails if* a row's headline differs from the
   script's truth anywhere except in the cases of one committed list, or the headline after two
   words that were sent milliseconds apart depends on which arrived first (every adjacent pair is
   swapped; the pairs allowed to differ are a short committed list, each with the reason it cannot
   happen milliseconds apart). The list of allowed differences has three entries, all accepted
   trades: with two approvals open at once, one key leaves Atlas unable to say which was answered; a
   dialog of several parts, half answered, leaves "Needs you" when a helper's word arrives
   meanwhile; and a helper whose finish word never came leaves "Working" after the next reply until
   the tool's idle notice.
5. It holds with 40 hosted sessions at once: each row's headline equals what its script expects at
   every step.
6. A session's row names its branch, and one press opens the Changes screen for that repository.
   *Fails if* Changes opens on another repository, or the row shows no branch. (Changes on that one
   worktree is a later step; today's Changes screen briefs a repository by period and has no view of
   a worktree.)
7. Ending a session ends every program Atlas can list under it, and the screen never claims nothing
   is left. *Fails if* a result value or a copy key means "none left".
8. The person is told before they lose work, and told afterwards when nobody could ask. Before: the
   start dialog says the agent ends when Atlas quits; Atlas's own Quit (the menu item and Cmd+Q)
   asks once, naming how many agents will end, and does not ask when none is alive; **closing the
   last window with an agent alive asks the same question**; an update offered while agents run
   names how many will end. Afterwards: when Atlas stopped without quitting (a crash, a forced quit,
   a development rebuild), each session that was alive has a row that says so. Ending waits a
   bounded time for the programs it signalled and then says how many still run. *Fails if* any of
   the five is missing with a live session, the question appears with none alive, a second Quit
   while the question is open does not quit, a closed window ends an agent without the question, or
   End has not answered two seconds of the test's clock after its signal.
9. Nothing Atlas hands a session lets it drive, read or approve another session. *Fails if* a wrong
   token moves any row, or a route, link or request alone starts, types into or ends a session.
10. Atlas keeps no conversation: terminal bytes are drawn and held in memory, never stored, logged,
    signalled or sent. *Fails if* a planted marker is found outside the terminal's own road.
11. A person who is not a developer can read every row: no path, process id or protocol word in a
    headline. *Fails if* a headline's message takes any parameter other than a count (a mechanical
    check over the message files; no hand-kept list of forbidden words).
12. With the feature switched off, Workshop and every existing spec behave exactly as today.

### Solved means, the next step (survival)

13. Quit Atlas, start it again: the session is listed, the agent is alive, the screen matches cell
    for cell. The same after an update and after the app is killed. *Fails if* any of the three
    loses the session, on two ordinary release-signed betas.
14. For a release-signed build, the promise of line 9 holds against a program that attacks the
    channel between the app and the terminal holder. *Fails if* the recorded attack is granted
    anything.

### Solved means, added from what users report (each can fail)

Each names the step it belongs to.

15. *First version.* One key, from anywhere in Workshop, goes to the next session that needs the
    person, the longest wait first, and opens its terminal. *Fails if* it lands on a session whose
    headline is not "Needs you", or skips one that is.
16. *Rows that say why (step 2).* A system notification is raised only when a session starts needing
    the person: once per wait, naming the reason. None is raised for a finished turn, a helper or a
    request the agent tool approved by itself, unless the person turns finished turns on. *Fails
    if*, on the stand-in agent's scripts, a word that leaves the headline outside "Needs you" raises
    a notice, or one wait raises two.
17. *Survival.* After an update exactly one terminal holder runs; the sessions of the older one are
    handed over, or ended and listed as ended. *Fails if* a program started by an older build is
    alive and on no row.
18. *Several at once (slice W4, right after the first screen; architecture section 14).* Two to four sessions are
    visible side by side, each typed into in place. *Fails if* the page's memory in the app's own
    WebView, with four panes shown over forty sessions in turn, passes the figure the typing probe
    sets for it.
19. *Review in the product's own terms (right after the beta; architecture section 14).* From a session's row,
    one press shows what its worktree changed against its base, with the concepts, decisions and
    wiki pages the changed files belong to. *Fails if* it opens on another worktree, or lists files
    with no map terms where the vault maps those files.

### Non-goals

- A code editor, a file tree that edits, or a debugger. "IDE" here means the place where agents
  work, not where a person types code. Reading code stays the read-only code reader.
- A plain shell terminal (owner decision of 2026-12-01).
- A diff pane inside Workshop in the first version; reviewing is one press away in Changes.
- Opening Changes on one worktree, and ids for repositories and worktrees, in the first version.
- Ending a program with `SIGKILL` in the first version.
- Starting many agents at once (problem 1.13). In the first version forty sessions are forty
  presses; the answer for scale is the later decision below.
- Merging and cleaning a worktree from Workshop in the first version.
- Survival across quit in the first version (it is the next step).
- Driving a session Atlas did not start.
- An agent starting, typing into or approving a session. "An agent may ask for a session, and the
  person approves it" is a later decision of its own.
- Windows and Linux terminals in the first rounds: one honest line there. Remote machines.
- Several accounts for one agent tool, and moving to another account at a usage limit. Users of
  other tools ask for it (REPORTED); the agent tool's own sign-in owns accounts.
- Creating a worktree for every task by default. Users of other tools ask to turn that off
  (REPORTED); a start in Atlas is always in a worktree that already exists.

---

## 3. Goal 2: person-made bots

### The job

Give a helper a standing job in plain words, know exactly what it may touch, let it run without me,
and read what it produced before it counts.

### What goes wrong today

| # | Problem | Evidence |
|---|---|---|
| 2.1 | Standing work exists only as two built-in kinds whose instructions Atlas composes. A person cannot write one. | VERIFIED `src/features/library-rounds/model/ontology-round-brief.ts`, `service-round-brief.ts` |
| 2.2 | The scheduler is a React hook of 842 lines in the Library screen's own folder, mounted app-wide from the shell, ticking on `setInterval` in the page. Standing work stops whenever the page reloads, and its rules can be tested only by rendering. | VERIFIED `src/views/library/lib/rounds/use-rounds-runner.ts:96, 665-666`; `src/app/providers/AppShell.tsx:55, 73`; MEASURED `wc -l` |
| 2.3 | The Automations screen's logic belongs to another screen. The app layer reaches into the Library view for it. | VERIFIED `src/app/automations-workspace/index.tsx:4` |
| 2.4 | The program that speaks the agent protocol is page code; Rust carries lines. A turn cannot run, be limited or be audited without a live page. | VERIFIED `src/features/acp-session/model/acp-client.ts:1-3` (368 lines), `use-acp-session.ts` (754 lines); `src-tauri/src/acp/session.rs:411`, `:531` |
| 2.5 | What a turn may do is decided in the page. Part of the judge already runs in Rust (`permission_verdict.rs`, 181 lines), but the page asks it and then decides; the standing scope, the tool classification and the page-write judge are TypeScript. Worse: the page composes any protocol line, and Rust then places connector secrets into it. | VERIFIED `src/features/library-rounds/model/round-scope.ts:93`; `src/features/acp-session/model/permissions/` (11 files); `src/features/library/lib/wiki/judge-page-write.ts:91`; `src-tauri/src/acp/session/permission_verdict.rs`; `src-tauri/src/acp/session.rs:531-539` (`resolve_secret_refs(&line)`) |
| 2.6 | For a protocol conversation the page composes how the tool server starts (which vault, whether it asks before writing). Rust already composes it for two other callers, in a cleared environment, with the read-only mode and a tool profile; no protocol conversation uses those. | VERIFIED `src/features/acp-session/model/runtime-wiring/vault-mcp-server.ts:88-94`; `src-tauri/src/vault_agent_tools.rs:189-192` (`OATLAS_TOOL_PROFILE`); `src-tauri/src/gray_area/rpc.rs:35` (`OATLAS_READ_ONLY`) |
| 2.7 | There is no per-job limit. A schedule accepts any whole number of minutes from 1 to 1440; one run is cut at 20 minutes for every schedule alike. | VERIFIED via `bot/concept-notes.md` §4.6 reading `round-record.ts`, `headless-turn.ts` |
| 2.8 | The record of what ran is in three files with three writers and no shared key: the pass ledger (page), the tool-write log (tool server), the model-call log (app process). None says which job or what started it. | VERIFIED `src/entities/library-round/model/round-ledger.ts`; `src-tauri/crates/mcp-server/src/audit/activity_log.rs`; `src-tauri/src/llm_audit.rs` |
| 2.9 | A bot file is an instruction that can arrive by `git pull`. | By construction; today's answer for schedules is an allowance per computer keyed by the whole definition (VERIFIED `src/shared/lib/connectors/machine-approvals.ts`) |
| 2.10 | Goal 1 and goal 2 meet. A hosted agent is an unsandboxed program of the person: it can write any file the person can, including a bot file in the vault and Atlas's own files under app data. Today's allowance is in the page's `localStorage`; a plain file would be no better. Text planted in what a hosted agent reads could write a bot and its allowance and gain an unattended run whose connector secrets Rust resolves from the keychain, which the terminal agent could not read itself. | VERIFIED `machine-approvals.ts:56, 105`; PRIOR a review; PRIOR E8 (a keychain item is readable without a prompt only by the program that created it) |
| 2.11 | An approval tied to the agent's exact wording pushes people to "always allow": the agent rewords its request on every retry, the card never matches, and the lasting allow is the only way out. Atlas's rule "a yes is for what was shown" (architecture 3.8) carries the same risk if a turn may retry around an open card. | REPORTED |
| 2.12 | Cost runs with nobody present. A bot that wakes on a timer can spend money while idle, even when its file says it is paused; people lose a week's quota in hours and ask which job spent it. Today's ceilings count runs and minutes, not tokens or money, and the ledger does not say what a run used. | REPORTED; VERIFIED the ceilings of 2.7 |
| 2.13 | Strictly one run at a time makes a short job wait behind a long one; with many bots the wait is minutes. Today's rule is one run at a time. | REPORTED; VERIFIED `src/views/library/lib/rounds/use-rounds-runner.ts:97` ("runs due rounds one at a time") |

### Solved means (each can fail)

1. One Markdown file in the vault is one bot: a name, a job in the person's words, what it may read,
   what it may write, when it starts, its ceilings. A file that breaks the format is named with its
   problem and never runs.
2. A bot that arrived by pull, or whose job, permissions, schedule or ceilings were edited, does
   nothing on this computer until the person allows it here. *Fails if* a changed definition runs.
3. During a run the agent is offered only what the bot's file allows; a request outside it is
   refused and recorded, and the refusal is made in Rust. *Fails if* the refusal test stops passing
   when every page-side check is deleted, or a refusal is missing from the record.
4. Ceilings refuse, they do not shorten or round: turns a day, minutes a run, bots on at once.
   Tested with a clock the test owns. *Fails if* deleting lines from the vault's ledger buys another
   run.
5. Every run leaves one record that says: which bot, what started it (a press, the clock, a
   catch-up), what it was offered, what it used, what was refused, how it ended. The first line is
   written before anything is sent.
6. A result is a draft page. It counts only after the person approves it; approving and rejecting
   are one act each, and rejecting leaves no trace in the ontology.
7. A missed start catches up once and never twice. *Fails if* two runs carry one due time.
8. No agent and no other program can make a bot run. *Fails if* a bot file and an allowance entry
   written by another program run anything (they must show as "new on this computer"), or an older
   allowance file put back in place allows a bot or buys a run.
9. Person B can read on one page what the bot does, when, what it may touch, what it did last and
   what waits for them; person A can open the exact tool list, the record and the file. *Fails if*,
   on a fixture bot, any of the five is missing from the page, or the page shows a path or a tool's
   name before the detail is opened.
10. A yes is for an act and its target, not for the agent's wording. While a card is open the turn
    waits and cannot retry around it, so what the person read is what runs. A lasting yes, when the
    person chooses one, names one act on one target (this tool on this folder, this address), never
    every act of a tool. *Fails if* a turn sends a second request while a card is open, a yes runs a
    different act or target, or a lasting yes covers a target it does not name.
11. Cost has ceilings that refuse. Each bot states a ceiling of tokens a run and a day (and money,
    where the runner can count it); a run that reaches one ends as "cut off" and says which. Every
    run's record says what it used. A bot with no run due makes no model call. *Fails if*, with the
    test's clock, an idle bot calls a model, a run passes its ceiling, or a run's record has no
    usage line.
12. How many runs may be alive at once is a stated number with its reason, and a run that waits for
    another says so on the bot's page. *Fails if* a waiting run shows as "running", or more runs are
    alive than the number allows.

### Non-goals

- Runs while the app is closed (deferred on purpose, VERIFIED decision `0e82da66`).
- Bots that hand work to bots; a bot that remembers by itself; learning without a yes.
- Ontology writes with nobody present (VERIFIED decision `5e2f4838`).
- A scheduled start of a terminal session.
- A server, sign-in, a catalogue of bots, running third-party code.
- Stopping another program of the person from editing vault files. The vault is the person's; Git is
  the record of what changed.

---

## 4. Goal 3: one structure for every screen and domain

### The job

For the person: a fact shown in two tabs is the same fact, and acting in one tab shows in the others
at once. For the maintainer (one person plus agents): adding a screen, a domain or a reaction
between two of them touches a short, known list of places and breaks nothing else.

### What goes wrong today

| # | Problem | Evidence |
|---|---|---|
| 3.1 | The page-to-Rust surface is 176 commands registered in one list, called from 185 places in 41 files, through 36 bridge files that declare 148 TypeScript types by hand to mirror Rust. | MEASURED `generate_handler!` in `src-tauri/src/lib.rs:286`; `grep -rE '\binvoke[<(]'`; `find -name 'tauri-*.ts'`; `grep -c '^export (interface\|type)'` |
| 3.2 | Only one family is typed end to end: the open folder (`open_vault`), with two request-and-reply commands, 12 generated types, a 73-line "newest request wins" record and a one-line staleness rule. Everything else can drift silently. | VERIFIED `src-tauri/src/open_vault/protocol.rs`, `requests.rs`, `bindings_tests.rs`; `src/shared/lib/open-vault/reply-is-current.ts`; MEASURED 12 `derive(TS)` |
| 3.3 | 147 of 176 commands declare their failure as `String` (28 cannot fail, 1 returns a JSON value). The string is not free text by intent: a convention, "`<code>` or `<code>: <detail>`", is written in one file, used at about 200 sites, parsed by one page module and localized by code. But no type checks it, each command's set of codes is written nowhere, and roughly 150 to 200 sites still pass raw operating-system text. | MEASURED a script that reads whole signatures; `grep -c 'coded('` = 206 lines; `map_err` with `to_string()` on one line = 206 non-test sites; VERIFIED `src-tauri/src/coded_error.rs:1-4`, `src/shared/lib/desktop-shell/native-error.ts`; PRIOR a reviewer's count (about 150 raw sites) |
| 3.4 | Three contract styles are in flight: untyped call-and-poll (most of the app); the open folder's typed commands, with a typed stream of changes specified but not yet merged; and the Workshop terminal design's signals and whole fact sheets. Nothing says which to use when, or that they share one notion of identity and revision. | VERIFIED `docs/specs/2026-11-29-app-logic-in-rust.md` "The boundary"; `grep open_vault_start\|open_vault_layout\|open_vault_document` in `src-tauri/src` and `src`: 0 hits (PRIOR a reviewer's count) |
| 3.5 | Change reaches the page by five event names and 8 listeners plus 19 `setInterval` sites. Three separate listeners each react to `vault-changed`. | MEASURED `grep -rE '\blisten[<(]'` = 8; `grep '\bsetInterval\('` = 19; `use-follow-vault-changes.ts:46`, `TauriVaultIndexBridge.tsx:47`, `TauriVaultWatchBridge.tsx:27` |
| 3.6 | Page state is hand-built in 71 files with `useSyncExternalStore`, 93 `localStorage` call sites in 40 files, 21 `sessionStorage` sites and 23 window-event sites. No shared rule says what a store is or when it is stale. | MEASURED `grep` counts as named |
| 3.7 | Screens talk through one-off mailboxes, at least six pairs: settings to the map's conversation, route focus, settings language focus, not-found to search, Library import, Planning. A request sent while its receiver is not mounted is dropped, so one door asks again every 200 ms for up to 15 s. One mailbox carries a first prompt that starts a turn. | VERIFIED `src/shared/lib/agent-chat/agent-chat-intent.ts:8-15`; `route-focus-manager.tsx:54`; `AppSettingsMenu.tsx:64`; `NotFoundScreen.tsx:57`; `src/shared/lib/library-import/destination.ts`; `src/shared/lib/planning/navigation.ts`; `src/features/work-run/ui/use-run-doors.ts:30-31, 47-49` |
| 3.8 | Cross-domain reactions are hand-wired adapters in the app layer: the shell imports four features, two widgets and a view to relay between them. The app layer imports a view's index 7 times; 5 are a workspace mounting its own page, and 2 are relays (`AppShell.tsx:55`, `automations-workspace/index.tsx:4`). | VERIFIED `src/app/providers/AppShell.tsx:21-55`, `MeaningRunSeat.tsx`; MEASURED `grep "from '@/views/" src/app/providers src/app/*-workspace` = 7 |
| 3.9 | Facts have more than one owner. Which repository a screen looks at: two keys (`work-status:repository`, `source-briefing:repository`). Workshop's four switches: `localStorage`, mirrored into Rust after the page loads. One working tree's status is read by `git status` from 4 Rust files (7 call sites), each with its own flags; the worktree list has its own reader inside Workshop's module. | VERIFIED `WorkStatusPage.tsx:51`, `ChangeBriefingPage.tsx:55`; `work-status-preferences.ts:10-18`; `work_status/activity.rs:247`, `project_source/continuity.rs:152, 249`, `git/changes.rs:57, 80`, `git/recheck.rs:365, 531`; `work_status/worktrees.rs:192` |
| 3.10 | The page names places by path. 112 of 176 commands take at least one root, folder or path as text from the page, 149 parameters in all; 89 of them are the vault's own root (`root_path` 46, `vault_path` 43). Each handler must re-prove the path is granted. | MEASURED a script that reads whole signatures |
| 3.11 | Domain logic sits in the one crate that owns the window: 86,462 lines (`llm` 14,841, of which the embedding index is 10,443; `git` 14,732; `vault` 11,978; `acp` 8,340; `work_status` 7,538). It cannot be driven without Tauri, and the tool server cannot link it. The 24 workspace crates beside it are clean: none depends on `tauri`. | MEASURED `find … \| xargs cat \| wc -l`; `grep -l '^tauri' crates/*/Cargo.toml` = 0 |
| 3.12 | Rules exist twice, in TypeScript for screens and in Rust for agents, and already disagree: 49 modules, 11,480 lines of twins. | VERIFIED `docs/specs/2026-11-29-app-logic-in-rust.md` "Inventory and slices" |
| 3.13 | The same word names different things: "session" is a protocol conversation, a Claude Code session Atlas lists, a vault open (`vault-session`) and, soon, a hosted terminal. "Run", "round", "pass", "turn" overlap. | VERIFIED folder names `src/features/acp-session`, `src/entities/vault-session`, `src/features/work-run`, `src/entities/library-round` |
| 3.14 | The tests are a third hand-kept copy of the contract. Browser specs and unit tests name commands as quoted strings, most of them to fake a reply. A typed contract that leaves the fakes untyped moves the drift; it does not remove it. | PRIOR a reviewer's count: 75 files under `tests/e2e` and 34 unit tests name one of the 176 commands; MEASURED by a narrower pattern (six family prefixes): 28 and 18 |
| 3.15 | Nothing says what an id is. The address is restored after a quit, so an id in it must still mean something; the open folder's `open_id` is a counter that restarts at 1. | VERIFIED `src-tauri/src/open_vault/mod.rs:84-90` |

What is already right and must be kept: the six-layer import rule with a ratchet on same-layer edges
(VERIFIED `.claude/rules/architecture.md`; MEASURED 0 imports from one view to another); four crates
as the only ones that may open a file or run a program themselves (`confined-files`, `hardened-git`,
`vault-index`, `agent-undo`), and a lint family that keeps the other 20 from naming the standard
library's file and process entry points (VERIFIED `src-tauri/crates/*/clippy.toml`,
`confined-files/tests/family_boundary.rs`); coded errors and generated bindings; one compiled tool
server for every channel; decisions as immutable records; gates by count, never by milliseconds.

### Solved means (each can fail)

1. Every question, request and change notice between page and Rust is a Rust type with generated
   TypeScript, and CI fails when they differ. The number of hand-declared bridge types and of
   commands with no entry in the table of names only falls.
2. Every fact has one owner. *Fails if* the count of files that read a listed fact from its source
   outside its owner rises (for a working tree: files that run `git status` or `git worktree list`;
   4 and 1 today).
3. A screen learns of a change by a push, with no import between screens. The count of page timers
   that ask for facts only falls. *Fails if* a screen imports another screen's folder.
4. A request from one screen to another survives the receiver not being mounted, with one mechanism
   for all pairs. The count of one-off mailboxes only falls.
5. A domain's rules run and are tested with no window. *Fails if* a domain crate has `tauri` in its
   dependency closure, or a rule that guards the person's files lives only in `src/`.
6. Who may ask for what is written once and enforced where the request enters; every way in is in
   one table with its test. *Fails if* a caller reaches something outside its way in, or the number
   of ways in that have no test of their own (3 today: a second launch, a dropped file, the updater)
   rises instead of falling.
7. The page names things by ids the core handed out, not by paths; the architecture says which ids
   survive a restart and who makes them. The count of path parameters only falls from 149.
8. Adding a domain, a screen, an agent tool or a kind of standing job touches a written, closed list
   of places. Hosted sessions are the first domain added, and the list for a domain was written from
   what that addition touches. *Fails if* the next addition of a kind touches a place its list does
   not name.
9. A fake that answers a command with the wrong shape fails `tsc`. The count of test files that name
   a command outside the typed fake helper only falls.

### Non-goals

- Rewriting the 176 commands at once, or freezing features while the structure changes.
- A plugin system that loads code (VERIFIED `forbidden.md`).
- A second canonical store. The vault's files stay the answer.
- Building for several windows, a sync service or a remote now. The structure must not block them;
  it must not pre-build them either (VERIFIED `local-first.md`).

---

## 5. Forces every answer must respect

**Local-first promises** (VERIFIED `.claude/rules/local-first.md`, `forbidden.md`).

- The answer lives in the person's files. Beside them Atlas keeps only what it can rebuild or ask
  for again, plus the agent undo store.
- Nothing leaves silently. A model call Atlas makes is logged before it is sent. An agent's own
  provider traffic is the agent's boundary and Atlas must never claim to log it.
- No login, no server, no listening port, no third-party code. Layer 2 may come only inside the six
  trust promises.
- Reads outside the vault are written exceptions with a gate and a record. Twelve are numbered
  today, in 11 sections of `surface-exceptions.md` (one section holds the seventh and eighth); five
  of them (the seventh to the eleventh) are specified and not built. The numbers exist only as words
  inside sentences.

**Security and privacy.**

- Text in a file, a tool reply or a terminal is data, never an instruction or an approval.
- The page is the least trusted part that still holds the person's intent: it can be reloaded, hung,
  or carry a rendering bug. A rule that protects files must hold with the page absent.
- **Any program running as the person, a hosted agent included, can read and write every file the
  person can**: the vault, and Atlas's own files under app data. It can read other processes'
  arguments and environment and signal them. It cannot read a keychain item another signed app
  created without a prompt the person sees (PRIOR E8, E14).
- An agent Atlas starts is not sandboxed and must gain nothing from Atlas that the person's own
  terminal would not give it.
- Secrets live in the OS keychain and never cross into the page.

**One maintainer, many agents.**

- Structure must be enforced by CI, not by memory: the people writing most of the code are agents
  working from a brief.
- A slice owns disjoint files; slices merge through one integration branch; the owner's attention
  carries one track at a time (owner, 2026-12-01).
- The owner steers by rendered screens: the first thing built should be something he can see and
  use, and a new screen is shown to him as rendered pictures, in every state, before it is built.
- Memory, CPU and energy are requirements, decided by measurement and kept by count checks (owner,
  2026-12-01). **Memory has a hard ceiling, not a typical figure**: what Atlas keeps for one hosted
  session is bounded in bytes whatever the session prints, and so is the total for forty (decided by
  the lead on the owner's word). So are the other qualities of a product one person maintains:
  recovery, start-up, size, accessibility, localization, upkeep.
- Releases are frequent; anything large needs an off switch and a way back.
- Every part is built by its first user. A boundary with no caller is cost with no proof.

**Performance budgets** (PRIOR unless marked).

| Fact | Number |
|---|---|
| One page-to-Rust call | 0.135 ms (E6) |
| A 6 KiB reply, a 273 KiB reply, with parse | 0.20 ms, 0.95 ms (E6) |
| One `git` process; `git status` here | at least 8 ms; 50 ms (E1) |
| A terminal model, per MB of output | 5.6 ms CPU; 9.0 MB held with 2,000 lines (E3) |
| A board of 50 worktrees and 30 sessions | 26 KiB structure; 4.7 KiB activity as counters (E13) |
| Forty screen models with 1,000 lines of history, no ceiling | at 120 columns 200 MiB by a counting allocator (140 MB resident); at 300 columns 378 MiB; every cell with a combining mark 543 MiB; at 2,000 lines 266 MB resident (MEASURED E20; PRIOR a reviewer's probe) |
| The same under a ceiling of 10 MiB a session (a size limit, a meter, a guard) | highest steady figure on 22 fixtures 9.64 MiB; ordinary output 5.0 MiB; 4.3 ms of CPU per MiB against 3.0 without (MEASURED E24) |
| Forty idle terminals held by one process | no measurable CPU; 0.3 MB each (MEASURED E23) |
| Folding one hook word; one signal; the session list at 40 rows | 16 ns; 66 B; 13.3 KiB (MEASURED E21) |
| A web terminal in the page (headless browsers, not the app's WebView) | 2 to 3 MB of heap at 1,000 lines; the first one adds 45 MB to the page's process. Forty sessions shown in turn in a WebKit build: 406 MB when the terminal is disposed and recreated, 245 MB when one is kept and reused (MEASURED E22; PRIOR a reviewer's probe) |
| Bytes into the page | 56 ms of CPU per MiB at 1 KiB frames, 4 ms at 16 KiB (PRIOR E6); the web terminal itself 6 to 22 ms per MiB (PRIOR a reviewer's probe) |
| One agent tool process on this Mac; one capture of the shell's environment | 922 MB resident; 0.53 s (PRIOR a reviewer's probe) |
| The vault at 20,000 notes, computed in the page today | layout 5,981 ms of CPU; 396 to 471 MB of page memory (VERIFIED spec `2026-11-29`) |
| The map at 20,000 files today | settles after about 12 s; a Hangul keystroke up to 92 ms (VERIFIED spec `2026-11-29`) |
| A vault's ceiling | 100,000 files (VERIFIED same spec) |

The cost that matters is not the call but what a call triggers: a process listing, a `git` process,
a full redraw. Gates are counts, never milliseconds (VERIFIED `architecture.md`).

**Change over two to three years.**

| Likely change | What it must not require |
|---|---|
| A third and fourth agent tool; a tool changes its hooks | touching anything but that tool's adapter, its copy and its record |
| More panes in Workshop (a diff, a file reader, a second terminal) | content travelling on the road built for change notices |
| Two repositories; later two windows | a global "current repository" or "current screen" in Rust |
| Bots; later other standing work | a second scheduler, a second permission judge or a second record |
| Optional Layer 2 | any hook built now; any content in a place a listener could read |
| Windows and Linux terminals | a rewrite of the domain; only a new implementation behind it |
| App, terminal holder and hook helper built from different versions | a break in what a running session needs |

---

## 6. The questions the architecture must answer, ranked

1. **What are the domains, which facts does each one own, and who alone may change each fact?**
   Everything else depends on this map; it must place every crate and every route, including the
   part of the product that reads code. (3.9, 3.11, 3.13, 2.3, 2.8.)
2. **What must survive what?** Page reload, app quit, update, crash: which process holds which
   lifetime, what is lost at each, and what the first version gives up on purpose. (1.4, 1.5, 2.2,
   2.4.)
3. **Who may ask for what?** Every way in, in one table, enforced in Rust; and what a program of the
   person can do to Atlas's own files. (1.7, 2.5, 2.6, 2.10, 3.10.)
4. **How does one agent turn run**, whoever started it, so that limits, permissions and the record
   are one mechanism and hold with no page? (2.1 to 2.8.)
5. **How does a change reach every screen that shows it**, which road carries what, and who owns the
   number that says a fact changed? (3.4 to 3.8, 1.2, 1.3.)
6. **How do the types stay true** between Rust, the page, the tests and versions of each, and how is
   a command's name tied to its types? (3.1 to 3.3, 3.14.)
7. **What does a session tell the person**, when it has many reasons to stop and Atlas cannot always
   tell which? (1.8, 1.10, 1.11.)
8. **How is a screen built**, so both people of section 1 are served by the same facts at two
   depths? (Section 1; 3.6.)
9. **What keeps the structure true in CI** at the cost one maintainer can carry?
10. **How do we get there** from 176 commands and one 86,000-line crate without a freeze, one track
    at a time, with a usable screen first?
11. **What is deliberately not built**, and what would have to be true to build it?
12. **Should Atlas use RPC**, and where? (Owner, 2026-12-01. 3.1 to 3.4.)
13. **What does it cost in memory, CPU and energy**, measured, and which language should each piece
    be in? (Owner, 2026-12-01.)
14. **Was everything else considered**: recovery, integrity, start-up, size, load, accessibility,
    localization, testability, local diagnostics, upkeep, portability, upgrade? (Owner, 2026-12-01.)

---

## 7. Assumed, and what would settle each

| Assumed | Settles it |
|---|---|
| Part of the table from an agent's events to "needs you" reasons. The paid turn (E18, run once on 2026-12-01 in a folder already trusted) saw an approval inside a helper, the question tool, a finished reply and the permission notice. Still only read in the tool's reference: a plan to approve, a tool server's request, a failed reply, the idle and limit notices, a denial inside a helper | the walk on a beta, which looks for each; none needs another paid turn of its own |
| Korean input, Shift+Enter, wheel and selection work in a web terminal inside the real WebView | the typing probe, before any terminal code |
| The agent protocol client can run in Rust with the behaviour the page client has today | goldens captured from the page client before it is deleted |
| A schedule tick in Rust, while the app is open, behaves as the page tick does, including what happens with the window closed and the app alive | the existing schedule tests with a clock the test owns; one harness run with the window closed |
| The tool server's read-only mode and profiles are enough to express a bot's "reads" and "may write" words | read `mcp-server/src/runtime.rs` and `consent/` when the bot spec is written; one test per word |
| A terminal holder started by a signed app survives quit, crash and update and keeps its privacy access | the survival step's walk on two release-signed betas |
| Whether the agent tool asks to trust every new worktree folder or inherits trust from a parent | one manual start in a new worktree during the first screen's walk |
| The counts of section 4 hold on `main`, not only on the parked tree | re-run the listed commands before each count's first slice |
| Page memory in the real WebView is close to what headless browsers showed | one reading in the typing probe after forty show-and-leave cycles; count checks in the app |
| The agent tool applies its hook matchers as its reference says | the first minutes of the walk on a beta; a reserve word table if not |
| Two to four web terminals on screen at once fit the page's memory in the app's own WebView | the typing probe's memory reading, taken also with four panes |
| What users of comparable tools report is what Atlas's own users will meet | the walk on a beta counts how often agents were lost, how often a headline was wrong, and how often the person scanned the list instead of using the next-waiting key |

---

## 8. How this was checked

Six independent reviews read this document, the architecture and the slice plan against the
repository. Three of them counted every number here again; the last two found every number true. A
reviewer ran the measurements of section 5 again and got the same results. One paid probe turn with
a real agent tool (E18), after an earlier real turn (E15), supplied what rows 1.10 and 1.11 say
about hooks. The experiments, the probes and the review reports are kept outside the repository;
this document quotes their numbers.

On the same day, the public issue trackers of a widely used multi-agent terminal tool and of a
self-hosted bot workspace were read, ranked by reactions and comments, to check this problem against
what their users ask for. Rows marked REPORTED come from that reading; the notes and links are kept
outside the repository.

---

## Revisions

- 2026-12-01: first version, stating the problem as it stands after six independent reviews.
- 2026-12-01: added what users of comparable tools report (problems 1.14 to 1.18, 2.11 to 2.13,
  the REPORTED mark), "What only Atlas does", and criteria 15 to 19 of goal 1 and 10 to 12 of
  goal 2. Where they fall in the order is decided in the architecture, section 14.
- 2026-12-01: "the longest wait first" in criterion 15.
- 2026-12-22: the core architecture and slice plan this cites are superseded by `docs/architecture/README.md` and `docs/architecture/migration.md`.
