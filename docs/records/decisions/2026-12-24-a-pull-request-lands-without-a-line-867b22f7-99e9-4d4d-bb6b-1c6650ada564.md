---
id: 867b22f7-99e9-4d4d-bb6b-1c6650ada564
date: 2026-12-24
---
## 2026-12-24 — A pull request lands on its own green run; the landing line is removed

**Why**: 40 landings of 24 December took a median 44 min from asked to merged: 15 for the 15 that did not queue, 66 for the 25 that did (24 behind trains, 17 in trains thrown away). Those trains used 56.6 of 159 machine hours. Two changes green alone broke `main` together at most 4 times in about 130 landings (#4933, #4942 with #4944, #5003, #5053).
**Prior**: overturns 87a94add (label, trains, lock) and the train as fallback in 4fc75f5b, e7a052c4, 999fd440 and fddca28e, with e7a052c4's bars on shared files, full plans and Rust. Own-CI wait, reruns, shared tests, merge commits and fddca28e's 10 minutes for a Mac stand.
**Decision**: `pnpm pr:land` waits only for the pull request's own run. Green and containing `main`, it merges. Behind, the trial merge must be clean and pass every contract, the tests both sides reach and a linked type check, on the lander's computer; if `main` moves meanwhile, only cleanness is asked again, once. A conflict or red goes back to the author. While a Checks or Windows push run on `main` is really red, only `--repairs-main` merges; its own green rerun lifts it, or a green push run created after its first attempt ended. A workflow file GitHub cannot start fails its pull request.
**Dissent**: `main` receives trees no CI run saw, Rust on both sides included; shared tests run no Rust and no browser. Landings can load one computer together. A red `main` stops everybody. The green run that lifts it may not have run what failed, since each plans only its own difference.
**Falsifier**: over the first 50 landings, `main` red more than once a day from two changes each green alone, or a median from asked to merged not under 25 min. Estimate to check: about 85 machine hours for such a day, not 159.
**Owner**: Ontology Atlas owner.
