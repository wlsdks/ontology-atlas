# Contributing to Ontology Atlas

Thank you for helping. Reports, questions and pull requests are welcome in
English or Korean, from people and from people working with an AI agent.

## Where to start

| You have | Do this |
|---|---|
| A question or an open idea | [Discussions](https://github.com/wlsdks/ontology-atlas/discussions) |
| Something broken, or a step where you got stuck | [An issue](https://github.com/wlsdks/ontology-atlas/issues/new/choose) |
| A security problem | [Report it privately](SECURITY.md), never in an issue |
| A typo, a broken link or a translation fix | A pull request, no issue needed |
| Any other change | An issue first, then a pull request that names it |

The issue comes first so that nobody spends a weekend on a change Atlas cannot
take. Wait for a reply on it before you build anything large. Some directions are
closed: a login, a server or telemetry, for example. The
[product direction](docs/PRODUCT-DIRECTION.md) says what Atlas is for.

The report we learn most from: install the app, press **Build a map from my
code**, pick your own repository, and tell us where you got stuck.

## Fork first: this is a security boundary

**Open pull requests from a fork**, not from a branch in this repository.

This repository is public and its release workflow holds Apple signing and
notarization credentials. GitHub does not pass secrets to workflows triggered by
a fork, so a pull request from a fork **cannot reach them** — that protection
only exists as long as contributions arrive that way. Anyone who can push a
branch here can change a workflow that runs on push, and therefore can reach the
credentials.

So the fork is doing real work: it is why we can accept changes to CI from
strangers at all.

```bash
# Fork on GitHub, then:
git clone https://github.com/<your-username>/ontology-atlas
git remote add upstream https://github.com/wlsdks/ontology-atlas
```

Workflows on fork pull requests wait for maintainer approval before running.
That is expected — it is not the CI being broken.

`tests/contract/security/workflow-security.contract.test.ts` enforces the rules this
depends on (no `pull_request_target`, no secrets in pull-request workflows, no
untrusted strings in shell commands). See [`SECURITY.md`](SECURITY.md) for the
full picture and for how to report a vulnerability.

## Make the change

```bash
pnpm install
pnpm desktop:dev     # the app on a real folder; needs Rust, see docs/DESKTOP-MACOS.md
pnpm dev             # http://localhost:3000, the website's pages only
```

- One pull request, one topic. A small one is read sooner.
- Name the branch `feat/...`, `fix/...`, `docs/...`, `refactor/...` or `chore/...`.
- Write commits in English, as `fix(map): keep the label inside the card`. The
  body says why; the diff says what.
- Say in the pull request why any new dependency is needed.
- Copy no code, names or artwork from another product.
- Imports go one way: `app → views → widgets → features → entities → shared`.
  The lint refuses the reverse.

[`AGENTS.md`](AGENTS.md) and `.claude/rules/` hold the full rules. An AI agent
reads them first; a person can start without them.

## Check it

```bash
pnpm checks:changed -- --run     # picks the checks your change needs and runs them
```

The push runs its own checks too, so do not skip the hooks with `--no-verify`.
You need not run the whole test suite: GitHub does. If a check fails and you
cannot see why, open the pull request and say so.

Then use the change as a person would. For a change on screen, attach a picture
from before and one from after, showing sample data and nothing private.

## Open the pull request

Fill in every part of the form. `None` is a fine answer when it is true.

- **Linked issue:** `Fixes #<number>`, unless the change is small.
- **Test plan:** what you ran, on which system, and what you did not try.
- **AI used:** the tool and the model. Using one is welcome; you answer for the
  result, so read it before you send it.

There is one maintainer, so a first reply takes days rather than hours.

### Reviewing a fork pull request

For maintainers. In a clone where `pnpm install` has run, Git's hooks path is the
tracked `.githooks/`, whose `post-checkout` and `post-merge` run scripts from the
tree just checked out. Git reads a hook after it updates the tree, so a fork that
edits those scripts runs as you the moment its branch is checked out, with
everything your account can reach. That is why `pnpm pr:land` refuses forks.
Review one without running it:

- Read it: `gh pr diff <number>`, or the Files tab.
- Try it in a throwaway clone that never ran `pnpm install`, on a machine or
  account that holds no credentials you would mind losing.
- For a single checkout in an existing clone, switch hooks off for that command:
  `git -c core.hooksPath=/dev/null checkout <branch>`. Every later Git or `pnpm`
  command on that branch runs its code again, so run none there.

Then land it by hand.

## Releases

Maintainers cut desktop releases; the commands are in
[`docs/engineering/deployment.md`](docs/engineering/deployment.md#desktop-release-paths).

- **Beta, then promotion**: cut `vX.Y.Z-beta.N`, install it by hand, then
  promote the same bytes to `vX.Y.Z`. No waiting period is required; promotion
  needs only a green browser-suite run on that commit.
- **Direct stable cut**: cut `vX.Y.Z` with no beta, for example a same-day fix.
- **Hard rule**: a beta never writes the updater feed (`latest.json`) or the
  download page, so no installed app is offered it.

## Code of conduct and license

Be kind and assume good intent: see the [code of conduct](CODE_OF_CONDUCT.md).
By contributing, you agree that your work is licensed under the project's
[MIT license](LICENSE).
