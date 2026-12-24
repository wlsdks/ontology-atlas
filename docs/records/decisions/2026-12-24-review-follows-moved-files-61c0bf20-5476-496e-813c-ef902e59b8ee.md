---
id: 61c0bf20-5476-496e-813c-ef902e59b8ee
date: 2026-12-24
---
## 2026-12-24 — A concept is judged by its own code, followed to where a commit moved it

**Why**: On memos (MIT, 75 concepts mapped in July, 581 later commits) To review said 56 of 72 places had no file and asked whether the folder was right, while Git knew where 40 of the 46 cited files had gone. Judges who did not see the rule read 60 later commits: of 49 concepts whose described behaviour changed, the rule marked 11, with 25 wrong marks. Following moved files marks 29 with 67 wrong; leaving out the code of shared elements as well marks 28 with 31 wrong.
**Prior**: Keeps 2026-08-02 "Capability implementation evidence opens with one canonical `path:`, not `elements:`" and applies it to staleness. No record chose to judge a concept by the code of its elements; the code did.
**Decision**: A cited file that a commit moved is judged where it stands now, dated by the newest change under any of its names, by one rule for To review, Merged, the map, the nightly map check and `validate_vault` (`source-scan/src/moved_files.rs`). A concept is judged by its own `path:` and the files it lists itself; the code of an element it uses speaks for it only when it names none. `validate_vault` adds `relocated` rows, `movedTo` on moved files and `counts.relocated`; no field leaves. Atlas writes no new path by itself.
**Dissent**: Leaving elements out loses a real change made only in a shared part: 1 of 29 in the sample. The judges were models reading one repository. A folder in `path:` is not followed, and a concept whose `path:` is a folder is no longer called stale through its elements. A file moved to a hidden or credential name is said to be gone, and so is a file rewritten while it moved (less than half its lines kept). When another file later takes a name the moved file had in between, the search stops at that file. A concept whose file only moved is current, so nothing in the app asks for its path to be corrected; only the tool's `relocated` rows do.
**Falsifier**: On a second repository, following moved files finds fewer than 1.3 times the wanted concepts, or leaving out elements loses more than 1 in 10 of them; or a person reports a change in a shared part that no row told.
**Owner**: Stark
