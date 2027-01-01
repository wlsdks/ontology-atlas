import { expect, test, type Page } from "@playwright/test";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import { branchLike, refsWith } from "../../helpers/repository-refs";
import { goToPlace, installGitBridge, openGit, sideRow } from "./git-bridge";
import { branchOf, environmentOf, fakeGithub, hashOf, jobOf, lineOf, NOW, REPOSITORY, runOf, runsOf, ZONE, type GithubWorld } from "./github-answers";
import { answerRepository, recordedChanges } from "./repository-answers";

/**
 * The place "GitHub" over a stand-in that counts what would leave this computer: it asks on a press alone or where the switch is on, draws
 * no more than it was told, gives every refusal its own words and keeps still between two answers.
 */
test.use({ timezoneId: ZONE });

const minutesAgo = (minutes: number) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString();
const COMMITS: GitPastCommit[] = Array.from({ length: 40 }, (_, index) => ({
  hash: hashOf("a", index), shortHash: hashOf("a", index).slice(0, 10), subject: `feat(order): step ${index}`, author: "You", isoTime: minutesAgo(5 + index * 40), merge: false, brought: null, broughtBy: null, pullRequestTitle: null, tags: [],
}));
const main = (index: number) => COMMITS[index]!.hash;
const [FAILED, PASSED, FORK] = [hashOf("b"), hashOf("c"), hashOf("d")];

const failing = runOf("Checks", "failed", minutesAgo(12), minutesAgo(5));
const passing = runOf("Browser suite", "passed", minutesAgo(12), minutesAgo(3));
const going = runOf("Checks", "running", minutesAgo(6));
const failedJob = jobOf("Planned checks", "failed", [minutesAgo(12), minutesAgo(11), minutesAgo(5)], { step: { number: 7, name: "Run pnpm checks:changed", startedAt: minutesAgo(8) } });

const world = (more: Partial<GithubWorld> = {}): GithubWorld => ({
  line: lineOf(COMMITS),
  runs: runsOf(
    { [main(0)]: [going], [main(1)]: [runOf("Checks", "passed", minutesAgo(40), minutesAgo(31))], [FAILED]: [failing, passing], [PASSED]: [runOf("Checks", "passed", minutesAgo(20), minutesAgo(12))] },
    [
      branchOf("feat/pay", "failed", FAILED, minutesAgo(12), { otherPassed: 1, passed: 1 }),
      branchOf("main", "running", main(0), minutesAgo(6)),
      branchOf("feat/ship", "passed", PASSED, minutesAgo(20)),
    ],
    { oldestRunAt: COMMITS[8]!.isoTime, withoutRun: [2, 3, 4, 5].map(main) },
  ),
  jobs: {
    [failing.id]: { askedAt: NOW, startedAt: minutesAgo(12), endedAt: minutesAgo(5), jobsTotal: 1, jobs: [failedJob] },
    [going.id]: { askedAt: NOW, startedAt: minutesAgo(6), endedAt: null, jobsTotal: 1, jobs: [jobOf("Planned checks", "running", [minutesAgo(6), minutesAgo(5), null], { step: { number: 3, name: "Install dependencies", startedAt: minutesAgo(4) } })] },
  },
  deployments: { askedAt: NOW, more: 0, isCut: false, environments: [environmentOf("github-pages", main(3), 3), environmentOf("release", main(3), 3)] },
  arrivals: {
    "deployment of github-pages": { askedAt: NOW, state: "success", at: minutesAgo(60) },
    "deployment of release": { askedAt: NOW, state: "unrecognized", at: null },
  },
  ...more,
});

