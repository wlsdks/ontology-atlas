---
title: Glossary
doc_type: authority
status: current
area: process
---

# Glossary

**This file is the single source of truth for the words this repository uses.**
English is canonical: comments, doc-blocks, and developer docs are written in
English so every contributor can read them.

Stable path: `docs/GLOSSARY.md`. Do not move it. Code comments and docs point
here by path, and `pnpm docs:links` plus `pnpm docs:comment-refs` verify those
pointers still resolve.

---

## 1. Why this file exists

One thing drifts into several names when each person picks a word, and code
vocabulary leaks onto screens meant for people who do not write code. One table
decides each word, so fixes follow the table instead of each other.

---

## 2. Two audiences, two registers

| Where | Register |
|---|---|
| **User-facing strings** (`messages/<locale>/*.json`) | Plain words a non-developer knows — §5 |
| **Code comments, doc-blocks, developer docs** | Precise technical English — §3–4. Do **not** simplify these. `gate` is exactly the right word; spelling it out every time only adds length |

A word can be correct in one register and wrong in the other. These are separate
problems and they get separate rules.

---

## 3. Domain vocabulary

What this product is made of. Most terms are already industry-standard; where we
chose among several possible words, the reason is given.

| Term | Meaning | Why this word |
|---|---|---|
| **vault** | The markdown folder the user picked. Its files *are* the graph | Obsidian established this word for "a local folder of markdown you own", and our users come from that world |
| **frontmatter** | The YAML block at the top of a markdown file | Standard across Jekyll, Hugo, Astro, Obsidian. Never transliterate it |
| **node** | One document in the vault, drawn as one mark on the map | Graph-theory standard |
| **edge** | A typed relation between two nodes | Graph-theory standard. On screen say **connection** |
| **kind** | A node's type: `project`, `domain`, `capability`, `element` or `document`, plus the reserved reader kind `vault-readme` that is never authored (`src-tauri/crates/vault-document/src/schema.rs`, `src-tauri/crates/vault-document/src/validation.rs`) | It is the literal frontmatter key. Never say "type" in prose — `type` belongs to TypeScript |
| **slug** | A node's readable, mutable address | Web standard |
| **uid** | A node's permanent UUIDv4 identity, minted once at creation | Survives rename; `slug` does not |
| **ego graph** | A node plus its direct neighbours | Standard in social-network analysis ("ego network") |
| **spine / circuit / element** | The map's three zoom tiers, outermost to innermost | Repo-specific. Defined in `docs/design/ontology-map.md` |
| **dome** | The map's 3D projection mode | Repo-specific |
| **ACP** | Agent Client Protocol. No chat uses it since 2026-12-27; the name stays in ids and files people already have (`claude-acp`, `acp-work.jsonl`) | Upstream protocol name |

---

## 4. Engineering vocabulary

These are the words that were drifting. The **Use** column is binding.

| Use | Do NOT use for this | Meaning | Why this word |
|---|---|---|---|
| **gate** | check, guard, checker, validator | An automated check that **fails the build** on a violation | "Quality gate" is established (SonarQube, GitLab). "Check" is too weak — a gate blocks |
| **guard clause** | gate | An early return in code (`if (!x) return`) | Standard refactoring vocabulary (Fowler). English already separates these two; keep it that way |
| **ramp** | scale, ladder, step list | A fixed list of allowed design values — type sizes, radii, elevations | "Color ramp" and "elevation ramp" are established usage, and GitLab's design system says "type ramp". ⚠️ **"type scale" is the more common industry term** (GOV.UK, NSW) — we deviate on purpose, because `camera.scale` already owns "scale" in this codebase and a comment near map code would read ambiguously |
| **zoom**, **zoom factor** | scale (in prose) | Camera magnification on the map | The identifier `camera.scale` cannot change, but prose must say "zoom" so it never reads as a value ramp |
| **ratchet** | — | A check that lets a count fall but never rise | Established term with exactly this meaning — a recorded baseline of violations that CI allows to shrink but never grow |
| **probe** | — | A defect inserted on purpose to prove a gate turns red | `.claude/skills/gate-probe/SKILL.md` |
| **inventory** | census | The full count of existing violations, taken **before** switching a rule on | "Census" reads as demography to English speakers; engineers say "inventory" |
| **doc-block** | — | The block comment above a file or export | Standard |
| **surface** | — | A delivery target: the website, or the installed app (macOS, and the Windows x64 beta) | `.claude/rules/surfaces.md`, "Surface contract — the app and the website" |
| **`Surface` primitive** | bare "surface" | The UI component in `src/shared/ui/surfaces/surface.tsx` | Same English word, two meanings. Always backtick the component so they never blur |
| **gateway** | landing page | The first-visit screen behind `/` and `/download` | It is not only marketing — installed-app users hit the same route, so "landing page" would misdescribe it |
| **facade** | gateway | A single entry point hiding several render paths | The map's canvas/DOM render paths were called "gateways", colliding with the product screen. English already has "facade" |
| **workbench** | — | The macOS app window where the work happens | VS Code and Eclipse both use "workbench" for exactly this |
| **decision ledger** | — | `docs/DECISIONS.md` — append-only decisions, each with the dissent that lost | — |
| **lens** | — | One question the independent `code-reviewer` applies, chosen by the route's change facts | — |
| **seat** | — | Retired 2026-09-27: one standing reviewer on the former PO or design council; kept so older records stay readable | Standard for panels and boards |

