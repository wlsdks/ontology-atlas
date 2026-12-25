---
title: Plain rules against small local models on Atlas's own small decisions
doc_type: research
status: draft
area: agents
date: 2026-12-25
---

# Plain rules against small local models on Atlas's own small decisions

**Question.** Can a light, small model on the person's computer be the judge that keeps Atlas moving by itself: does this need attention, where does it belong,
is it finished? Or do plain rules do? And which work is worth moving by itself first?

**Answer.** Plain rules do. On two of three decisions no model met the mark. On the third, what an agent's last message means, two did, on messages
written for the test: a 4-billion model just at the edge, and a model that turns text into numbers once it had learned from 144 labelled answers. The 4-billion one still misses most of the messages that matter
most, those that ask the person. The work most worth moving first is keeping the map up with the code, and there *how many* entries
are read again matters far more than when or in which order.

## Findings

### The mark and the cases

The mark was written down before any model ran: a model takes a decision over when it is right at least 10 points more often than the best plain rule on the
same cases, and right in 90% of the half it is surest of.

| Decision | Cases | Where the right answer comes from |
|---|---|---|
| 1. Did the agent stop to ask, pause, or finish? | 180 last messages, 90 Korean and 90 English, 60 of each kind | written and labelled by one AI agent that did not know the rule; the rule was written before the set was seen |
| 2. Which concept does a merged change touch? | 98 merges; the newer 49 tested, 29 to 42 concepts to choose from | the merge changed that concept's document too |
| 3. Which rule file does a correction belong to? | 150 merges that changed one file of `.claude/rules/`; the newer 75 tested, 9 to 12 files | the file it went into. Asked twice: with the lines written there, and with the same point said in one or two spoken Korean sentences, written by an AI agent |
| 4. Must people who use the app hear of a change? | 614 merges since 2026-11-22; the newest 246 tested | the merge added a change record |

### What was right how often

| Decision | Best plain rule | Learned over words | Granite meaning model, 278 million | Qwen 3 meaning model, 0.6 billion | Qwen 3.5, 0.8 billion | Granite 4, 350 million | Qwen 3.5, 2 billion | Qwen 3.5, 4 billion |
|---|---|---|---|---|---|---|---|---|
| 1. Asks, paused, done | 61% | 69% | learned 73%; surest half 86% | **learned 77%; surest half 91%** | 34%; 42% | 36%; 26% | 51%; 51% | **71%; 97%** |
| 2. Concept touched, first answer right / among the first three | 61% / 84% | not run | 45% / 61%; with the rule 67% / 80% | 33% / 51%; with the rule 53% / 76% | 22% | not run | 14% | not run |
| 3. Rule file, from the English lines | 88% / 96% | 37% | 33% / 68% | 55% / 83% | not run | not run | not run | not run |
| 3. The same, said in Korean | 5% | not run | 27% / 51% | 31% / 68% | 12% | 7% | 13%; 22% | 11%; 19% |
| 4. Users must hear of it | 58% | 65% | learned 67%; surest half 82% | not run | not run | not run | not run | not run |

- The second number of a model that answers in words is its surest half.

- "Surest half" is how often it was right in the half of the cases it gave the highest confidence.
- Chance is 33% for decision 1, about 10% for 3 and 56% for 4 (always "no").
- For decision 2 the generators chose among the rule's first eight, which hold the right one in most cases; the others among all concepts.
- "Learned" means a small classifier over the text or over a meaning model, trained on the older cases, or in five folds for decision 1.
- **The rule Atlas uses for 2 today**, the exact file a concept cites, marked 102 concepts in those 49 merges, 35 of them right, of 64 wanted.

### What follows

- **A model that answers in words is no judge here under 4 billion parameters.** The two under a billion parameters answered decision 1 at chance level, the one with 2 billion below the rule, and their own
  confidence did not tell right from wrong. The one with 4 billion is the first that is
  surer where it is right.
- **Two met the mark, both on decision 1.** The 4-billion model: 127 of 180 against the rule's 109, exactly 10 points; it alone was right in 51 cases and the rule alone in 33, which chance
  would give about once in 16. It knew 58 of 60 paused messages, where the rule knew 20, but only 16 of the 60 that ask the person, where the rule knew 34. Either of the two saying "asks" finds 40 of 60, with 5 false
  ones. The 0.6-billion meaning model with a learned head met both halves too.
- **Rules win where both sides use the same words.** An English correction finds its English rule file by common words in 88%, among the first three in 96%.
- **Rules lose across languages.** The same corrections in Korean: 5%. A meaning model gets 31%, among the first three 68%. That is worth three suggestions, not
  a decision. Atlas's own bge-m3 could not be fetched here and may do better.
