---
id: 6127df66-794e-4b83-80d6-cd5038bb3eac
date: 2027-01-02
---
## 2027-01-02 — One press gives a repository a saved Git account, and its key is the one program Atlas lets it name

**Why**: a person with a work and a personal account types seven commands for each repository, and Atlas then refuses Push, because the repository names a program.
**Prior**: builds the first slice of 1d under `304ae050`; widens `8b5cfddc`, which wrote the name and email alone, and the rule of the Git screen that a repository's own program never starts. It overturns no promise: nothing new leaves the computer.
**Decision**: (1) Atlas keeps a list of accounts in its data folder: label, name, email, and the place of a key or a user name at a host. No password, token or key is read or kept. (2) Choosing one writes the lines of the spec's table to the repository's own settings and can be undone until Atlas closes. (3) `core.sshCommand` starts only in the one fixed form, alone, and only while Rust's own file of accepted keys holds that exact value for that repository; choosing the account writes it, and so does *Use this key* for a key the repository named itself. A missing key file starts nothing. (4) Changing or removing an account changes no repository. (5) An address that holds or may hold a sign-in, and one with a separate push address, stay as they are with the sign-in. (6) Making a key, checking a connection and proposing an account are left for later.
**Dissent**: a key set for the host in `~/.ssh/config` is still offered after the chosen one, so the wrong account can sign in where the host refuses the first; only a check would show it. An account whose key was replaced under the same name is accepted unseen.
**Falsifier**: a program other than `ssh` with the accepted key starts from a repository's settings; a token stands in a file or log of Atlas's; or somebody pushes as the wrong account after choosing the right one.
**Owner**: Stark
