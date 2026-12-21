---
title: Memory for coding agents, what is measured and what to build
doc_type: research
status: current
area: process
date: 2026-12-21
---

# Memory for coding agents, what is measured and what to build

**Question.** Do memory systems make coding agents measurably more effective,
which designs work, and should Atlas manage agent memory?

**Answer.** On coding tasks the measured gain is small and depends on the memory
being right. Verified, relevant prior experience helps by a few points (S16,
S19). General-purpose memory engines, plugged into coding agents, mostly made
them worse (S17), and memory that the agent reuses without checking whether it
still applies causes new failures (S18). Atlas should not ship a vector or graph
memory engine. It should keep memory as reviewed Markdown with provenance,
check it against the code, and measure it by replaying the person's own tasks
with and without it. No controlled study supports a 10x claim (S1, S2, S3).

Many figures below come from the vendor of the system they praise; each is
marked. A benchmark of chat recall is not evidence about repository work.

## Ranked findings

1. **Memory systems built for chat did not help coding agents.** In one
   benchmark of 111 tasks from 90 real repositories, four systems (Mem0,
   SimpleMem, MemoryOS, A-MEM) built memory from the same past runs; 11 of 12
   solver and system pairs did not beat memory off, and most lost points (S16,
   S17). The authors trace this to the form of what is recalled: transcripts
   bring shell noise and stale instructions, extracted facts drop the step that
   fixed the bug (S17). Injecting verified past experience directly raised
   resolution by 1.1 to 4.5 points on four of five solvers and cut steps on all
   five (S16). Both are 2026 preprints, not yet peer reviewed.
2. **Wrongly applied memory breaks tasks the agent could already solve.** A
   second benchmark over 555 tasks and their repository history found that
   memory mostly helps locate and edit the right code, but causes failures when
   reused without asking whether it fits the task, and more so with unrelated
   history; raw past trajectories saved more steps than compressed memories
   (S18). Retrieved and correctly summarised experience helps most on harder
   tasks, while unfiltered context helps little or harms (S19). A system built
   from past commits and human-validated fixes reports a 9.4 % gain on
   SWE-bench Verified (S20), a result from its own authors.
3. **Instruction files: no gain in success, disputed effect on cost.** Across
   agents and models, repository context files did not generally raise task
   success and raised inference cost by more than 20 %; overviews of the
   repository did not help (S21). Another study of 124 pull requests found a
   lower median run time (28.64 %) and fewer output tokens (16.58 %) with
   comparable completion (S22). Both are independent academic work; they
   measure different things. About 23 % of 356 sampled repositories had
   context references to code that no longer exists (S23).
4. **Curated knowledge helps; knowledge an agent writes for itself before
   feedback does not.** Curated skills raised average pass rates from 33.9 % to
   50.5 % across 18 configurations, and small focused skills beat large bundles
   (S24). That self-written skills gave no average gain rests on a search result
   for an earlier version, so it is unconfirmed (S24). Self-curated playbooks
   lose detail when rewritten whole; small itemised updates learned from
   execution feedback avoid that, by the authors' own benchmarks (S25).
5. **Chat-memory benchmarks are vendor-run and contested.** Mem0's paper
   reports beating six baseline families on LoCoMo with large latency and token
   savings (S8); its authors include Mem0's co-founder (S10). Zep says Mem0
   misconfigured Zep and reports Zep 75.14 against Mem0 68.44, with plain full
   context at 72.90 beating Mem0 (S9). Mem0's co-founder said Zep's earlier
   84 % counted adversarial category-5 questions; Zep acknowledged an
   unspecified calculation error, reported 75.14 and kept its other
   criticism (S10). Mem0 now claims 92.5 on LoCoMo and 94.4 on LongMemEval
   without naming the model, from its hosted service (S15). Zep's own paper
   reports gains on LongMemEval over unnamed baselines (S11). LoCoMo dialogues
   average about 9,000 tokens, which fits in a context window today (S12).
   LongMemEval is independent and tests knowledge updates and abstaining (S13).
   Letta reports that an agent with only file tools scored 74 % on LoCoMo; that
   page refused us, so the figure is unconfirmed (S14).