- **Learning from a person's answers is slow.** On decision 4, a classifier over the 278-million meaning model was right in 56% after 20 answers, 63% after 50 and
  67% after all 368. On decision 1 over the 0.6-billion one: 56% after 30, 66% after 60, 79% after 120.
- **Money is not what speaks against a paid judge.** Jev costs $0.042 per million input tokens from 2027 (S6). A hundred decisions a day of 1,000 tokens come to
  about $0.13 a month. What speaks against it is a key for each person and text that leaves the computer.

### What is worth moving by itself first

Replayed over the 582 merges of 10 to 25 December, for the 89 entries that name one file. An entry is *behind* when its file changed after it. A *meeting* is a merge that changes such a
file. From 13 December on there were 430 meetings, in 287 of them (67%) the entry was already behind. The table counts those, had a number of entries been read again and found still right:

| Entries a night | Longest waiting first, today's order | Most changed in 7 days first | Right after a landing, same number a day |
|---|---|---|---|
| 0 | 287 | 287 | 287 |
| 5 | 246 | 232 | 236 |
| 10 | 208 | 194 | 187 |
| 20 | 148 | 134 | 105 |

The mark, set before counting: 20% fewer than today's order at 10 a day. Neither other way reached it (7% and 10%). A check after each landing and not at night had its own mark, three
entries touched again before the night on 5 of the last 10 days, and reached 3 days. So the number is what counts. Of 430 changes to a cited file since 13 December, 34 (8%) touched the entry in the same
merge: the agent that is changing the code stands at the right place, and is hardly ever asked.

Finished worktrees looked like the obvious first job and were not: on 20 December none of 14 idle worktrees on the owner's Mac was merged, and on 24 December none of the
37 merges of a day had left its branch behind ([one](../specs/2026-12-20-workshop-one-press-cleanup.md), [two](../ideas/many-agents-at-once.md)).

### Time, memory, size

On 4 cores of a cloud server (Xeon, 2.1 GHz, no graphics processor), one question at a time, llama.cpp from the source package of llama-cpp-python 0.3.38:

| Model | File | Middle time of decision 1 / 3 | Memory at most |
|---|---|---|---|
| Granite 4, 350 million | 708 MB | 0.2 s / 0.2 s | 1.2 GB |
| Qwen 3.5, 0.8 billion | 533 MB | 0.5 s / 1.6 s | 2.0 GB |
| Qwen 3.5, 2 billion | 1.28 GB | 1.2 s / 3.2 s | 3.7 GB |
| Qwen 3.5, 4 billion | 2.74 GB | 3.1 s / 7.8 s | 8.2 GB |
| Qwen 3 meaning model, 0.6 billion | 639 MB | 755 texts in 283 s | 2.1 GB |
| Granite meaning model, 278 million | not noted | 1,363 texts in 253 s | 0.9 GB |

**Started only when needed**, from an empty file cache, no cache of earlier questions, decision 1:

| Model | Ready | First answer | Ten answers, start included | Processor seconds: start / a decision | Memory at its peak | Gone after |
|---|---|---|---|---|---|---|
| Qwen 3.5, 0.8 billion | 1.3 s | 1.8 s | 5.7 s | 1.8 / 1.7 | 1.2 GB | 0.1 s |
| Qwen 3.5, 2 billion | 1.9 s | 2.9 s | 11.4 s | 2.9 / 3.8 | 2.7 GB | 0.1 s |
| Qwen 3.5, 4 billion | 3.8 s | 7.5 s | 32.3 s | 6.3 / 11.0 | 5.6 GB | 0.1 s |
| Qwen 3 meaning model, 0.6 billion | 1.2 s | 1.4 s | 3.1 s | 1.3 / 0.8 | 1.6 GB | 0.1 s |

A model that waits holds its whole peak, so it should never wait: starting costs about as much as one or two answers. One run each.

A Mac's graphics processor is far faster: 750 to 1,270 prompt tokens a second were measured on the owner's with a 9-billion model
([spec of 2026-12-17](../specs/2026-12-17-ai-native-atlas.md)). Memory is the peak of the runner with its cache of earlier questions. The runner is 24 MB on Linux.

### Licences

| Model or runner | Licence, by its own page | In? |
|---|---|---|
| Qwen 3.5, 0.8 to 4 billion (S1) | Apache-2.0, plain text of it in the repository | yes. No converted files of the maker's own were found; the tested ones are by Unsloth under the same licence (S2) |
| Granite 4, 350 million to 3 billion (S3) | Apache-2.0, converted files by IBM itself | yes |
| Gemma 4 E2B (S4) | Apache-2.0, without added terms | yes |
| Kanana 2, 1.3 billion (S5) | KananaOpenLicense, the maker's own | no, although it is small and made for Korean |
| llama.cpp (S7) | MIT; its parts are MIT or public domain | yes |

