---
id: ffbb602d-0238-44fa-83a8-7a4b1365a147
date: 2026-12-28
---
## 2026-12-28 — Git's commands keep their own names on a Korean screen

**Why**: The owner's message of 2026-12-28, on the Git screen: "기능도 왜 한국어야.. Fetch, Pull, Push, Stash 이런거 영어여야지", and "용어가 다 한국어일 필요는 없음.. 영어가 맞는건 영어로 표현해". A person who knows Git knows these words from a terminal and from every other program; a Hangul spelling makes them read a second name.
**Prior**: A contract test held Korean copy to Hangul spellings of commit, push and pull outside code spans. It went further than decision 187bca02 (technical terms stay as written), which this returns to.
**Decision**: In Korean copy Fetch, Pull, Push, Stash and Pop, and Pull Request, are written as Git and its hosts write them, on buttons and in sentences, with Korean particles after them (`Push했어요`). Buttons that commit say Commit. Commit, branch and merge as things in a sentence keep their everyday Korean words. The search still answers the Hangul spellings. Japanese and Chinese copy is unchanged: nobody has asked readers of either.
**Dissent**: A person who has never used Git gets one more foreign word on a button; the sentence beside it has to carry the meaning.
**Falsifier**: Two of three people new to Git cannot say what Push will do after reading its hint.
**Owner**: Stark