async function openGithub(page: Page, given: GithubWorld = world(), { width = 1440, place = "github" }: { width?: number; place?: string } = {}) {
  await page.clock.install({ time: new Date(NOW) });
  await page.setViewportSize({ width, height: 900 });
  await installGitBridge(page, { status: { branch: "main" } });
  await answerRepository(page, {
    changes: [{ ...recordedChanges("nothing changed"), head: main(0) }],
    commits: COMMITS,
    histories: Object.fromEntries([FAILED, PASSED].map((hash) => [hash, [{ ...COMMITS[0]!, hash, shortHash: hash.slice(0, 10) }]])),
    refs: refsWith({ head: { kind: "branch", name: "main", hash: main(0) }, branches: [branchLike("main", main(0), { isCurrent: true }), branchLike("feat/pay", FAILED), branchLike("feat/ship", PASSED)] }),
  });
  const { requests } = await fakeGithub(page, given);
  await openGit(page);
  if (place !== "") await goToPlace(page, place);
  return requests;
}

const branch = (page: Page, name: string) => page.locator(`[data-branch-checks="${name}"] [data-row-index]`);
const mark = (page: Page, hash: string) => page.locator(`[data-testid="git-github-mark"][data-commit="${hash}"]`);
const close = (page: Page) => page.getByTestId("git-commit-close").click();
async function askGithub(page: Page) {
  await page.getByTestId("git-github-ask").click();
  await expect(page.getByTestId("git-github-asked")).toBeVisible();
}

const follow = (page: Page) => page.getByTestId("git-github-follow");

test("once switched on it asks without a press, while Git is in view, and off it asks nothing", async ({ page }) => {
  const requests = await openGithub(page);
  await expect(page.getByTestId("git-github-lead")).toContainText("every few minutes");
  await page.getByTestId("git-github-follow-start").click();
  await expect(follow(page)).toBeChecked();
  await expect(page.getByTestId("git-github-asked")).toBeVisible();
  await expect(page.getByTestId("git-github-reach")).toHaveText(/^github-pages, release/);
  expect(requests).toEqual(["runs", "deployments"]);

  await branch(page, "feat/pay").click();
  await expect(page.getByTestId("git-run-jobs")).toBeVisible();
  const asked = [...requests];
  await page.clock.fastForward("02:00");
  expect(requests, "nothing else was due").toEqual(asked);

  await follow(page).click();
  await expect(follow(page)).not.toBeChecked();
  await page.clock.fastForward("30:00");
  expect(requests).toEqual(asked);
});

test("a switch that was on before asks as Git opens, in whatever place", async ({ page }) => {
  const requests = await openGithub(page, world({ isFollowed: true }), { place: "history" });
  await expect.poll(() => requests).toEqual(["runs", "deployments"]);
});

test("while nothing is due yet it says when, and a press asks sooner; a failure stays with what it is about", async ({ page }) => {
  const given = world({ isFollowed: true, isHeldUp: true, deployments: { kind: "unreachable" } });
  const requests = await openGithub(page, given);
  await expect(page.getByTestId("git-github-lead")).toContainText("Atlas asks at 01:32");
  expect(requests).toEqual([]);
  await page.getByTestId("git-github-ask").click();
  await expect(page.getByTestId("git-github-asked")).toBeVisible();
  await expect(page.getByTestId("git-github-strip")).toHaveCount(0);
  given.isHeldUp = false;
  await page.clock.fastForward("02:00");
  await expect(page.getByTestId("git-github-strip")).toContainText("Atlas asks again within a few minutes");
  await branch(page, "feat/pay").click();
  await expect(page.getByTestId("git-run-jobs")).toBeVisible();
  await expect(page.getByTestId("git-github-strip"), "an answer about a run says nothing of the deployments").toBeVisible();
});

test("a switch that could not be written down stays off and says so", async ({ page }) => {
  const requests = await openGithub(page, world({ keepsSwitch: false }));
  await page.getByTestId("git-github-follow-start").click();
  await expect(page.getByTestId("git-github-not-set")).toContainText("could not be changed");
  expect(requests).toEqual([]);
});

