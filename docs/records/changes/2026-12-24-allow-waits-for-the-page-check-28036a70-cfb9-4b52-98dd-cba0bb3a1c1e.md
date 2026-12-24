---
id: 28036a70-cfb9-4b52-98dd-cba0bb3a1c1e
date: 2026-12-24
category: Fixed
---
When your agent asks to write a wiki page, Allow once now waits until Atlas has checked the page, so you no longer approve a page before the card can say what is wrong with it. Deny works at once. If the check fails or takes longer than five seconds, the card says the page could not be checked and lets you decide. In the Library with wiki pages set to be written at once, a page that does not fit, a page that could not be checked and a saved answer now ask you first; before, an automatic approval skipped the folder and undo checks. A page that fits is still saved at once, wherever Atlas would save any other Markdown file in the folder without asking. A request that only answers a question asks before it writes a file. A scheduled run that gets no answer from the check within five seconds leaves the page alone.
