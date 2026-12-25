---
title: Finding the projects in a folder, and the links between services
doc_type: research
status: draft
area: map
date: 2026-12-25
---

# Finding the projects in a folder, and the links between services

**Question.** Can Atlas tell by itself which projects a picked top folder holds, and which services of one product use each
other, well enough to draw them, and where does that break?

**Answer.** Projects: yes, from names and `.git` entries alone, in milliseconds. Links: on every
sample each link that was drawn was right, but code alone proves only about half of them: the rest needs the deployment files, and a
few need a running system. What is missing has to be shown as missing, and "this is broken" must be said far more carefully.
Joining what one service asks for with what another offers beats analysing everything as one thing.

All probes read text only; nothing they read was run. They are Python prototypes, not the code Atlas would ship.

## Findings

### Projects in a top folder

One folder was built with public repositories and planted cases. The probe stops at a `.git` entry, follows a worktree to the
repository it belongs to, and skips dependency, build and hidden folders.

| Planted case | What the probe said |
|---|---|
| 18 repositories side by side or one to three folders down | 18 projects |
| two linked worktrees beside their repository | the same project, two worktrees |
| a submodule; a `.git` inside `node_modules` | part of its parent; not looked at |
| a code folder without Git; notes; an empty folder | named apart; nothing; nothing |
| a repository of twelve services | one project; its services are not projects |
| a repository four folders down | found; five down would not be |
| a repository hidden inside another repository | not found from the top, found when that one is picked |

1,000 planted repositories in 25 folders took 37 ms and 1,026 folder looks. The largest folder tried held 4,536 folders to look
into and took 0.5 s. A real disk with cloud folders was not tried.

### Telling projects apart in a mixed folder

A second folder was built with known answers: 12 projects of one person and other people. The probe reads three small text files of
Git's and starts no program.

| Case | What the probe said |
|---|---|
| worked on 0, 1, 3 and 9 days ago | those days, ticked |
| worked on 130 and 210 days ago | those days, not ticked |
| an old main folder, work of today in a linked worktree | today, ticked |
| a clone with one commit of the person's own; a clone that was only pulled today | worked on; only fetched |
| Git's log cleaned away; a repository without a commit; no Git | "not known", never "not yours" |
| eighteen public repositories cloned for the first folder | all "only fetched" |

A third folder tried to break it: a pipe in place of a log, a log of 3 GB, a `.git` file that points to `/etc`, a link in a circle, a
setting that starts a program, names that turn the text around or hold a line break, a date far in the future, a backup copy, a second
clone and a fork. It took 2 ms, nothing hung and nothing ran; the three copies were named as copies. A project that was moved and
renamed was found again by the first line of its log; a deleted one was reported gone. Details of 1,000 repositories took 0.8 to 1.0 s.

**A fresh reader.** An AI reader without any context, told only that it had picked its folder, looked at pictures of the window. It
knew what was asked, what to press for one project and for a wrong folder, and found the right one of three copies. It stumbled over
eight wordings, "has a map" and "sorted by itself" worst; they were changed. It named the project of the terminal with 8 of 10 and
missed the path, which was added. It is no person: a try with people is still owed.

### Links between services

A link counts as right when a person reading the code would draw it.

| Sample | Right, of all | Wrong | Not found |
|---|---|---|---|
| Sock Shop, 8 services in 8 repositories, 3 languages (S1) | 8 of 9 | 0 | `orders` to `user` |
| Online Boutique, 12 services, 5 languages, gRPC (S2) | 16 of 16 | 0 | |
| Spring Petclinic, 8 services, a gateway (S3) | 6 of 6 calls | 0 | 7 links to a settings server, not looked for |
| Train Ticket, 46 services, 156 calls (S4) | 151 joined | 0 | 4 paths built in two steps, 1 real mismatch |

- **The mismatch is a find.** In Train Ticket `ts-wait-order-service` posts to `/api/v1/contactservice/preserve`
  (`PollThread.java:76`), which no service offers; `ts-preserve-service` offers `/api/v1/preserveservice/preserve`.
- **The invisible kind.** In Sock Shop the front end puts the address of `carts` into the body of an order
  (`front-end/api/orders/index.js:74`), and `orders` calls whatever it was given (`OrdersController.java:61`). Read alone,
  `orders` names nobody. Two rules help: an address handed over inside a body is a guess to confirm, which found `carts`; and an
  outgoing call with no target that can be read is an open end, which marked the rest.

### A sample with an answer key

The four public samples are easy: their addresses stand in the code. So a harder one was written for this test in separate work, with
its key kept apart: nine services in six languages, one unrelated project, 33 links, 4 broken ends and 11 traps. By its key, 17 of
the 33 links are proved by code alone; the others need the deployment files or a run. As pairs of services that is 13 of 23.

| Try | Pairs right, of 23 | Wrong | Broken ends, of 4 |
|---|---|---|---|
| The probe that read the public samples, unchanged | 9, each only as "one side" | 0 | 0 |
| With rules for brokers, gRPC contracts, gateways and paths; code only | 14, two of them as guesses | 0 | 4, no false one |
| The same and the deployment files | 21, one of them as a guess | 0 | 4, no false one |

- The first row is the honest measure of a new product. The second probe was written after its code had been seen, so its rows
  show what can be read, not how often it will be. Both misses are a path put together from two files.