test("asks GitHub on a press alone, and once for each thing", async ({ page }) => {
  const requests = await openGithub(page);
  await expect(page.getByTestId("git-github-lead")).toContainText(REPOSITORY);
  await expect(page.getByTestId("git-github-mark").first()).toHaveAttribute("data-state", "unknown");
  for (const place of ["changes", "history", "github"]) await goToPlace(page, place);
  await page.clock.fastForward(10 * 60_000);
  await page.getByTestId("app-nav-rail-item-library").click();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("git-github-ask")).toBeVisible();
  expect(requests).toEqual([]);

  await askGithub(page);
  expect(requests).toEqual(["runs"]);
  await expect(page.getByTestId("git-github-told")).toContainText("1 Failed, 1 Running");

  await branch(page, "feat/pay").click();
  await expect(page.getByTestId("git-job").first()).toContainText("Failed at step 7 of 12");
  await expect(page.getByTestId("git-job").first()).toContainText("pnpm checks:changed");
  expect(requests).toEqual(["runs", `run ${failing.id}`]);
  await close(page);
  await branch(page, "feat/pay").click();
  await expect(page.getByTestId("git-job").first()).toBeVisible();
  await branch(page, "feat/ship").click();
  await expect(page.getByTestId("git-run")).toHaveAttribute("data-state", "passed");
  expect(requests).toHaveLength(2);

  await page.getByTestId("git-github-ask-deployments").click();
  await expect(page.getByTestId("git-github-reach")).toHaveText(/^github-pages, release/);
  expect(requests).toHaveLength(3);
  await mark(page, main(3)).click();
  await expect(page.getByTestId("git-commit-environment").first()).toContainText("Sent to github-pages");
  await page.getByTestId("git-github-ask-arrival").click();
  await expect(page.getByTestId("git-commit-environment").first()).toContainText("Deployed");
  // A word of GitHub that Atlas does not know is never read as deployed.
  await expect(page.getByTestId("git-commit-environment").last()).not.toContainText("Deployed");
  expect(requests.slice(3)).toEqual(["deployment of github-pages", "deployment of release"]);

  await page.getByTestId("app-nav-rail-item-library").click();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("git-github-asked")).toBeVisible();
  expect(requests).toHaveLength(5);
});

test("tells no run, not known and a word it does not know apart, and keeps a fork out of the line", async ({ page }) => {
  const given = world();
  const strange = runOf("Checks", "unrecognized", minutesAgo(30), minutesAgo(29), { githubWord: "startled" });
  const runs = runsOf(
    { [main(1)]: [strange], [FORK]: [runOf("Checks", "failed", minutesAgo(9), minutesAgo(8))] },
    [branchOf("main", "failed", FORK, minutesAgo(9), { owner: "stranger", onThisComputer: false, title: null }), branchOf("feat/ship", "unknown", PASSED, minutesAgo(600), { workflows: [] })],
    { oldestRunAt: COMMITS[8]!.isoTime, withoutRun: [main(2)] },
  );
  await openGithub(page, { ...given, runs });
  await askGithub(page);
  await expect(mark(page, main(1))).toHaveAccessibleName(/startled/);
  await expect(mark(page, main(1))).toHaveAttribute("data-state", "none");
  await expect(mark(page, main(2))).toHaveAccessibleName(/No run/);
  for (const hash of [main(0), main(3), main(12)]) {
    await expect(mark(page, hash)).toHaveAttribute("data-state", "unknown");
    await expect(mark(page, hash)).toHaveAccessibleName(/Not known/);
  }
  await expect(page.locator('[data-testid="git-github-mark"][data-state="failed"]')).toHaveCount(0);

  await expect(branch(page, "feat/ship")).toHaveAccessibleName(/Not known/);
  await expect(page.locator('[data-branch-checks="feat/ship"]')).not.toContainText("passed");

  await branch(page, "stranger:main").click();
  await expect(page.getByTestId("git-commit-elsewhere")).toContainText("This commit is not on this computer");
  await expect(page.getByTestId("git-run")).toHaveAttribute("data-state", "failed");
});

const reach = (page: Page, name: string) => page.getByTestId("git-github-reach").filter({ hasText: name });
const notDeployed = (page: Page) => page.getByTestId("git-github-not-deployed");

