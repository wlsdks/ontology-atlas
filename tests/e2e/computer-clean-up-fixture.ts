import type { Page } from "@playwright/test";

import type { BuildOutputRead, CleanupItem, CleanupPlan, KeptReason, WhyOutputStays, WorktreeOnDisk } from "../../src/shared/contract/work-status";

import { mainRow, openWorkStatus, REPO_ROOT, row, type CleanUpFake, type OpenOptions, type Row } from "./work-status-bridge";

const GB = 1_000_000_000;

interface Sample {
  branch: string;
  heldGb: number;
  cacheGb?: number;
  stayingGb?: number;
  nodeModulesGb?: number;
  outputStays?: WhyOutputStays;
  /** `null`: it is merged and goes. */
  reason: KeptReason | null;
  path?: string;
}

const MAIN: Sample = { branch: "main", heldGb: 21.4, cacheGb: 12.3, nodeModulesGb: 4.1, reason: { kind: "main" } };
const TASK = { kind: "task" } as const;

/** Two merged worktrees and branches without one, four whose build cache can go, and five that stay. */
export const MUCH: Sample[] = [
  MAIN,
  { branch: "feat/checkout", heldGb: 24.2, cacheGb: 19.5, nodeModulesGb: 3, reason: null },
  { branch: "fix/cart-total", heldGb: 9.6, cacheGb: 6.1, nodeModulesGb: 2.4, reason: null },
  { branch: "feat/search", heldGb: 47, cacheGb: 42.1, nodeModulesGb: 3.2, reason: TASK, path: "/Users/probe/worktrees/storefront/search" },
  { branch: "feat/invoices", heldGb: 39, cacheGb: 17.2, stayingGb: 12, nodeModulesGb: 5, reason: { kind: "uncommitted" } },
  { branch: "feat/gift-cards", heldGb: 26.4, stayingGb: 21, nodeModulesGb: 3.2, outputStays: "in-use", reason: { kind: "agent" } },
  { branch: "docs/api", heldGb: 0.4, reason: { kind: "not-seen-in-base" } },
  { branch: "fix/address-form-autocomplete", heldGb: 1.2, reason: { kind: "uncommitted" } },
  { branch: "feat/reviews", heldGb: 12.7, stayingGb: 9.2, nodeModulesGb: 2.4, outputStays: "just-used", reason: { kind: "not-seen-in-base" } },
  { branch: "spike/recommendations", heldGb: 0.8, reason: TASK, path: "/Users/probe/worktrees/storefront/recommendations" },
];
/** Nothing is merged. */
export const CACHE_ONLY = MUCH.filter(({ reason }) => reason !== null);
/** Nothing can go. */
export const KEPT_ONLY = CACHE_ONLY.map(({ cacheGb: _, ...sample }) => sample);

/** Four other repositories, two with 1 GB or more. */
export const OTHERS: NonNullable<CleanUpFake["others"]> = [
  { path: "/Users/probe/dev/shop-api", cacheBytes: 41.2 * GB }, { path: "/Users/probe/dev/atlas-site", cacheBytes: 18.6 * GB }, { path: "/Users/probe/work/field-app", cacheBytes: 0.4 * GB }, { path: "/Users/probe/dev/notes", cacheBytes: 0 },
];

const idOf = ({ branch }: Sample) => (branch === "main" ? "main" : row(branch).id);
const item = (branch: string, worktree: string | null): CleanupItem => ({
  key: `branch:${branch}`, branch, sha: "0123456789abcdef", worktree, place: worktree && `.claude/worktrees/${worktree}`, lastCommitAt: new Date(Date.now() - 26 * 3_600_000).toISOString(), isWithoutWork: false,
});

export const rowsOf = (samples: readonly Sample[]): Row[] => samples.map((sample) => sample.branch === "main" ? mainRow() : row(sample.branch, { path: sample.path ?? `${REPO_ROOT}/.claude/worktrees/${idOf(sample)}`, standing: sample.reason ? "ahead" : "merged" }));

export const planOf = (samples: readonly Sample[], branches: readonly string[] = []): CleanupPlan => ({
  stopId: "stop", baseBranch: "main", fetch: "not-fetched", fetchedAt: null,
  remove: [...samples.filter(({ reason }) => reason === null).map((sample) => item(sample.branch, idOf(sample))), ...branches.map((branch) => item(branch, null))],
  kept: samples.flatMap((sample) => sample.reason ? [{ item: sample.branch === "main" ? { ...item("main", "repo"), key: "listed:0" } : item(sample.branch, idOf(sample)), reason: sample.reason }] : []),
});

const onDisk = (sample: Sample): WorktreeOnDisk => ({ worktreeId: idOf(sample), heldBytes: sample.heldGb * GB, nodeModulesBytes: (sample.nodeModulesGb ?? 0) * GB, wholeProfileBytes: (sample.cacheGb ?? 0) * GB, stayingOutputBytes: (sample.stayingGb ?? 0) * GB, outputStays: sample.outputStays ?? null });

/** What the disk answers; without `isRead` it is still measured. */
export const diskOf = (samples: readonly Sample[], isRead = true): BuildOutputRead => ({
  kind: "offered", diskBytes: 994.6 * GB, freeBytes: 318.2 * GB, isLow: false, isMeasuring: !isRead, counted: [], clearing: null, lastClear: null,
  rule: { keepsFree: null, choices: ["gb100", "gb200", "gb300"], checkedAt: null, isRunningOut: false, hasFailed: false },
  figure: !isRead ? null : { incrementalBytes: 0, wholeProfileBytes: samples.reduce((sum, { cacheGb = 0 }) => sum + cacheGb * GB, 0), hasOutput: true, worktrees: samples.map(onDisk), readAt: new Date().toISOString(), readingId: "shown" },
});

/** What the disk answers while each of `samples` is counted as far as `share` of what it holds. */
export const countedOf = (samples: readonly Sample[], share: number): BuildOutputRead => ({
  ...diskOf(samples, false), counted: samples.map((sample) => ({ worktreeId: idOf(sample), heldBytes: sample.heldGb * share * GB, isWhole: share === 1 })),
} as BuildOutputRead);

const clearOf = (samples: readonly Sample[]) => {
  const cached = samples.filter(({ cacheGb, reason }) => cacheGb !== undefined && reason !== null);
  return { removedBytes: samples.filter(({ reason }) => reason === null).map(({ heldGb }) => heldGb * GB), worktreeIds: cached.map(idOf), bytes: cached.map(({ cacheGb }) => cacheGb! * GB) };
};

/** Opens the view on these worktrees, by its tab. */
export async function openCleanUp(page: Page, samples: readonly Sample[], { branches = [], cleanUp = {}, isRead = true, ...options }: Omit<OpenOptions, "cleanUp"> & { branches?: readonly string[]; cleanUp?: Partial<CleanUpFake>; isRead?: boolean } = {}) {
  const plan = planOf(samples, branches);
  await openWorkStatus(page, rowsOf(samples), {}, { view: "resources", buildOutput: diskOf(samples, isRead), cleanUp: { plan, ...clearOf(samples), ...cleanUp }, ...options });
  await page.getByTestId("monitor-see-all").click();
  await page.getByTestId("computer-views").getByRole("tab").last().click();
  await page.getByTestId("computer-clean-up").waitFor();
}