### Words that legitimately mean different things

Do **not** unify these. A sweep that collapses them destroys meaning. Measured
2026-08-22:

| Word | One sense | A different sense |
|---|---|---|
| `gate` in `ontology-map/*-gate.ts` | a **runtime conditional** — skip an idle frame, cluster past a density threshold | not a CI gate |
| `gate` in talk code | a **permission checkpoint** — the user approves a write | not a CI gate |
| `repository` | the **git repo** (~780 occurrences, every one legitimate) | never the vault |
| `ramp` as a verb | motion **ramping down** (deceleration) | not a value list |
| `ladder` | `Esc` dismissal order; `ConnectLadder`'s three steps | not a value ramp |

---

## 5. User-facing register

On screen, use the plain column.
`tests/contract/copy/ui-copy-glossary.contract.test.ts` enforces this against
the composed `messages/<locale>.json`.

| Internal | Plain concept | English screen |
|---|---|---|
| frontmatter | frontmatter, as developers write it | the frontmatter at the top of the file |
| node | concept | concept |
| edge | connection | connection |
| graph | map | map |
| render | draw on screen | draw · show |
| parse | read in | read |
| query | search text | search text |
| index (body) | search prep | search prep |
| metadata | basic info | basic info |
| handle (filesystem) | "folder opened by the app" | "the folder the app opened" |
| contract | how it runs · original info | where this reads from |
| schema | format | format |
| vault | ontology folder, then folder | ontology folder, then folder |
| ontology | ontology | ontology |

`ontology` keeps its name. `.claude/rules/design.md` already restricts it to
brand positions and to sentences that define the word.

### One word per thing

Each thing has one name on screen, and every locale keeps the one word its
message files already use for it (`settingsFolder.json` names the folder).

| Thing | English screen |
|---|---|
| Folder Atlas opens | ontology folder, then folder |
| The user's source code | code folder |
| Git repository | repository |
| AI coding tool | coding agent, then agent |
| Text copied for an agent | prompt · Copy prompt |
| Library input / output | source / wiki page (ko and ja: the everyday word for gathered material, see below) |
| Library actions | Write wiki page · Check wiki · Save to wiki |
| Named set of concepts | concept set |
| Scheduled job / one execution | scheduled check / run |
| Settings reference | Settings › Ontology folder |
| An agent's folder of settings (`~/.claude`, a `CLAUDE_CONFIG_DIR` folder, a terminal-profile home) | settings folder |
| A setting, or its built-in default, that lets a session act or take input with no prompt | setting that skips asking (Guardrails › Settings that skip asking); never "safe" or "risky" |

A Library source takes each locale's everyday word for gathered material: in
ko and ja it is the stem of the Library's own name, never a word for "original
text" and never the loanword developers read as source code. zh keeps its
word. A citation keeps the citation word, and wiki and wiki page stay in every
locale. The exact forms, and the keys where the old ko word keeps another
sense, are the `sourceWord` row of `scripts/lib/i18n/locale-vocabulary.mjs`.

A button names its action and a heading is a noun. Option labels describe what
the option looks like, not a design nickname. Placeholders use a role or a
product example, never a person's name. An empty state that names a button
uses that button's label.

### The parenthesis rule

Some technical words cannot simply be deleted — a user who hits an error needs
the searchable term.

- **Explaining** → plain words only: `the map is drawn from each file's links`
- **The user must find or search the word** (error text, examples) → plain words
  plus one parenthesis: `the search prep (index) could not be read`
- **The user types it verbatim** → leave it. `kind: project` is code

One parenthesis per screen; after that, plain words only.

### Terms developers say in English

Decided by the owner, 2026-10-02. A term Korean developers say in English
stays as written on both locales: `MCP`, `ACP`, `API key`, `CLI`, never an
invented Korean phrase with the term in parentheses. Only words with settled
Korean (settings, folder, search, map) are translated.

`frontmatter` joins them, bare in every locale, since 2026-12-20: the info
block Atlas coined for it was a second name developers did not use. In
Korean, commit, merge and a review of work take the loanwords Korean developers
say, and Git's commands Fetch, Pull, Push and Stash keep their own names, on
buttons and in sentences (decision `ffbb602d`). In Japanese and Chinese all of
them take the words of that language, on buttons too, and Latin stays inside
commands and code spans (`git push`). Agent prompts keep the model's own words.
The `developerWords` row
of `scripts/lib/i18n/locale-vocabulary.mjs` holds the bans.