test("says how far each environment is on the one axis of the commits, at every width", async ({ page }) => {
  const long = "production-of-the-orders-in-the-far-north";
  const environments = [environmentOf("github-pages", main(3), 3), environmentOf(long, main(0), 0), environmentOf("release", hashOf("e"), 120)];
  await openGithub(page, world({ deployments: { askedAt: NOW, more: 2, isCut: false, environments } }));
  await askGithub(page);
  await page.getByTestId("git-github-ask-deployments").click();
  await expect(page.getByTestId("git-github-reach")).toHaveText([/^release/, /^github-pages/, /^production/]);
  await expect(reach(page, "release")).toContainText("120 commits not deployed yet");
  await expect(reach(page, "release").locator("[data-tick]"), "older than the line, so no place on it").toHaveCount(0);
  await expect(reach(page, long)).toContainText("Newest commit deployed");
  await expect(reach(page, long).getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("git-github-line")).toContainText("2 more environments on GitHub");

  for (const width of [1040, 1440, 1728, 2400]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(async () => {
      const { line, reached, last, tick, gap, scrolls } = await page.getByTestId("git-github-line").evaluate((section) => {
        const box = (element: Element) => element.getBoundingClientRect().toJSON() as DOMRect;
        const marks = [...section.querySelectorAll('[data-testid="git-github-mark"]')];
        const pages = [...section.querySelectorAll('[data-testid="git-github-reach"]')].find((each) => each.textContent?.includes("github-pages"))!;
        return { line: box(section), reached: box(marks.at(-4)!), last: box(marks.at(-1)!), tick: box(pages.querySelector("[data-tick]")!), gap: box(pages.querySelector("button")!), scrolls: section.scrollWidth > section.clientWidth };
      });
      const middle = ({ left, width: wide }: DOMRect) => left + wide / 2;
      expect(Math.abs(middle(tick) - middle(reached))).toBeLessThan(1.5);
      expect(gap.left).toBeGreaterThan(middle(tick));
      expect(gap.right).toBeGreaterThan(middle(last));
      expect(gap.right).toBeLessThan(line.right);
      expect(scrolls).toBe(false);
    }).toPass();
  }
});

test("a press shows exactly the commits an environment lacks, and asks GitHub nothing", async ({ page }) => {
  const environments = [environmentOf("github-pages", main(3), 3), environmentOf("release", main(9), 9), environmentOf("staging", main(9), 9, { arrival: { askedAt: NOW, state: "failure", at: NOW } })];
  const requests = await openGithub(page, world({ isFollowed: true, deployments: { askedAt: NOW, more: 0, isCut: false, environments } }));
  await expect(page.getByTestId("git-github-newest")).toContainText("CI is running on the newest commit");
  await expect(reach(page, "staging"), "a deployment that failed stands apart").toContainText("Deployment failed");
  const rows = notDeployed(page).getByTestId("git-commit-row");
  const shown = () => rows.evaluateAll((all) => all.map((row) => row.getAttribute("data-commit")));
  const first = (count: number) => COMMITS.slice(0, count).map(({ hash }) => hash);
  await expect(notDeployed(page).getByRole("heading"), "the one that lacks most is open at arrival").toHaveText("9 commits not deployed to release yet");
  await expect.poll(shown).toEqual(first(9));
  const asked = [...requests];

  const press = (name: string) => reach(page, name).getByTestId("git-github-lacks");
  await press("github-pages").click();
  await expect(press("release")).toHaveAttribute("aria-expanded", "false");
  await expect(notDeployed(page).getByRole("heading")).toHaveText("3 commits not deployed to github-pages yet");
  await expect.poll(shown).toEqual(first(3));
  await rows.nth(1).locator("[data-row-index]").click();
  await expect(page.getByTestId("git-commit-heading")).toContainText("step 1");
  await expect(rows).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(rows.nth(1).locator("[data-row-index]")).toBeFocused();

  await press("github-pages").click();
  await expect(notDeployed(page)).toHaveCount(0);
  await goToPlace(page, "history");
  await goToPlace(page, "github");
  await expect(press("github-pages")).toHaveAttribute("aria-expanded", "false");
  await expect(notDeployed(page), "folded stays folded").toHaveCount(0);
  expect(requests).toEqual(asked);
});

