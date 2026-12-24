---
title: Topology hub
doc_type: index
status: current
area: map
---

# Topology hub

### `/` (with a loaded vault) and `/topology` — canvas-2D topology hub

`/topology` renders `HomePage`; `/` renders it after a vault is loaded (`/` = home/back-link target, `/topology` = explicit deep-link namespace). Without a vault, `/` follows the gateway/desktop first-run branches above.

The Flat overview uses readable domain branches for small maps and a packed dial for dense maps: [`flat-dial.md`](flat-dial.md).
Relation light on focus and path: [`light.md`](light.md).
The concept documents and concept sets, opened from the toolbar's Documents chip:
[`documents-view.md`](documents-view.md).

### How much of the code is on the map, and since when

From `md` up, the map's top row carries one chip for a folder with a project,
or for a folder with no concept yet while an in-app agent turn runs in it:
the share of the code's abilities on the map, which analysis counted it and
how long ago ("62% on the map · Analysis 3 · 4 days ago"). The share is the
project note's `Not mapped yet` line, else the latest counted analysis; the analyses come from
`.ontology-atlas/map-analysis.jsonl`, which the MCP server appends after each
concept write (`mcp/README.md`, "The map analysis record"); the panel says how
many of its lines a newer Atlas wrote. Nothing else is
measured: there is no completeness score.

Pressing the chip opens a short panel under it and keeps the chip pressed; a
second press, Escape or a press outside closes it. The panel gives the share
in counts, what the number counts (commands, routes, background jobs, settings,
code a document heading names, and folders of similar functions; never tests
or build scripts), when it was counted, the five newest analyses with the share before
and after each, and the next step: **Map the rest of the code**, offered only from the note's line,
which that run reads. Without a record the chip says no
analysis was recorded and the panel says where the record comes from; a record
that cannot be read says so and keeps the note's share. A line under ten
minutes old, or a press that is mapping, reads as analyzing now, with the share
or, before one is counted, the analysis number. While a turn runs in a folder
with no concept or record yet (its heartbeat is fresh, `.ontology-atlas/agent-activity.json`),
the chip reads "Analyzing the code now" and its panel says the agent is reading
the code; it leaves when the turn ends. The app reads
the file's last 1 MiB, never writes it, and rereads it on the folder watch.

### Workarounds

Installed app, a folder in a Git repository with TypeScript or JavaScript. The
map counts, in the background, code that puts a problem off instead of fixing
its cause: a timer or frame callback that only focuses, sets state, waits for
layout or another store, or retries with a counter; an error swallowed into
`null` or an empty value; an empty `catch` with no comment; and a lint rule
turned off. One line counts once, test files never, and a file belongs to the
concept whose code shares its folder, else to its folder, off the map. The
count reads the checked-out files and Git history on this computer and sends
nothing. Spec: `docs/specs/2026-12-19-weeds-lens.md`.

The top row's chip gives the total and its change over eight weeks ("218
workarounds · +23 in 8 weeks"), or the week it is counting. The chip, `W` or
View › **Show workarounds** opens the lens (`?lens=workarounds`), switching Hex
or Neural to Flat, the only view that draws it; Escape or `W` closes it.
Concepts with none dim, counted ones show their count by their name, and the
five places with the most, mapped and off the map ranked together, carry 1-5 in
amber, listed at the left inset and fitted into view. A concept the map gives
no title for is listed by its own name in the folder (`capabilities/checkout`). A place (pressed, or `1`-`5`)
opens its inspector at the right inset: its count and the count eight weeks ago,
the most copied shapes with one real line and `file:line`, and its files. An
off-map row offers **Put this folder on the map**, a mapping request to the
folder's agent. The strip along the bottom holds the last 12 weeks (each week's
last commit, counted with today's concepts); **Replay** steps through them, any
press stops it, and with reduced motion the arrow keys step instead. With two
ranked places or fewer the strip is the lens's content.

**Have the root cause fixed** starts one fix for the place's most copied shape
with the ready coding agent. Atlas makes a worktree in its own data folder on a
new branch `atlas/fix-<shape>-<place>` from the checked-out commit, so the
checkout's status stays as it was, and opens the agent dock there with its
brief; what the agent may do there without a card is in
[the agent panel](agent-panel.md#fix-sessions-2026-12-20-desktop-app-only).
When the turn ends Atlas recounts the worktree, and a second, fresh
conversation runs the checks the fix added on the old code and on the new and
reports one result line. A fix counts only when its workarounds are gone, it
adds none, and an added check fails on the old code and passes on the new: the
result then shows the count before and after, strikes the removed lines and
waits for the merge, since the map counts the checkout. Otherwise it names why
(nothing removed, no check, a check that passes on the old code or fails on the
new, a new workaround) and offers **Send this back** to the same conversation.
Once the removed lines leave the checked-out files (merge, squash or rebase),
the counts step down once and **Remove the worktree** is offered. **Discard the
fix** deletes the worktree and branch after a confirmation. Results live only
while Atlas runs: after a restart a fix is found again from Git and reads "Not
counted yet" with **Check again**. A worktree moved or deleted by hand is
reported and nothing else is deleted. Where a fix lives:
[`ARCHITECTURE.md`](../../ARCHITECTURE.md#workarounds-lens-and-fix-worktrees-installed-app).

### Optional continued analysis

A selected concept's **More** menu and a routed concept set offer the code
check. Nothing is offered without a selection, so the map's corner carries no
standing analysis entry. Opening the map does not scan source or start a model
call.

In the installed app, open the inspector, confirm the bound code folder and
choose **Inspect**. Source-folder recovery grants local read access without
granting vault writes to that folder. Inspection shows up to three reasons to
investigate: static imports, source changes or authored uncertainty. Counts and
omissions describe this bounded inspection, not ontology completeness.

**Analyze next** sends one displayed question once to the chosen guarded ACP
runtime after a live evidence/session check. The evidence goes to that agent's
provider and may incur cost. The request asks for investigation without edits;
it is not an enforced read-only sandbox. Captured-packet limits do not cap later
agent reads or spending. Ordinary permission checkpoints and Stop remain.

Saved results belong to their exact project, selected UIDs, question, turn and
evidence basis. A previous date is historical until explicit inspection compares
current evidence. Other questions and records missing provenance get no matching
result credit. History lookup reads at most 30 recent records and exposes a
limited/unreadable-history notice. A saved answer or agent-reported completed
plan does not accept meaning or resolve a gap.

**Prepare improvement** opens a separate editable request without sending it.
It retains the inspected code folder and quotes the prior answer as untrusted
evidence. Sending, write permission and meaning review remain separate actions;
after a change, inspect again to discover what remains. There is no global
completion percentage, automatic paid analysis or automatic write approval.
Native local-model source
construction remains unavailable.