The explanation moves into a `TermHint` (`src/shared/ui/hints/term-hint.tsx`): an
info icon whose tooltip shows the expansion, then one sentence in the current
locale. Its catalogue is `src/shared/config/term-glossary.ts` with
`messages/{en,ko}/termHints.json`. Put one at the first prominent occurrence
on a screen (a section heading or a settings row), not on every mention.
`tests/contract/copy/plain-language-catalog.contract.test.ts` requires every such
term in the catalogue to have a glossary entry and a drawn `TermHint`.

---

## 6. Comment policy

Approved by the owner, 2026-08-22.

> **The code says what. A comment says why.**

### Delete

- Anything restating the code — `// increment the counter`
- Work-order markers that meant something for one afternoon — `audit A2`, `iter 18`
- History that no longer constrains anything: a fact about a deleted file, the
  rationale for a rule that was since removed
- Multi-paragraph preambles above a five-line function

### Keep, and write in English

- **Dated measurements.** *Measured 2026-08-19: the gateway burned 55–68 ms/s
  after 40 s of no input.* No code can carry this
- **Owner decisions**, with the quote that settled them
- **Rejected alternatives** — why *not* the obvious approach
- **Constraints whose removal reintroduces a bug** — why a gate is shaped this
  way, why an order of operations matters
- **Anything that reads as wrong but is right**, with the evidence

### The test

> Delete the comment. If the next person could now repeat the mistake it
> prevented, keep it.

### How much to cut

A doc-block should not be longer than the code it documents — **unless it carries
measurements, an owner decision, or a rejected alternative.** Those earn any
length. Narrative does not.

Measured 2026-08-22, before this pass: 1,248 files carried 37,230 lines of Korean
comment out of 57,666 comment lines total. `src/shared/ui/control-class.ts` was
**55% comment**; `use-topology-loop.ts` carried 1,381 comment lines.

What to compress, in order:

1. **Section headings in short files.** Three `##` headings above a 40-line file
   is scaffolding for an essay nobody is reading. Fold them into one bold lead.
2. **Connective narrative** — "so … but … therefore" chains that walk the
   reader to a conclusion the next sentence states outright.
3. **Restatement.** The same point made once in the summary and again in the body.
4. **Dead history** — a rationale for a rule that no longer exists, a fact about a
   deleted file. Delete, do not translate.

What never shrinks: numbers, dates, owner quotes, "why not the obvious approach",
and the reason a gate is shaped the way it is.

### Long rationale moves into a document

When a doc-block outgrows the code it sits on, move the prose into a markdown
file and leave a one-line pointer:

```ts
// Why the camera fits the full node bbox and not the spine bbox:
// docs/design/ontology-map.md "Camera fit"
```

Two rules keep this safe:

1. **Point at a path plus a section heading — never a line number.** Line numbers
   are wrong by the next commit.
2. **The path must resolve.** `pnpm docs:comment-refs` scans code comments for
   repo-relative `.md` paths and fails when one is missing — the same guarantee
   `pnpm docs:links` already gives markdown-to-markdown links. Without it, one
   folder rename silently breaks every pointer at once.

### Refer to Korean evidence without Korean source comments

Source comments stay in English even when the evidence is Korean. Preserve the
pointer, not a second copy of the localized text:

1. **Owner decisions** — cite the dated decision record or discussion and state
   its operative meaning in English.
2. **Localized document sections** — cite the path and stable heading anchor; add
   an English description when the heading itself is not English.
3. **On-screen strings** — cite the message key, such as
   `ko.agentConnect.manualShapeOnlyNote`, and explain the behavior in English.
   The catalog remains the searchable source of the exact Korean copy.

This keeps comments accessible to international contributors without weakening
traceability to the original evidence.

```ts
// Owner decision, 2026-08-18 (docs/DECISIONS.md, "Map first-load framing"):
// The map should be exactly centered on first load.
```

---

## 7. What a test may pin

A test may assert on a **short label** — a button, a heading, a status word.
Those are the screen: change one and the screen changed, so a test that notices
is doing its job.

A test may **not** assert on a sentence or a paragraph. Those get reworded for
clarity without the behaviour moving an inch, and the pin turns red for nothing
while catching no real defect. Reach for the message key instead:
`ko.agentConnect.manualShapeOnlyNote` follows the copy; a retyped excerpt does
not.

Measured 2026-08-22 against `block/buzz`, which pins 1,449 strings in its e2e
suite:

| | Buzz | boundary |
|---|---|---|
| median pinned string | **9 characters** | labels |
| ≤ 20 characters | **83%** | labels |
| > 50 characters | **7 of 1,449 (0%)** | never paragraphs |

Every pin that broke here that day was a paragraph — the shape Buzz does not
pin either. The short labels were untouched and stay that way; this is a
boundary, not a ban.

## 8. Gates

| Gate | Scope |
|---|---|
| `tests/contract/copy/ui-copy-glossary.contract.test.ts` | §5 — user-facing strings |
| `pnpm docs:links` | Markdown-to-markdown links and cited repo paths |
| `pnpm docs:comment-refs` | `.md` paths cited from code comments resolve |
| `pnpm source:language` | Source, test, config, and prototype comments contain no Hangul, Han, or kana |

Code comments are **not** scanned for §4 vocabulary. There the technical words
are the correct ones.
