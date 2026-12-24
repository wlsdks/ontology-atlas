---
id: 5120cdb4-4e0d-4384-8d76-8bfbf1fe2774
date: 2026-12-24
---
## 2026-12-24 — An import scan reads up to 50,000 files by default and says what it left unread

**Why**: The scan behind `infer_imports`, `inspect_architecture` and `analyze_repo_structure` stopped at 5,000 files in silence, so a larger repository got part of a file's importers as all of them, and the architecture check could answer `conforms` about files nobody read.
**Prior**: 2026-08-15 (16) and 2026-08-14 (7) stand: imports stay an observation, and the compact answer still says what it leaves out.
**Decision**: The default is 50,000 files. What stays unread, past the limit, in a language with no reader, or in a workspace package the search did not reach, is counted or named in `coverage`, makes every count a lower bound, and turns `conforms` into `unknown` with the reason.
**Dissent**: The reviewer's, on cost for a large repository. 50,000 generated files on a busy computer, three runs, 5,000 against 50,000: first `infer_imports` 1.4-2.2 s against 11.7-21.4 s; repeated 0.5-1.4 s against 5.3-12.9 s; `inspect_architecture` 3.1-6.4 s against 12.3-15.1 s; peak memory 45-81 MB against 217-508 MB; the full answer with `allowLargeResponse` 11.4 MB against 113.5 MB; the slowest call 37 s. The default compact answer is 10.4 KB in both. It lost because a caller can lower `maxFiles` and then reads what was left out, while nobody could see the silent cut.
**Falsifier**: A real client gives up on the default call.
**Owner**: Stark