test("lists the branches by the time of their run under their days, without the default one", async ({ page }) => {
  const branches = [branchOf("feat/old", "failed", FAILED, minutesAgo(3_000), { newerHere: 2 }), branchOf("main", "running", main(0), minutesAgo(6)), branchOf("feat/new", "passed", PASSED, minutesAgo(20))];
  await openGithub(page, world({ runs: runsOf({}, branches) }));
  await askGithub(page);
  const list = page.getByTestId("git-github-branches");
  await expect(list.locator("> li")).toHaveText([/^\d\d:\d\dfeat\/new/, /^(Yesterday|December \d+)$/, /feat\/old.*Failed.*2 newer commits here were not checked/]);
});

test("each refusal has its own words, the answer before it stays, and nothing is asked again by itself", async ({ page }) => {
  const given = world({ runs: { kind: "not-found" } });
  const requests = await openGithub(page, given);
  const ask = page.getByTestId("git-github-ask");
  await ask.click();
  await expect(page.getByRole("alert")).toContainText(`GitHub shows no public repository ${REPOSITORY}`);
  await expect(page.getByRole("link", { name: "Open on GitHub" })).toHaveAttribute("href", `https://github.com/${REPOSITORY}`);
  for (const kind of ["unreachable", "unreadable"] as const) {
    given.runs = { kind };
    await ask.click();
    await expect(page.getByRole("alert")).toContainText("Could not reach GitHub");
  }
  given.runs = world().runs;
  await askGithub(page);
  await expect(page.getByRole("alert")).toHaveCount(0);

  given.runs = { kind: "limited", resetsAt: "2026-12-30T01:47:00+09:00" };
  await ask.click();
  await expect(page.getByTestId("git-github-asked")).toContainText("you can ask again at 01:47");
  await expect(ask).toBeDisabled();
  await expect(branch(page, "feat/pay")).toBeVisible();
  await branch(page, "feat/pay").click();
  await expect(page.getByTestId("git-run").first()).toContainText("GitHub answers again at 01:47");
  expect(requests).toHaveLength(5);
  await page.clock.fastForward(17 * 60_000);
  await expect(ask).toBeEnabled();
  await expect(page.getByTestId("git-github-asked")).toHaveText("GitHub's answer from 01:31");
  expect(requests).toHaveLength(5);
});

test("another host has no line in the sidebar, and its address says why", async ({ page }) => {
  await openGithub(page, world({ origin: { kind: "other", host: "gitlab.com" }, line: null }), { place: "history" });
  await expect(sideRow(page, "github")).toHaveCount(0);
  await page.goto("/en/git/?tab=github");
  await expect(page.getByTestId("git-github-lead")).toContainText("origin is at gitlab.com");
  await expect(page.getByTestId("git-github-ask")).toHaveCount(0);
});

test("a run that goes on stands still, and the answer moves nothing", async ({ page }) => {
  await openGithub(page, world());
  const boxes = () => page.evaluate(() => ['[data-testid="git-github"] header', '[data-testid="git-github-newest"]', '[data-mark-index="0"]'].map((selector) => {
    const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
    return [x, y, width, height];
  }));
  const before = await boxes();
  await askGithub(page);
  expect(await boxes()).toEqual(before);

  await mark(page, main(0)).click();
  await page.getByTestId("git-run-ask").click();
  await expect(page.getByTestId("git-run-seen")).toHaveText("As of 01:31");
  const pane = page.getByTestId("git-commit-github");
  const isStill = () => page.getByTestId("git-github").evaluate((section) => section.getAnimations({ subtree: true }).every(({ playState }) => playState === "finished"));
  await expect.poll(isStill).toBe(true);
  await page.mouse.move(2, 890);
  const first = await pane.screenshot();
  await page.clock.fastForward(30_000);
  expect((await pane.screenshot()).equals(first)).toBe(true);
});

