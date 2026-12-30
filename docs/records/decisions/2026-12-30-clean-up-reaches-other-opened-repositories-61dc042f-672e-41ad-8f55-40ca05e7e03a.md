---
id: 61dc042f-672e-41ad-8f55-40ca05e7e03a
date: 2026-12-30
---
## 2026-12-30 — Clean up lists the other repositories opened in Atlas, and measures or clears one only on a press

**Why**: build cache fills one disk from every repository a person works in, and Clean up showed the repository on screen alone. To clear another one, the person had to open it first, without knowing that it was the large one.
**Prior**: widens `fa4cfc51`, whose view was of the granted repository alone, and the press of `031362b2`. `7367e8e8` stands: a rule holds only for the repository it was set in.
**Decision**: `build_output_elsewhere` names the other repositories among the folders the person opened in Atlas, each once, 50 at most, where the folder is there, Git lists it and it lies on a local APFS volume. Listing them measures nothing. One is measured only on the person's press, and its build output is cleared only on the person's press on this page, by the operations, checks, locks and log lines of the repository on screen. A clear takes only what the reading the person pressed by had counted, at most a tenth more of each folder, and is refused where that reading is not known any more; the page tells a repository on another volume as one, by its device. Neither sets or changes a rule. The owner decided it on 2026-12-30 by approving the drawing of the page. Alternatives: measuring every repository as the view opens, which reads every file of repositories nobody asked about; looking for repositories on the disk, which reads folders the person never opened; and leaving it as it was.
**Dissent**: a person who presses Clean up with one repository in mind may clear the cache of another, and its next build starts over. The builder's; so the page has to name the repository at the press, and only what Cargo makes again goes.
**Falsifier**: a repository is measured or cleared that nobody pressed for, a clear gives back over a tenth more than the page told, a rule changes by it, or a person says that a build elsewhere started over and they did not expect it.
**Owner**: Stark
