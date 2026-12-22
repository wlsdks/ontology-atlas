---
id: 51798a50-bc06-4a3b-88ad-0e2199e1649a
date: 2026-12-23
---
## 2026-12-23 — Sonnet builds a small screen repair, and a review is due where Atlas acts on its own

**Why**: Every builder ran on Opus and builders were 58% of the subagent cost. In 64 builds of four real small repairs, Sonnet at `high` cost $0.98 a build and Opus at `medium` $1.84. Then we reviewed again ten changes that had let a serious defect reach `main`: 44 serious findings were true and 21 of them were still there. Eight ordinary changes drawn at random held six; the four still there are rare.
**Prior**: narrows the owner's rule of 2026-12-11 in `docs/engineering/agent-effort.md`, by which every agent that judges or builds runs on Opus; the owner asked on 2026-12-22 to use Sonnet where it fits. Keeps `docs/records/decisions/2026-12-22-brief-only-agents-and-measured-effort-7c40afd4-c146-4f9f-9ed6-e85d97a9f0bf.md`.
**Decision**: the lead calls the `implementer` on Sonnet at `high` for a small screen repair whose cause the brief names; `pnpm brief:new` reads the owned files and says when Opus stays. A review is due, besides the cases it was due for, when a change makes Atlas write, commit, delete or send something it did not before. The `code-reviewer` brief says what `high` means. No review is added for every slice.
**Dissent**: small screen repairs are about 2% of what builders cost, so the saving is small. Two of the first three Sonnet slices went back once. The ten changes were picked because they held a defect, so they do not show how common one is.
**Falsifier**: `pnpm harness:tokens` shows more than one message from the lead for each Sonnet slice after ten of them; or a serious defect reaches `main` in a slice of at least 100 product lines that no rule made due for review, twice in a month.
**Owner**: Stark, 2026-12-22.