6. **Memory is an attack surface.** Ordinary queries alone can plant records
   that later retrieval serves back (S26). Agents that write and retrieve memory
   more eagerly are easier to poison, and existing prompt-injection defences do
   not cover it (S27). The reference graph memory server for Graphiti has no
   authentication or injection protection (S34).
7. **Measured productivity is far below perceived.** In a randomised trial, 16
   experienced developers on 246 tasks in their own repositories took 19 %
   longer with AI allowed, while they had expected a 24 % speedup and afterwards
   believed in a 20 % one (S1). The follow-up from August 2025 (57 developers,
   800+ tasks) points to speedups of 18 % for returning and 4 % for new
   developers, both with intervals crossing zero; 30 to 50 % of developers
   withheld tasks they would not do without AI, so METR says the estimate is
   likely a lower bound (S2). A 2026 survey of 349 technical workers has median
   self-reported value gains of 1.4x to 2x and speed of 3x, and METR warns that
   surveys overstate (S3). Other trials found about 21 % faster on one task at
   Google (S4), 26 % more completed tasks across three firms (S5, unconfirmed:
   source refused), no maintainability difference (S6), and weaker learning of
   a new library with no significant speed gain (S7). None measures 10x.

## The systems

| System | Kind | Writes | Retrieves | Forgets | Licence | State, 2026-12 |
|---|---|---|---|---|---|---|
| Claude Code auto memory | Markdown index plus one file per memory, per repository | The agent, from corrections and preferences; skips what code, Git or instructions already say (S28) | Index lines at start (200 lines or 25 KB), files on demand (S28) | Told to merge or drop stale entries near the limit; a modified time is stamped (S28) | product docs | current |
| Codex memories | Files under a Git baseline | Background model pass over idle past threads, then one consolidating agent with no network (S29) | Injected into sessions; citations parsed (S29) | Skips memories unused past a set number of days (S29) | Apache-2.0 | active; docs page refused (S30) |
| Cursor memories | Product feature | Removed from 2.1 in favour of rules, per staff (S31, unconfirmed) | | | person-only | removed |
| Mem0 | Vector store with entity links | One LLM pass, add only since April 2026 (S15) | Semantic, keyword and entity, fused by time (S15) | None described (S15) | Apache-2.0 | active, hosted tier |
| Zep / Graphiti | Temporal knowledge graph | Episodes kept as provenance; facts with validity windows (S34) | Semantic, keyword, graph distance (S34) | Invalidates rather than deletes (S34) | Apache-2.0 | active, commercial Zep |
| Letta (MemGPT) | Memory tiers moved by the agent (S36); Letta Code tracks memory in Git (S35) | The agent edits its own blocks; reflection runs (S35) | In context plus search (S35) | Not described | Apache-2.0 | active, cloud default |
| cognee | Graph plus vectors, code as symbols (S38) | Ingest pipeline | Routed graph, vector, code search (S38) | Forget by item or dataset (S38) | Apache-2.0 | active |
| A-MEM | Linked notes, attributes evolve (S37) | Agent | Similarity links | Not described | MIT (S40) | paper code |
| basic-memory | Markdown with typed relations, SQLite index (S33) | Agent via MCP and people in an editor (S33) | Hybrid text and embedding (S33) | Delete tool | AGPL-3.0 | active, hosted tier |
| claude-mem | SQLite of compressed tool activity (S32) | Hooks feed an observer model (S32) | Short index, details on demand (S32) | None documented (S32) | Apache-2.0 | active; analytics on by default |
| MCP memory server | One JSON-lines graph file (S39) | Agent via tools | Search and open | Delete tools | see S39 | reference |

None of the open-source projects publishes a coding-task result for itself;
claude-mem says its token ratio is not a measured saving (S32).

## What this means for Atlas

Atlas already writes one note into Claude Code memory only after a person
presses Keep. The evidence argues for keeping that gate and growing around it,
not for a memory engine.

1. **Store what the code cannot show, with the way it was learned.** Keep
   preferences, decisions and the procedure that verified a fix (the commands,
   the failing then passing check), not summaries of architecture (S28, S18,
   S17). One fact per file and a short index, as both agents already do (S28,
   S29).
2. **Provenance on every memory.** The session or commit it came from, the
   commit it was last verified at, and the file lines it rests on. Atlas's
   concepts already carry line citations; a memory can use the same form.
