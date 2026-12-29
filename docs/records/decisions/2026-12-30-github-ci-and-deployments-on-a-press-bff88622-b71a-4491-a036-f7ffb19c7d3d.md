---
id: bff88622-b71a-4491-a036-f7ffb19c7d3d
date: 2026-12-30
---
## 2026-12-30 — Git shows which commits passed CI and how far they are deployed, asked of GitHub only on a press

**Why**: after a push a person opens a browser to learn whether it passed and what is deployed: facts of a commit, which Atlas already draws.
**Prior**: `b1a09b49` (reads pull requests; lends its request) and `f741cf86` (what leaves is listed) stand.
**Decision**: new outbound path `git-ci-runs` to `api.github.com`, public repositories, unsigned. A press sends one GET, or one for each of at most three environments on a commit, each within 15 s and 4 MiB: 100 runs, one run's jobs, 100 deployments, one's status. It names `origin`'s owner/name and an id GitHub gave; never a branch, commit or folder. No timer, retry or redirect; at the limit none until GitHub's time, or for a minute. Answers stay in memory. No local log: nothing of the folder leaves, as with the pull request reader. Commits match by hash. Options: a page of the person's commits (chosen); a list of runs, rejected as GitHub's own page again; marks in History alone, rejected: what waits and a refusal have no place. Policy, read 2026-12-30: the API is no scraping ([use](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies)), excess is GitHub's to judge ([terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service)), 60 requests an hour per address ([limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)), one after another ([practice](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api)); no logo ([brand](https://brand.github.com/foundations/logo)). Private repositories and logins need their own record.
**Dissent**: marks in History are quieter and nearly enough. That these endpoints need no sign-in is not written there; `cli/cli` answered so. Pull request reading shares the 60.
**Falsifier**: a request without a press, or one that carries a branch name.
**Owner**: Stark