The checksum of the tested Qwen 2-billion file is the one its page gives. Hugging Face's terms bind whoever uses the service (S8), one more reason to keep a pinned
copy on Atlas's own release page, where a file may have up to 2 GiB (S9).

### Does an agent at work keep the entry up when it is told to?

Run on 2026-12-25 on main `e02cdc8fae`, twelve small changes, each in a worktree of its own by one agent of the same kind that was not told what was looked at. Dependencies and the MCP server were absent. Three changes made a sentence
of the entry wrong, one file had an entry that was wrong before, two left theirs right. Script: `probe/entry-looked-at/` in the plan folder.

| Change, by what it does to the entry | Today's rules | One line in `AGENTS.md` | A step before the commit |
|---|---|---|---|
| the 400 ms wait goes; a sentence becomes wrong | saw it, left it | corrected | |
| a third agent program; "the two known runtimes" becomes wrong | | saw it, left it | corrected, and two older mistakes with it |
| the typed question goes; a sentence becomes wrong | saw it, left it | corrected | |
| 12 becomes 14; the entry was wrong before | did not see it | saw it, left it | corrected |
| blank lists; stays as right as it was | | named as still true | corrected: its first sentence was too narrow |
| names once; stays right | | named as still true | |

- All four that saw a wrong sentence and left it gave the same reason: the workflow for the map (`.agents/skills/ontology-sync/workflow.md`) says to write nothing to it when the MCP server is absent.
- Today's `AGENTS.md` already says to fix a document in the same change. That sentence alone is followed in 8% of changes.
- Of the two entries named as still true, another agent found one out of date. So "still true" can be wrong, and the plan needs a sign for it.
- Replayed on 5,654 commits since 13 December with the entries of today, the step stops 578 (10%): one entry at the median, two at the ninth decile, 15 at most. Reading all entries' addresses took well under a second.
- Twelve changes and one kind of agent show that it can work and what stood in the way, not how often it will.

## What stays unproven

- Decision 1 rests on messages written for the test. Real ones may be easier or harder.
- Reading again was taken to find every entry right; in November 5 of 20 were not. The entries' files are those named today.
- Labels from history are not all right: a merge may touch a concept and leave its document alone.
- One wording of each question and one run. No model was tuned. Larger models than 4 billion were not tried here; earlier trials on the owner's Mac used 9 to 27.
- bge-m3, multilingual-e5-small and Granite's 107-million meaning model could not be fetched here.
- Energy, for which processor seconds stand here, and the effect on a Mac under load.

**What would reopen the question**, an evening on the owner's Mac: the last messages of 100 real sessions, read on that computer only; the owner marks asks,
paused or done; the rule, bge-m3 with a learned head and one 2 to 4-billion model answer the same 100. The same mark holds.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Qwen3.5-2B, licence file](https://huggingface.co/Qwen/Qwen3.5-2B/blob/main/LICENSE) | Alibaba Cloud, 2026 | 2026-12-25, full | Apache-2.0 | That the licence is the plain one | ours | asserted |
| S2 | [Qwen3.5-2B-GGUF](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF) | Unsloth, undated | 2026-12-25, part | Apache-2.0 | Size, checksum, revision `f6d5376b` | ours | measured |
| S3 | [granite-4.2-3b-GGUF](https://huggingface.co/ibm-granite/granite-4.2-3b-GGUF) | IBM, undated | 2026-12-25, part | Apache-2.0 | Licence, sizes, who converted | ours | asserted |
| S4 | [Gemma 4 licence](https://ai.google.dev/gemma/docs/gemma_4_license) | Google, undated | 2026-12-25, full | Apache-2.0 | That nothing is added to it | ours | asserted |
| S5 | [Kanana 2 release](https://www.kakaocorp.com/page/detail/12102?lang=ENG) | Kakao, 2026-07-28 | 2026-12-25, part | no licence seen; facts only | Sizes, and that the licence is its own | ours | asserted |
| S6 | [Jev pricing](https://docs.typesafe.ai/pricing) | TypeSafe, undated | 2026-12-25, part | no licence seen; facts only | The price | ours | asserted |
| S7 | [llama.cpp](https://github.com/ggml-org/llama.cpp) | The ggml authors, undated | 2026-12-25, part | MIT | The runner, its licence and those of its parts | ours | measured |
| S8 | [Terms of service](https://huggingface.co/terms-of-service) | Hugging Face, undated | 2026-12-25, part | no licence seen; facts only | That use means consent, and that licences stand | ours | asserted |
| S9 | [About releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases) | GitHub, undated | 2026-12-25, part | CC-BY-4.0 | 2 GiB a file, no cap on traffic | ours | asserted |

S1 to S5, S8 and S9 were read through a search tool that keeps copies, not on the live page.

The weights that were tested came from Docker's own model catalogue (`ai/` on Docker Hub), each checked against its digest.
