import type { Page } from "@playwright/test";

import { changesOf, fileOf, requestOf } from "../../helpers/agent-changes";
import { hashAt, treeCommit, treeWith, twigAt } from "../../helpers/branch-tree";
import { branchLike, refsWith } from "../../helpers/repository-refs";
import { fakeOperations } from "../fake-operations";
import { installGitBridge, openGit } from "./git-bridge";
import { branchOf, fakeGithub, lineOf, NOW, runOf, runsOf } from "./github-answers";
import { answerRepository, changesWith, manyRows, recordedChanges } from "./repository-answers";

const DAY_MS = 86_400_000;
const daysAgo = (days: number, minutes = 10) => new Date(Date.parse(NOW) - days * DAY_MS - minutes * 60_000).toISOString();

/** Two commits of today with a branch of nine days before between them, then older ones, some of other people. */
const COMMITS = [
  treeCommit(1, { isoTime: daysAgo(0, 5), subject: "feat(cart): mark the cart line" }),
  treeCommit(2, { isoTime: daysAgo(0, 9), subject: "fix: round", author: "Yusuke Wada" }),
  treeCommit(3, { isoTime: daysAgo(1), subject: "fix(server-timing): send one header for each of the many metrics that a slow answer measures, in the order they began", author: "hono-kun[bot]" }),
  treeCommit(4, { isoTime: daysAgo(1, 30), subject: "docs: say how a card is paid" }),
  treeCommit(5, { isoTime: daysAgo(3), subject: "chore(deps): update the build", author: "A person with a name far too long for any column of a list" }),
  ...Array.from({ length: 30 }, (_, at) => treeCommit(6 + at, { isoTime: daysAgo(4, 10 + at), author: at % 3 === 0 ? "Me" : "hono-kun[bot]" })),
];
const BRANCH = treeCommit(90, { isoTime: daysAgo(9), subject: "test(cart): round a refund" });

export interface PlacesWorld {
  locale?: string;
  width?: number;
  /** Changed files. */
  files?: number;
  waiting?: number;
  failed?: number;
  /** The two places a repository has only at times: an agent's changes and the folder's documents. */
  hasAllPlaces?: boolean;
  /** The app's right panel stands beside Git, which folds its sidebar in a window of 1512. */
  isPanelOpen?: boolean;
}

/** Git of a repository on GitHub, whose folder holds no documents, so its places are Changes, History and GitHub. */
export async function openPlaces(page: Page, { locale = "en", width = 1512, files = 1, waiting = 1, failed = 1, hasAllPlaces = false, isPanelOpen = true }: PlacesWorld = {}): Promise<void> {
  const head = hashAt(1);
  await page.clock.install({ time: new Date(NOW) });
  await page.setViewportSize({ width, height: 948 });
  await installGitBridge(page, { status: { branch: "main", ahead: 0, behind: 0 } }, { replaceFixture: !hasAllPlaces });
  await answerRepository(page, {
    changes: [files === 0 ? { ...recordedChanges("nothing changed"), head } : { ...changesWith(manyRows(files)), head }],
    commits: COMMITS,
    ownName: "Me",
    refs: refsWith({ head: { kind: "branch", name: "main", hash: head }, branches: [branchLike("main", head, { isCurrent: true }), branchLike("fix/refund-rounding", hashAt(90))] }),
    tree: () => treeWith({ checkedOut: "main", trunk: COMMITS.map(({ hash }) => Number(hash)), commits: [...COMMITS, BRANCH], places: [[{ kind: "trunk", hash: hashAt(2) }, [twigAt("fix/refund-rounding", 90)]]] }),
  });
  const branches = [
    ...Array.from({ length: waiting }, (_, at) => branchOf(`feat/waits-${at}`, "waiting", hashAt(200 + at), daysAgo(1, at))),
    ...Array.from({ length: failed }, (_, at) => branchOf(`feat/failed-${at}`, "failed", hashAt(300 + at), daysAgo(1, 20 + at))),
    branchOf("feat/ship", "passed", hashAt(90), daysAgo(1, 50)),
  ];
  await fakeGithub(page, { line: lineOf(COMMITS), isFollowed: true, runs: runsOf({ [head]: [runOf("Checks", "passed", daysAgo(0, 4), daysAgo(0, 2))] }, branches, { oldestRunAt: COMMITS[8]!.isoTime }) });
  if (hasAllPlaces) await fakeOperations(page, { agent_changes: () => changesOf([requestOf("first", { files: [fileOf("src/price.ts")] })]) });
  await openGit(page, locale);
  if (!isPanelOpen) return;
  await page.getByTestId("moru").click();
  await page.getByTestId("git-side").waitFor({ state: "detached" });
}