test("forty branches, fourteen jobs and a step of three hundred letters keep their lines", async ({ page }) => {
  const DAY = 26 * 60;
  const run = runOf("Checks", "failed", minutesAgo(DAY), minutesAgo(0));
  const jobs = [
    jobOf("Longest", "failed", [minutesAgo(DAY), minutesAgo(DAY), minutesAgo(0)], { step: { number: 2, name: `Run ${"x".repeat(300)}`, startedAt: minutesAgo(30) } }),
    jobOf("Shortest", "cancelled", [minutesAgo(2), minutesAgo(2), minutesAgo(2)]),
    ...Array.from({ length: 12 }, (_, index) => jobOf(`Part ${index} ${"of a long name ".repeat(6)}`, "passed", [minutesAgo(30), minutesAgo(20), minutesAgo(10)])),
  ];
  const branches = Array.from({ length: 40 }, (_, index) => branchOf(`feat/part-${index}-${"of-a-long-name-".repeat(5)}`, index < 20 ? "failed" : "passed", index === 0 ? FAILED : hashOf("9", index), minutesAgo(index), { title: "a title without an end ".repeat(12), workflows: ["Checks", "Browser suite", "Release"], passed: index < 20 ? 0 : 1 }));
  await openGithub(page, world({ runs: runsOf({ [FAILED]: [run] }, branches), jobs: { [run.id]: { askedAt: NOW, startedAt: minutesAgo(DAY), endedAt: minutesAgo(0), jobsTotal: 14, jobs } } }), { width: 1040 });
  await askGithub(page);
  const rows = page.getByTestId("git-github-branch");
  await expect(rows).toHaveCount(25);
  await page.getByRole("button", { name: "Show 15 more branches that passed" }).click();
  await expect(rows).toHaveCount(40);
  expect(await rows.evaluateAll((all) => [...new Set(all.map((row) => row.getBoundingClientRect().height))])).toEqual([28]);

  await rows.first().locator("[data-row-index]").click();
  await expect(page.getByTestId("git-run-others")).toHaveText("12 jobs passed, 1 cancelled");
  const job = page.getByTestId("git-job");
  await expect(job).toHaveCount(1);
  await expect(job).toContainText("Failed at step 2 of 12");
  await expect(job.locator("[data-step]")).toHaveCount(12);
  await expect(job.locator('[data-step="now"]')).toHaveCount(1);
  const { height, scrolls } = await page.getByTestId("git-run-jobs").evaluate((box) => ({ height: box.querySelector('[data-testid="git-job"] > p')!.getBoundingClientRect().height, scrolls: box.scrollWidth > box.clientWidth }));
  expect(height).toBe(28);
  expect(scrolls).toBe(false);
});

test("an opened commit says first what failed or goes on, folds what passed, and asks nothing until a press", async ({ page }) => {
  const late = runOf("Nightly", "failed", minutesAgo(40), minutesAgo(9));
  const going = runOf("Browser suite", "running", minutesAgo(6));
  const passed = ["Checks", "Links", "Map"].map((name) => runOf(name, "passed", minutesAgo(30), minutesAgo(20)));
  const jobs = [jobOf("Part 1", "running", [minutesAgo(6), minutesAgo(6), null], { step: { number: 31, name: "Run tests", startedAt: minutesAgo(1) }, steps: 40 }), jobOf("Part 2", "passed", [minutesAgo(6), minutesAgo(6), minutesAgo(2)])];
  const requests = await openGithub(page, world({ runs: runsOf({ [main(0)]: [late, going, ...passed] }, []), jobs: { [going.id]: { askedAt: NOW, startedAt: minutesAgo(6), endedAt: null, jobsTotal: 2, jobs } } }));
  await askGithub(page);
  await mark(page, main(0)).click();
  const runs = page.getByTestId("git-run");
  await expect(page.getByTestId("git-commit-github").getByRole("heading", { name: "5 CI runs" })).toBeVisible();
  await expect(page.getByTestId("git-runs-checked")).toHaveText("Checked just now");
  await expect(runs).toHaveText([/^NightlyFailed.*Read the log on GitHub/, /^Browser suiteRunning6m so far/]);
  for (const index of [0, 1]) await expect(runs.nth(index).getByTestId("git-run-fold")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("git-runs-passed")).toHaveAccessibleName("3 passed, Checks, Links, Map");
  await close(page);
  await mark(page, main(0)).click();
  await expect(runs).toHaveCount(2);
  expect(requests, "opening a commit asks nothing").toEqual(["runs"]);

  await runs.nth(1).getByTestId("git-run-ask").click();
  await expect(runs.nth(1).getByTestId("git-job")).toContainText("At step 31 of 40, Run tests");
  await expect(page.getByTestId("git-job-steps"), "forty parts are too thin to tell apart").toHaveCount(0);
  await expect(page.getByTestId("git-run-others")).toHaveText("1 job passed");
  await page.getByTestId("git-runs-passed").click();
  await expect(runs).toHaveCount(5);
  await expect(runs.nth(2).getByTestId("git-run-fold")).toHaveAttribute("aria-expanded", "false");
  expect(requests).toEqual(["runs", `run ${going.id}`]);
});

