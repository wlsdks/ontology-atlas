# organization-documents

The rules of an organization folder (`docs/specs/2026-12-04-organization-folders.md`): what a
document under `organization/` must carry (`docs/specs/2026-12-04-organization-shape.md`), whether
each quote is in its source, what a script says about the folder (standing answers, accounts that
differ, paper out of date, secondhand stances, not known yet, past due), whether an agent's write
may land, what each line of a deliverable under `deliverables/` rests on
(`docs/specs/2026-12-04-organization-deliverables.md`), the jobs a person teaches the
AI (`docs/specs/2026-12-24-teach-the-ai-a-job.md`), and the writes a person makes, each
with its Undo. It reads files
through `confined-files` and writes none; the app's commands (`src-tauri/crates/vault-screens/src/organization/`) write
through the vault's own write path. The clock is never read here: `today` is passed in as a
`Day` (`src/shape.rs`), which only a calendar day written `YYYY-MM-DD` makes, so a day sent
unpadded or with a time never reaches a comparison or a file.

| File | Owns |
|---|---|
| `src/shape.rs` | The seven types and their folders, the three bases, the relation table, a goal's four measure words and the plain number |
| `src/organization_document.rs` | One file read: frontmatter as YAML, headings, open questions, the person's section, each claim's line |
| `src/source_text.rs` | A source's text for the quote check (NFC, whitespace squashed), each read once |
| `src/document_judgement.rs` | One document against the shape and its quotes; every problem code; a goal's measure claims kept apart from the claims every other answer reads |
| `src/folder_read.rs` | The folder read on the caller's pool and judged, with every deliverable's text |
| `src/order_judgement.rs` | The order rules that read more than one work document: a `part_of` ring and a `then` across two processes |
| `src/signals.rs` | Which claims stand, and the five lists |
| `src/overview.rs` | The Organization screen's one value |
| `src/work_bands.rs` | Which work each document belongs to, and the order of the works and of what belongs to none: the Organization list's order |
| `src/answer_certainty.rs` | How sure each standing answer is (`docs/specs/2026-12-05-organization-today.md`): its voices, own ground, freshness and step |
| `src/risks.rs` | What might break: the five kinds, their reasons with steps, and the seats to ask |
| `src/today.rs` | Today's one read: risks, promises, what arrived since the last look, questions to ask, drafts waiting, sources unread, the calm day |
| `src/measures.rs` | Each goal's measures (`docs/specs/2026-12-05-organization-measures.md`): readings, baseline, the standing target, the verdict and the cautions |
| `src/process_flow.rs` | Each process's flow (`docs/specs/2026-12-05-organization-flow.md`): its steps in order with their layer and doers, its rows, the arrows in the basis each rests on with their marks, the gates, and the commitments and goals that hang on it |
| `src/folder_reading.rs` | The standing claims, asks and open commitments the brief and the chart both read |
| `src/meeting_brief.rs` | Before a meeting: the seats, and for the seats in the room what to ask, what they could settle, their promises, what others said about them, their last word |
| `src/organization_chart.rs` | The org chart: rooms, seats, what each holds, the goals with tension and the tray of what no one holds |
| `src/organization_graph.rs` | The organization map's graph: a node per document with its home, its stubs and whether it is past due; a line per standing answer naming another document, with its bases and whether accounts differ |
| `src/organization_map.rs` | The organization map placed: the graph laid out by unit with the positions the screen holds kept, each unit's caption, the room a mark and a title take, and Find over the map's titles |
| `src/organization_report.rs` | The report for the customer: where paper and practice differ, more than one answer, what no one holds, goals that pull, not known yet, promises past due, and what it leaves out; no speaker and no spoken words |
| `src/deliverable_file.rs` | One deliverable read: frontmatter, sections by order, lines, citations, `## Mine`, its numbers |
| `src/deliverables.rs` | Each deliverable line's mark and flags against the folder, the list and the one document |
| `src/write_judgement.rs` | An agent's write: path, shape, rulings, the person's section, a deliverable's `## Mine`, and a measure claim's shape, which refuses it |
| `src/rules_file.rs` | `organization/rules/<job>.md`, a job a person taught the AI: read strictly, append one answer or correction and read it back, the entries that stand, which one is the job's sentence, and the standing entries as text to copy. A file with both sides of a merge is not read, a part that is not read still retires what it replaces, and a correction names its entry by number and words. No document of the folder's |
| `src/job_link.rs` | The one line of a job's head, `work:`, that ties it to a work document: written, taken away and read back, paths compared composed and names never, and the jobs each band of the overview is told of. A line whose document is not there counts as none |
| `src/masking.rs` | What is masked before a text is sent or kept: in a pasted case phone, identity, card and account numbers and e-mail addresses as Korea, Japan, China, the United States and Britain write them, in a person's own words only identity and card numbers, both without the characters nobody sees; and what a script cannot tell apart |
| `src/cases.rs` | A paste split into cases at its empty lines and masked |
| `src/job_request.rs` | What is sent to an agent program: a first request made of the job's sentence, or cases done under the job's file, each starting from the result it has, with what was asked before so that one thing keeps one name. Its wording was measured |
| `src/job_answer.rs` | The answer so far: each line kept or refused whole against its own request, one question for every case that waits for it, no blank of the earlier result gone unless a rule or a note settles it, a limit on a blank's name and question, and a made-up case without the marks around it |
| `src/ruling.rs` | Ruling claims out and restoring them, byte for byte |
| `src/frontmatter_lines.rs` | The frontmatter's lines and their byte places for a ruling and a hand-written claim, a line past them refused, and the read-back both make: only the claims changed |
| `src/read_log.rs` | `organization/_log.md`: append an entry, read back the sources it names and the day each was first read |

