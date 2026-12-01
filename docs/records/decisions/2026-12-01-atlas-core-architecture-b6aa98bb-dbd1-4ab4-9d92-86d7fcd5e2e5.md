---
id: b6aa98bb-dbd1-4ab4-9d92-86d7fcd5e2e5
date: 2026-12-01
---
## 2026-12-01 — Atlas has one core architecture, and Workshop hosts agent terminals first

**Why**: owner, 2026-12-01: running agents outside Atlas and coming back to look is the friction; Workshop should host agent sessions in terminals, person-made bots follow later, and the whole app needs one structure that can grow, with memory and CPU budgets stated up front. Today 176 commands carry 148 hand-declared types and 147 string results, and Workshop asks Rust 102 times a minute.
**Prior**: goes beyond ed30a160 (Workshop actions) and the Work status spec's non-goals, which kept Atlas from starting agents; builds on 70acd733 (app logic in Rust), whose slice 6 waits for step 1 and whose slice 5 folds into the conversations engine.
**Decision**: `docs/specs/2026-12-01-atlas-core-architecture.md`, with its problem definition and slice plan. Thirteen domains own their facts; crates are foundation, rule or service, and no service crate depends on another; domains meet through a fact, then a composition, then a port; a few doors with closed surfaces, none giving an agent sessions, bots, consent or settings. No extra RPC layer between page and app (typed Tauri commands tied by a `command!` macro); the terminal keeper, when it comes, gets a small versioned wire. The first Workshop version holds terminals in the app process, ends agents on Quit after one question (also when the last window closes), caps each session's terminal at 10 MiB counted by the allocator and forty sessions, and polls nothing. Ideas were learned from studying two MIT-licensed projects; nothing was copied.
**Dissent**: a separate terminal keeper from the start would spare agents a quit; it was deferred because its security and update story needs two betas first.
**Falsifier**: the beta walk shows agents lost to quit, or wrong row headlines, often enough that the first version is not used; or a domain needs a direct service-to-service edge the three ways to meet cannot carry.
**Owner**: Stark (direction and approval 2026-12-01; architecture by the lead)
