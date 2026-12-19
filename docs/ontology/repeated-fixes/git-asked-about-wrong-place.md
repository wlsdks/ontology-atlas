---
repeated_fixes_schema: repeated-fixes/v1
title: "Atlas asks Git about the wrong folder or the wrong line of work"
fixes:
  - "b7b948c4d4062d8f83e79130267cc923a6cd86d4"
  - "0c5885b0edaaed7a48d7f35ae4b5cd840c1627c8"
  - "a44250135f089f66abd3782bdd6f6cbcee1d0411"
  - "2bcd30cf7985ac277cb4ed998411c5d7c3886ec8"
  - "138835c839552160d21b2f38d31bb6cffb280bf2"
  - "5e4063bb0b781badbfed17f09a1655f17531d3b2"
  - "e3da878a3663e6aa4088832f203c9e1f6b424db3"
  - "faca2e68f6b9cd437b2959d547ce45b00b9819eb"
---
## What went wrong
Atlas uses Git to say what changed, when, and whether it has been shared. Several times it asked about another place than the person meant. When it could not find the exact folder, it asked about the top of the repository, and gave the dates of other files. Or it asked about the branch on this computer when the question was about the shared main one.

The answers looked normal. Work not yet merged was counted as merged, and shared work as not shared. A concept could look up to date because another file was. It is in Vault Git history, Evidence drift detection, Changes and Work status.

## Why nothing stopped it
Git gives an answer even when the question is about the wrong place, so nothing fails. The tests used a small repository where the folder, the top and the main branch are the same thing or agree with each other.

The repairs added repositories where they differ, and two screens now share one rule for finding the main branch. Atlas also refuses to date files when it cannot place the folder. These tests guard the questions that exist today. I found no check that a new question to Git names the right branch.

## Each time
- b7b948c4d4062d8f83e79130267cc923a6cd86d4 Work status compared with an old main branch on this computer, so merged work still showed as not merged.
- 0c5885b0edaaed7a48d7f35ae4b5cd840c1627c8 Changes counted a person's own unfinished branch as merged work and missed what others had merged.
- a44250135f089f66abd3782bdd6f6cbcee1d0411 The Git screen marked an already shared commit as not shared, because it counted commits outside the folder too.
- 2bcd30cf7985ac277cb4ed998411c5d7c3886ec8 Choosing a merge on the Git screen said that nothing had changed, because Git was not asked about the line it was merged into.
- 138835c839552160d21b2f38d31bb6cffb280bf2 With an unusual folder name, the map dated documents by other files at the top of the repository.
- 5e4063bb0b781badbfed17f09a1655f17531d3b2 The check by the MCP tool server did the same for code files and could call changed evidence up to date.
- e3da878a3663e6aa4088832f203c9e1f6b424db3 Switching branches while Atlas was reading dates could store one branch's dates for another.
- faca2e68f6b9cd437b2959d547ce45b00b9819eb In a copy with a shortened history, every file looked equally old, so the answer was that nothing needs a new look.
