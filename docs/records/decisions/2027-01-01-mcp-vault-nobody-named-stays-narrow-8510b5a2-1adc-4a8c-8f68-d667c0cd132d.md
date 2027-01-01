---
id: 8510b5a2-1adc-4a8c-8f68-d667c0cd132d
date: 2027-01-01
---
## 2027-01-01 — The MCP server reads no wide folder that nobody named as its vault

**Why**: Someone registers the server once and later asks an agent something in their home folder. Without `OATLAS_VAULT` the start folder is the vault, so a tool read every note of the home folder, or of the disk where a host starts it in `/`. Proof: `started_without_a_vault_in_the_home_folder_or_the_disk_root_nothing_is_read`.
**Prior**: Extends `5461ae97` (2026-12-24) from the code's root to the vault, by the same test of what is too wide.
**Decision**: Without `OATLAS_VAULT`, a start folder that is the filesystem root, `/System/Volumes/Data`, the home folder or one that holds it gives way to the folder `OATLAS_REPO_ROOT` names. With neither, the handshake, `tools/list` and `connection_info` answer; every other tool, tickets too, is refused, says what to set and tells the agent to go on with the work. A folder either variable names is never refused.
**Dissent**: A home folder that is the vault now needs one line, and a project that holds its own `HOME` counts as wide. With the code's folder as the vault, a write makes notes at the top of a repository, as a server started there always did; refusing the vault's tools alone avoids that and leaves two rules to explain.
**Falsifier**: The refusal is reported though the variable is set, an agent stops its work over it, or notes turn up at the top of a repository whose owner set `OATLAS_REPO_ROOT` alone.
**Owner**: Ontology Atlas owner; decided by the coordinating agent, not yet read by the owner.