- The traps held at the level of pairs: the unrelated project with the same path and port, a call in a comment, an address in a test,
  two tables with one name. The two traps about single gRPC methods were not tried.
- **"Broken" is easy to say wrongly.** The same second probe called 39 paths broken in Spring Petclinic, where none is: it took the
  pages of the front end for calls and missed one way to write a route. So a cut line may be drawn only for a real outgoing
  call, and only when every offer of the other side could be read; else it is a question.

### Where the join breaks

Four products in one top folder, 57 services and 176 calls, one product invented with ordinary names (`orders`, `/orders`):

| Joined by | One answer, right | Several answers | Wrong | None |
|---|---|---|---|---|
| what is asked for (path) | 167 | 7 | 0 | 2 |
| the service's name alone | 162 | 13 | 0 | 1 |
| both | 167 | 7 | 0 | 2 |

- **Two products that both have `orders` cannot be told apart by code.** The folder they stand in settled 7 of 7. Grouping by links
  alone settled 3 of 7 and cut Sock Shop in two. So the folder decides first and links only support it.
- **A large repository is slow to read whole.** This repository, 4,323 files, took the prototype 16 s; each service sample took
  under 0.2 s and Train Ticket 0.5 s. Reading must go by changed file.
- **Two sides can be at different commits.** The join is only true for the pair it read, so it has to name both.
- **A shared client library** makes the call in a package that is no service. Not met in the samples.

### What others do

- **Orca** scans a picked parent folder for repositories and makes one project of them; a task gets a folder with a worktree of each
  chosen repository, and one agent may edit them all (S5, S11). It draws no links. Its tracker holds at least ten requests about
  grouping projects or telling levels apart in the sidebar; one reporter has many client repositories with like names (S6), and
  another, read by its title only, asks for levels that look different (S12).
- **Herdr** has one workspace per project, and a workspace's state rolls up from its agents, so the sidebar says which project
  needs you (S7).
- **Claude Code in a VS Code workspace of several repositories** ran Git in the first folder's repository instead of the edited
  file's, by one report (S8).
- **A team with many repositories** keeps a parent repository with a list and one line on each member, because an agent in one
  repository knows nothing of its neighbours and every session began with explaining them (S9).
- **Tools that recover service maps from code** reach an F1 of 0.86 at best on 17 applications and 0.91 when four are combined (S10).
  Our samples are easier than that, so expect less than the tables above.

## What stays unproven

- Precision on private code. The public samples are teaching examples with literal addresses; expect the first try on a new product to
  find about half.
- Feature flags, GraphQL, service meshes that rename; events and shared databases beyond one sample.
- Whether people answer a guess when asked. That is behaviour, not code.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Sock Shop](https://github.com/microservices-demo/microservices-demo) | Weaveworks, undated | 2026-12-25, part | Apache-2.0 | It and its eight service repositories: calls and offers, compared with a reading by hand | ours | measured |
| S2 | [Online Boutique](https://github.com/GoogleCloudPlatform/microservices-demo) | Google, undated | 2026-12-25, part | Apache-2.0 | The same | ours | measured |
| S3 | [Spring Petclinic Microservices](https://github.com/spring-petclinic/spring-petclinic-microservices) | Spring Petclinic community, undated | 2026-12-25, part | Apache-2.0 | The same | ours | measured |
| S4 | [Train Ticket](https://github.com/FudanSELab/train-ticket) | Fudan SE Lab, undated | 2026-12-25, part | Apache-2.0 | At `313886e`: 262 offers joined with 156 calls | ours | measured |
| S5 | [Orca: multi-repo projects](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/model/multi-repo-projects.mdx) | stablyai, undated | 2026-12-25, full | MIT | At `797237e`: scan, task folder, sidebar by project | ours | asserted |
| S6 | [Orca issue 4788, grouping](https://github.com/stablyai/orca/issues/4788) | A user, undated | 2026-12-25, part | GitHub terms; facts only | That grouping is asked for | ours | asserted |
| S7 | [Herdr: concepts](https://herdr.dev/tui/docs/concepts/) | Herdr project, undated | 2026-12-25, full | Apache-2.0 | In its repository at `fc0f99a`: workspace per project, state rolls up | ours | asserted |
| S8 | [Claude Code issue 69735](https://github.com/anthropics/claude-code/issues/69735) | A user, undated | 2026-12-25, part | GitHub terms; facts only | Git ran in the wrong repository | ours | asserted |
| S9 | [Structuring Claude Code for multi-repo workspaces](https://karun.me/blog/2026/03/26/structuring-claude-code-for-multi-repo-workspaces/) | Karun, 2026-03-26 | 2026-12-25, part | no licence seen; ideas only | The parent list and why | ours | asserted |
| S10 | [Comparison of static analysis architecture recovery tools](https://arxiv.org/abs/2412.08352) | Authors on arXiv, 2024-12 | 2026-12-25, part | arXiv; facts only | F1 of single and combined tools | ours | measured |
| S11 | [Orca: worktrees](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/model/worktrees.mdx) | stablyai, undated | 2026-12-25, full | MIT | At `797237e`: a worktree for each task | ours | asserted |
| S12 | [Orca issue 38017, telling levels apart](https://github.com/stablyai/orca/issues/38017) | A user, undated | 2026-12-25, search result | GitHub terms; facts only | That levels in one list are hard to tell apart | ours | asserted |
