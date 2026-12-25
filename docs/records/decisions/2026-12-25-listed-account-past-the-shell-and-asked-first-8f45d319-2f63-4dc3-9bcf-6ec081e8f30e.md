---
id: 8f45d319-2f63-4dc3-9bcf-6ec081e8f30e
date: 2026-12-25
---
## 2026-12-25 — A task on a listed Claude account starts past the person's shell, and only after the tool named that account

**Why**: reading the text of the person's shell was a guess. A second review got past it in five ways, and a task shown on one account opened in another's folder: the falsifier of `14172c8d`.
**Prior**: overturns `14172c8d` for accounts of the list, where the shell came first; it holds on for the terminal's own account. Completes `276d65d0` and `faba1f0b`.
**Decision**: on a listed account the program `claude` of the search path is started with its folder named at the call, so no alias, function, option or exported variable of the person's applies. Before each Start and Continue the same program is asked in the task's folder who is signed in, never answered from before. The listed address, nobody signed in, or a first address starts it. Another account, a key the tool uses first, no program, a version not asked, or no clear answer in 30 seconds starts nothing; folder and message stay, the row says why, and Continue tries again. That a key let a start go on is overturned too, since another would pay than the account shown.
**Dissent**: a person's options in an alias are lost on a listed account. A `claude` known to an alias only cannot be used there. Every start waits for one more start of the shell. The tool names no key that a project's own settings set under `env`, so Atlas can say which sign-in a task opens with and not who pays; reading those settings is outside what the owner approved.
**Falsifier**: a task on a listed account that opens with another sign-in than the one shown; or a person who gives up a listed account since the question refuses or delays a good start.
**Owner**: the lead, on 2026-12-25, within what the owner approved for accounts
