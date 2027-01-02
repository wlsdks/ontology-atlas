---
id: 87e67467-e820-4641-9492-9853affe66a9
date: 2027-01-02
---
## 2027-01-02 — A session goes on in the config home it ran in, whether or not Settings lists it

**Why**: on 2027-01-02 the owner pressed **Continue here** on a session that Orca had run in a profile's own folder, and was told to add its account in Settings. That could not be done: the folder is signed in to the address of the terminal's own account, so Add account hides it and refuses it as one listed already. The account was known and signed in; only its folder was not.
**Prior**: overturns one line of `0f0e0a10`, that an account of a terminal app's own is refused until added in Settings; its falsifier, that most presses end in a refusal, was met at the owner's first. Keeps the rest of it, `276d65d0` (no account takes the place of another) and `8f45d319` (the tool is asked first).
**Decision**: the press opens the conversation with `CLAUDE_CONFIG_DIR` at the very folder it ran in.
- Nothing is added to the list. In that folder Atlas reads what it read before, the end of the conversation's file and the settings of the status line, and writes nothing. The task's row names the address, as that of any task on an account.
- The address the tool names at the press is held in the task: another one at the start, at a later Continue, or once the folder is listed, is refused. As on a listed account, a later Continue with nobody signed in opens, and the person signs in there.
- Refused at the press: a folder that is gone, a key, another provider, nobody signed in, a sign-in that names no address, no answer, and a list that cannot be read.
- What the agent tells of its plan counts for no account of the list, also not for one with the same address: a change of who is signed in there would put one person's figures under another's name.
**Dissent**: nothing tells who was signed in to the folder while the session ran, so a folder whose sign-in another app changed since goes on under the new one. Going on in the listed account with the same address was weighed: its folder need not hold the conversation, and the person's settings there may differ.
**Falsifier**: a conversation that goes on under another address than its folder had; a file of such a folder changed by Atlas itself; or a person who did not expect Atlas to use a folder that Settings does not list.
**Owner**: Ontology Atlas owner (the fault); the lead (how it is repaired)