`tests/fixtures/folder` is an English folder that exercises every signal;
`tests/fixtures/reference-signals.json` is the reference model's answer on it with today
2026-11-25, and `tests/fixture_signals.rs` holds the crate to the same facts.
`tests/fixtures/meeting-brief-claims-lead-and-finance-lead.json` is the folder's brief before a
meeting of its claims team lead and finance lead on the same day (`tests/fixture_meeting_brief.rs`).
`tests/fixtures/organization-chart.json` is the folder's org chart on the same day
(`tests/fixture_organization_chart.rs`).
`tests/fixtures/organization-report.json` is the folder's report on the same day
(`tests/fixture_organization_report.rs`, which also holds that no quote of a spoken or seen claim,
nor a source only such claims cite, is in it).
`tests/fixtures/organization-map.json` is the folder's map graph on the same day, and
`tests/e2e/organization/fixture-map.json` at the checkout's root its placed map, the end-to-end
bridge stub's answer (`tests/fixture_organization_map.rs`).
`tests/fixtures/folder/deliverables/` holds a weekly and a scope that between them carry every mark
and both flags, a field note with too few sections, and furniture; `tests/fixtures/deliverables.json`
and `tests/fixtures/deliverable-*.json` are the list and each document on the same day
(`tests/fixture_deliverables.rs`).
`tests/fixtures/measures-folder` is an English folder whose goals between them give every
measure verdict and every caution; `tests/fixtures/organization-measures.json` is its answer with
today 2026-12-20 (`tests/fixture_measures.rs`). `tests/fixtures/today-folder` is an English folder whose answers sit each beside a neighbour
that is not one: every step, every kind of risk, promises past due, due tomorrow and in three
days, six open questions for two seats, a draft waiting and a source unread;
`tests/fixtures/organization-certainty.json` and `tests/fixtures/organization-today.json` are its
answers with today 2026-12-10, the person last looking on 2026-12-01 from the engineer's seat
(`tests/fixture_today.rs`). `tests/measures_leave_other_answers.rs` holds that
measure claims on a goal of `tests/fixtures/folder` change no other answer by a byte.
`tests/fixtures/flow-folder` is an English folder with a process whose manual gives five steps and
whose observed path gives three, a loop, a gate whose thresholds differ, a past-due commitment and
a goal with a measure, and a second process with one account; `tests/fixtures/organization-flow.json`
is its flow and `tests/fixtures/organization-flow-map.json` its map graph with today 2026-12-10
(`tests/fixture_organization_flow.rs`). A golden is regenerated by printing the answer's
`serde_json::to_string_pretty` and reading the difference before it is kept.