test("History says what CI said on the line in place of the dot, and the environments before the sentence, in both of its lists", async ({ page }) => {
  await openGithub(page);
  await askGithub(page);
  await page.getByTestId("git-github-ask-deployments").click();
  await expect(page.getByTestId("git-github-reach")).toHaveText(/^github-pages, release/);
  await goToPlace(page, "history");
  const states = page.getByTestId("git-lanes").locator("[data-state]");
  const row = (hash: string) => page.locator(`[data-testid="git-commit-row"][data-commit="${hash}"]`);
  await expect(states).toHaveCount(2);
  expect(await states.evaluateAll((marks) => marks.map((one) => one.getAttribute("data-state")))).toEqual(["running", "passed"]);
  const middle = (box: { y: number; height: number } | null) => box!.y + box!.height / 2;
  expect(middle(await states.first().boundingBox())).toBeCloseTo(middle(await row(main(0)).boundingBox()), 0);
  await expect(row(main(0))).toContainText("Running");
  const names = row(main(3)).getByTestId("git-row-names");
  await expect(names).toContainText("github-pages");
  const [before, sentence] = [(await names.boundingBox())!, (await row(main(3)).locator("[data-sentence]").boundingBox())!];
  expect(before.x + before.width).toBeLessThanOrEqual(sentence.x);

  await sideRow(page, "branch:feat/ship").click();
  await expect(row(PASSED)).toBeVisible();
  await expect(states).toHaveCount(1);
});

test("the keyboard alone goes from the sidebar to a step that failed and back, and every state has its shape", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await openGithub(page, world(), { place: "history" });
  await sideRow(page, "github").focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("git-github-ask").focus();
  await page.keyboard.press("Enter");
  await expect(branch(page, "feat/pay")).toBeVisible();
  const shapes = await page.getByTestId("git-github-branch").evaluateAll((rows) => rows.map((row) => row.querySelector("svg")!.innerHTML));
  expect(new Set(shapes).size).toBe(2);

  await branch(page, "feat/pay").focus();
  await page.keyboard.press("ArrowDown");
  await expect(branch(page, "feat/ship")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("git-job").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("git-commit-github")).toHaveCount(0);
  await expect(branch(page, "feat/pay")).toBeFocused();

  const newest = mark(page, main(0));
  await newest.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(mark(page, main(1))).toBeFocused();
  await page.keyboard.press("End");
  await expect(newest).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("git-run")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(newest).toBeFocused();
});

test("the account at the end of the bar says whose name commits carry, and changes it", async ({ page }) => {
  await openGithub(page, world(), { place: "" });
  await page.getByTestId("git-account-press").click();
  const panel = page.getByTestId("git-account-panel");
  await expect(panel.getByTestId("git-account-author")).toContainText("You me@x.example");
  await panel.getByTestId("git-account-change").click();
  await expect(panel.getByTestId("git-name-name")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel.getByTestId("git-account-change")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
});