3. **Check memory against the code.** Flag a memory whose cited lines or named
   symbols changed or vanished, the check that found context rot in 23 % of
   repositories (S23). When memory and the repository disagree, the files win,
   as Atlas's own rule says; show the conflict rather than resolve it silently.
4. **Expire by use and by age.** Codex drops memories unused past a window
   (S29); Claude Code stamps a modified time (S28). Show unused and unverified
   memories for removal instead of deleting them unasked.
5. **Scope.** Per repository by default, as both agents do (S28); personal
   preferences per person; a team only through a reviewed file in Git.
6. **Write only after review.** Eager automatic writes widen the poisoning
   surface (S27), and text from pages or tool output can become memory (S26).
7. **Measure, never ask.** Replay a sample of the person's merged tasks with
   memory on and off, several runs each, and compare verified success, steps,
   tokens, wall time and later reverts. Fixed tasks and paired runs avoid the
   task selection that biased METR's follow-up (S2); self-reports overstate
   (S1, S3).

Reading or writing Codex's memory folder would be a new read and write outside
the vault and needs its own section and record under Atlas's surface rules.

## What stays unproven

- Whether verified memory helps on this owner's repositories. Item 7 on 30 or
  more replayed tasks would settle it.
- Whether instruction files save or cost tokens: S21 and S22 disagree, and
  differ in tasks and measures.
- Self-written skills (S24) and Letta's file-tool score (S14) rest on search
  results.
- The per-system figures of S17 come from one reading of a summary; a second
  reading of the paper's table should confirm them.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Measuring the Impact of Early-2025 AI on Experienced Open-Source Developer Productivity](https://arxiv.org/abs/2507.09089) | Joel Becker, Nate Rush, Elizabeth Barnes, David Rein (METR), 2025-07-12 | 2026-12-21, part | CC BY 4.0 | 19 % slower measured against 24 % expected and 20 % believed | ours | measured |
