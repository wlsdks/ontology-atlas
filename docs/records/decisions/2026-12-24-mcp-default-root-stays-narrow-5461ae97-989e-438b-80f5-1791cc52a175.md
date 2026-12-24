---
id: 5461ae97-989e-438b-80f5-1791cc52a175
date: 2026-12-24
---
## 2026-12-24 — The MCP server takes no folder for the code that nobody named and Git did not find

**Why**: With no `OATLAS_REPO_ROOT` and no Git repository around the vault, the server took the folder it was started in as the repository. A host picks that folder, so the default root was too wide: the code tools could read what lay beside the vault. A home folder kept in Git had the same effect, since Git answers with it from any folder below.
**Prior**: None set this default. Upholds 2026-08-01's rule against measuring code by an unverified root and 2026-08-25, which names a project only for `<project>/atlas`; `6d8081e5` stands.
**Decision**: The root is the named folder, else the repository Git finds around the vault, else around the start folder; never the filesystem root, the home folder or a folder that holds it. The start folder alone counts only inside the vault. Otherwise `repoResolution` is `none` and nothing outside the vault is read as code. Someone whose code is in no Git repository, and whose agent starts the server outside the vault, now gets a refusal where a scan used to work: it says to add `OATLAS_REPO_ROOT` to the server's `env` and restart. The same holds when the vault lies below a home folder kept in Git. The entry Atlas copies for Cursor and Antigravity names the project when the app has confirmed one.
**Dissent**: Starting an agent in a code folder without Git is itself a sign of which code is meant, and that setup now needs one more line. The server cannot tell that start from one in a wide folder.
**Falsifier**: Someone with code outside Git adds the line the refusal names and a code tool still reads nothing, or people report the refusal in setups where the start folder was plainly the project.
**Owner**: Ontology Atlas owner; decided by the coordinating agent, not yet read by the owner.
