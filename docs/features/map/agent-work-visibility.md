---
title: Agent work visibility
doc_type: feature
status: current
area: map
routes: [/topology]
---

# Agent work visibility

#### Agent work visibility

- The status line in the map utility lane does not expose raw transport names directly.
  Audit `codex-mcp-client`/`codex-acp` are preserved in logs and displayed as `Codex` on screen,
  Claude/Cursor/others are shown by each product/agent name.
- **Only fresh valid heartbeats are live.** Live status shows planning/editing/verifying/blocked
  as Planning/Editing/Verifying/Awaiting Approval. Only successful write logs being recent
  means `Change Detected`, work closed means `Last Work`, so quiet logs are not guessed as current execution.
- Clicking the status line shows actor, phase, request summary, actual target, next step and last tool.
- **What agents changed is the toolbar's Agent changes chip (2026-12-30).** It took the bell's place, stands
  after what to review, and counts the turns the person has not marked seen; a folder no agent
  touched has no chip. A press puts the list in the concept list's seat, one panel at a time with
  the workarounds and the visits. A turn is one row: the concept it changed most and how many
  others, what it did in its two largest counts, its agents and when. **Relations and concepts are
  counted apart**, each once however often it was written (`turn-changes.ts`), so a turn that removed ten
  relations never reads as edited concepts. A pressed turn opens its exact changes by kind (relations removed, given
  a new reason, given a new target or type, added; concepts added, edited, renamed or merged,
  removed), three lines and then the rest; a line opens its concept and its hint holds the agent's
  reason. On the Flat map the turn's concepts stay lit, each with its number of changes, and the
  camera frames them all. Domains that came or went, a concept put between two
  others and a folder that got worse are told on the turn that caused them; the last leads to the
  list of what to tidy up. Only **Mark all seen** marks turns seen. A turn of this app's own
  conversation says how its writes were answered and leads there, where it can be undone; a write
  the person refused is a quiet row.
- **An agent that waits outside Atlas is told there first.** Needs you lists only the
  questions of conversations Atlas runs and Claude Code's own sessions, so a heartbeat that
  says an agent is blocked elsewhere puts a row at the top of the list, with its question and
  where to answer it, and a mark on the chip. A record that could not be read, or that a newer
  Atlas wrote, is said in one sentence above the turns.
- **The status stands at the end of the toolbar row (2026-09-24).** It no
  longer hangs under the row: the dot, the agent and step, and the elapsed time end the title bar. Where the lane is compact (a docked panel beside it, a focus)
  or narrower than `xl`, it folds to the dot and the elapsed time, and its accessible name
  keeps the whole sentence. While the conversation panel is open, an in-app turn's status
  leaves the toolbar, because the panel is already streaming it; another agent's heartbeat
  or a recent write still shows. The node it names moved into the status view it opens.
- **Toasts stand at the bottom of the free lane (2026-09-24).** The toaster is centred
  between the innermost walls a screen declares with `data-toast-wall` — the nav rail, the
  map's INDEX stack, the map's docked panel, and the concept panel, relation form or create
  card at its right — 16px above the floor (the bottom tab bar's top below `lg`, or the map's
  corner readout and legend when they stand), and each box hugs its sentence up to
  `--dialog-w-md`. **It never lies over a control that stays put** (2026-12-22,
  `toast-clearance.ts`): where a window leaves no lane, or a dialog's button is under the box,
  it moves aside, then up, to the nearest clear place. Words count as a control does
  (2027-01-01), so it leaves a heading, a key or a foot readable. Only what a scroll moves
  away may be under it, and only when no place near the floor is clear: words first, then
  rows and headings. One neutral box
  (`--color-elevated`, `--radius-card`, `--shadow-elevation-1`) serves four tones —
  neutral, success, warning, error — told apart by a small glyph in the tone's ink, never a
  coloured fill. The Library keeps its pane-corner claim. The work card
  and the update notice hold the bottom-right corner, stepping left of a panel and above
  the line of controls there (`use-corner-seat.ts`), so neither covers one. A pressed one
  stays where it is until the release, so the press reaches its button. An outcome the pressed control
  already shows is not repeated in a toast (2026-09-26): saving, replacing or removing a
  model key and choosing or dropping a local runner change their row in Agent setup › Models,
  and copying a project's file path changes its button; each is read out by a polite live region
  instead. On those tall pages the toast had stood over the page's own text.
- Target links visibly state `Current Target:`/`Last Change:`
  and directly update node selection for `HomePage` on the map already. Route remount
  does not temporarily switch current vault to sample graph; independent consumers only
  use `/topology?mode=focus&p=…` fallback. Heartbeat/tool input reveals current vault's
  actual slug only then drawing the existing amber agent-focus ring.
- Changed agent phase and target labels crossfade in place while their controls retain focus.
  Elapsed time updates separately without replaying the transition. The current-work body
  scrolls within its viewport cap. Map inspectors use the large-surface fade, keeping the
  reading surface stationary while the camera approaches the selected concept.
- App ontology write allow/deny and final state remain in the vault as limited work receipts in
  `.ontology-atlas/acp-work.jsonl`. Full conversation/thought/
  tool output are not saved. A path in the request, or in a name the agent gave (a concept, a
  relation's ends, a field, a project), keeps only the name it ends in, a home folder becomes `~`,
  and the open folder's own path stays in memory. Rows written by an earlier version still name that
  path until 200 newer rows push them out. The rule in `text-without-paths.ts` does not see every
  spelling. Examples of what it misses:
  a path inside an `http(s)` address; one under a top folder that is not a usual one of the system,
  such as `/data/client/shop`, unless it is the open folder; another account's `/home/<name>` right
  after a Latin word, a digit, `@`, `_` or `.`, which reads as `src/home/index.ts` does; any other
  absolute path right after a letter, a digit, `.`, `_`, `~` or `-`; another account's `/users/<name>` in
  small letters without a drive, which reads as a web route; a path encoded twice, or in small letters
  after encoding; an account name alone, or in the name of an external disk's folder
  (`/media/<name>`); an account name of several words without quotes when no slash follows it, or one
  with an apostrophe, a bracket or more than three words, of which the rest stays. It also takes some
  text for a path: a web route `/home/feed` shows as `~`, and one or two words between another
  account's home folder and the next slash or closing quote go with it. Without quotes, a folder whose
  own name has a space keeps all of that name. Only the first 4,000 characters of a request are read. Recent receipts can be viewed collapsed in the activity popover,
  allowing re-check of request/agent/tool/decision/result/typed change items. Lines a newer Atlas
  wrote there are kept past the 200-line cap, and the popover says how many there are. For a heartbeat
  (`.ontology-atlas/agent-activity.json`) a newer Atlas wrote it says that an agent at work may be missing.
- `created_by` is queryable provenance data but not review status. Thus
  there is no human authorship INDEX lens or red review ring. `vault-readme` is read as Docs reader guide
  but excluded from topology adapter, INDEX, canonical concept census, editor target.