| S2 | [Uplift update](https://metr.org/blog/2026-02-24-uplift-update/) | Joel Becker, Nate Rush, Tom Cunningham, David Rein, Khalid Mahamud (METR), 2026-02-24 | 2026-12-21, part | all rights reserved; ideas only | Follow-up estimates and why they are biased | ours | measured |
| S3 | [AI usage survey](https://metr.org/blog/2026-05-11-ai-usage-survey/) | Joel Becker (METR), 2026-05-11 | 2026-12-21, part | all rights reserved; ideas only | Self-reported 1.4x to 2x value, 3x speed; surveys overstate | ours | measured |
| S4 | [How much does AI impact development speed?](https://arxiv.org/abs/2410.12944) | Elise Paradis and others (Google), 2024-10-16 | 2026-12-21, part | CC BY 4.0 | About 21 % faster on one task, wide interval | ours | measured |
| S5 | [The Effects of Generative AI on High-Skilled Work](https://papers.ssrn.com/abstract=4945566) | Kevin Zheyuan Cui, Mert Demirer, Sonia Jaffe, Leon Musolff, Sida Peng, Tobias Salz, 2024 | 2026-12-21, refused | not seen | 26 % more completed tasks, from a search result | ours | measured |
| S6 | [Echoes of AI](https://arxiv.org/abs/2507.00788) | Markus Borg and others, 2025-07-01 | 2026-12-21, part | arXiv non-exclusive licence; ideas only | No maintainability difference in the randomised phase | ours | measured |
| S7 | [How AI Impacts Skill Formation](https://arxiv.org/abs/2601.20245) | Judy Hanwen Shen, Alex Tamkin, 2026-01-28 | 2026-12-21, part | CC BY-NC-ND 4.0; ideas only | Weaker learning, no significant speed gain | ours | measured |
| S8 | [Mem0: Building Production-Ready AI Agents with Scalable Long-Term Memory](https://arxiv.org/abs/2504.19413) | Prateek Chhikara, Dev Khant, Saket Aryan, Taranjeet Singh, Deshraj Yadav, 2025-04-28 | 2026-12-21, part | arXiv non-exclusive licence; ideas only | Vendor's LoCoMo claims | ours | measured |
| S9 | [Lies, Damn Lies, and Statistics: Is Mem0 Really SOTA in Agent Memory?](https://www.getzep.com/blog/lies-damn-lies-statistics-is-mem0-really-sota-in-agent-memory/) | Daniel Chalef, Preston Rasmussen (Zep), 2025-05-06 | 2026-12-21, part | no licence seen; ideas only | Zep's rerun and LoCoMo criticism | ours | measured |
| S10 | [Revisiting Zep's 84% LoCoMo claim](https://github.com/getzep/zep-papers/issues/5) | Deshraj Yadav (Mem0) and Daniel Chalef (Zep), 2025-05-08 | 2026-12-21, part, api | GitHub issue, no licence seen; ideas only | The scoring error and the correction to 75.14 | ours | measured |
| S11 | [Zep: A Temporal Knowledge Graph Architecture for Agent Memory](https://arxiv.org/abs/2501.13956) | Preston Rasmussen and others (Zep), 2025-01-20 | 2026-12-21, part | CC BY-NC-SA 4.0; ideas only | Vendor's LongMemEval gain over unnamed baselines | ours | measured |
| S12 | [Evaluating Very Long-Term Conversational Memory of LLM Agents](https://arxiv.org/abs/2402.17753) | Adyasha Maharana and others, 2024-02-27 | 2026-12-21, part | CC BY-NC-SA 4.0; ideas only | LoCoMo size and make-up | ours | measured |
| S13 | [LongMemEval](https://arxiv.org/abs/2410.10813) | Di Wu, Hongwei Wang, Wenhao Yu, Yuwei Zhang, Kai-Wei Chang, Dong Yu, 2024-10-14 | 2026-12-21, part | CC BY 4.0 | Five abilities incl. updates and abstaining | ours | measured |
| S14 | [Benchmarking AI Agent Memory: Is a Filesystem All You Need?](https://www.letta.com/blog/benchmarking-ai-agent-memory) | Letta, 2025-08-12 | 2026-12-21, refused | not seen | File-tool agent at 74 %, from a search result | ours | asserted |
| S15 | [mem0 README](https://github.com/mem0ai/mem0) | Mem0, undated | 2026-12-21, part | Apache-2.0 | Add-only writes, fused retrieval, 2026 claims without a named model | ours | asserted |
| S16 | [VibeMemBench](https://arxiv.org/abs/2609.23570) | Liyang Fan and others, 2026-09-20 | 2026-12-21, part | CC BY 4.0 | 11 of 12 pairs no better; direct injection +1.1 to 4.5 points | ours | measured |
| S17 | [VibeMemBench, full text](https://arxiv.org/html/2609.23570) | Liyang Fan and others, 2026-09-20 | 2026-12-21, part | CC BY 4.0 | Systems named, per-system losses, why the form of memory fails | ours | measured |
| S18 | [MemDev-Bench](https://arxiv.org/abs/2610.27524) | Guorui Chen and others, 2026-10-20 | 2026-12-21, part | arXiv non-exclusive licence; ideas only | Misapplied memory breaks solvable tasks; raw trajectories save steps | ours | measured |
| S19 | [SWE Context Bench](https://arxiv.org/abs/2602.08316) | Jiayuan Zhu and others, 2026-02-09 | 2026-12-21, part | CC BY 4.0 | Right experience helps on hard tasks; unfiltered does not | ours | measured |
| S20 | [Your Code Agent Can Grow Alongside You with Structured Memory](https://arxiv.org/abs/2603.13258) | Yi-Xuan Deng and others, 2026-02-25 | 2026-12-21, part | CC BY 4.0 | Memory from commits and validated fixes, 9.4 % gain | ours | measured |
| S21 | [Evaluating AGENTS.md](https://arxiv.org/abs/2602.11988) | Thibaud Gloaguen, Niels Mundler-Sasahara, Mark Niklas Muller, Veselin Raychev, Martin Vechev, 2026-02-12 | 2026-12-21, part | CC BY 4.0 | No success gain, over 20 % more cost | ours | measured |
| S22 | [On the Impact of AGENTS.md Files on the Efficiency of AI Coding Agents](https://arxiv.org/abs/2601.20404) | Jai Lal Lulla and others, 2026-01-28 | 2026-12-21, part | arXiv non-exclusive licence; ideas only | Shorter median run time, fewer output tokens | ours | measured |
| S23 | [Context Rot in AI-Assisted Software Development](https://arxiv.org/abs/2606.09090) | Christoph Treude, Sebastian Baltes, 2026-06-08 | 2026-12-21, part | CC BY 4.0 | 23 % of 356 repositories cite missing code | ours | measured |
| S24 | [SkillsBench](https://arxiv.org/abs/2602.12670) | Xiangyi Li and others, 2026-02-13 | 2026-12-21, part | CC BY 4.0 | Curated skills 33.9 to 50.5 %; focused beats large | ours | measured |
| S25 | [Agentic Context Engineering](https://arxiv.org/abs/2510.04618) | Qizheng Zhang and others, 2025-10-06 | 2026-12-21, part | CC BY 4.0 | Whole rewrites lose detail; small updates from feedback | ours | measured |
| S26 | [Memory Injection Attacks on LLM Agents via Query-Only Interaction](https://arxiv.org/abs/2503.03704) | Shen Dong and others, 2025-03-05 | 2026-12-21, part | CC BY 4.0 | Planting memory by queries alone | ours | measured |
| S27 | [From Untrusted Input to Trusted Memory](https://arxiv.org/abs/2606.04329) | Pritam Dash and others, 2026-06-03 | 2026-12-21, part | CC BY 4.0 | Eager memory is easier to poison; defences miss it | ours | measured |
| S28 | [How Claude remembers your project](https://code.claude.com/docs/en/memory) | Anthropic, undated | 2026-12-21, full | no licence seen; ideas only | Auto memory layout, limits, types, scope, timestamps | ours | rule |
| S29 | [Codex memories README](https://github.com/openai/codex/blob/main/codex-rs/memories/README.md) | OpenAI, undated | 2026-12-21, part | Apache-2.0 | Two-phase extraction and consolidation; unused memories skipped | ours | rule |
| S30 | [Codex memories documentation](https://developers.openai.com/codex/memories) | OpenAI, undated | 2026-12-21, refused | person-only in our list | Settings for memories, from a search result | ours | rule |
| S31 | [Are my memories gone?](https://forum.cursor.com/t/are-my-memories-gone/144057) | Cursor forum, 2025 | 2026-12-21, refused | person-only in our list | Memories removed from 2.1, from a search result | ours | asserted |
| S32 | [claude-mem](https://github.com/thedotmack/claude-mem) | thedotmack, undated | 2026-12-21, part | Apache-2.0 | Hook capture, observer compression, no measured effect | ours | asserted |
| S33 | [basic-memory](https://github.com/basicmachines-co/basic-memory) | Basic Machines, undated | 2026-12-21, part | AGPL-3.0; mechanism only | Markdown with typed relations and an index | ours | asserted |
| S34 | [Graphiti](https://github.com/getzep/graphiti) | Zep, undated | 2026-12-21, part | Apache-2.0 | Validity windows, invalidation, unprotected reference server | ours | rule |
| S35 | [Letta Code](https://github.com/letta-ai/letta-code) | Letta, undated | 2026-12-21, part | Apache-2.0 | Self-edited memory tracked in Git, reflection, cloud default | ours | rule |
| S36 | [MemGPT: Towards LLMs as Operating Systems](https://arxiv.org/abs/2310.08560) | Charles Packer and others, 2023-10-12 | 2026-12-21, part | CC BY 4.0 | Memory tiers the model moves itself | ours | measured |
| S37 | [A-MEM: Agentic Memory for LLM Agents](https://arxiv.org/abs/2502.12110) | Wujiang Xu and others, 2025-02-17 | 2026-12-21, part | arXiv non-exclusive licence; ideas only | Linked notes whose attributes evolve | ours | measured |
| S38 | [cognee](https://github.com/topoteretes/cognee) | topoteretes, undated | 2026-12-21, part | Apache-2.0 | Graph and vector memory with forget | ours | asserted |
| S39 | [Knowledge Graph Memory Server](https://github.com/modelcontextprotocol/servers/tree/main/src/memory) | Model Context Protocol, undated | 2026-12-21, part | directory LICENSE, moving from MIT to Apache-2.0; ideas only | One JSON-lines graph file and its tools | ours | rule |
| S40 | [A-mem repository](https://github.com/agiresearch/A-mem) | agiresearch, 2025-12 | 2026-12-21, part, api | MIT | Its licence and last push | ours | rule |
