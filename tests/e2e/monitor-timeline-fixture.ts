import { expect, type Page } from "@playwright/test";

import type { LoadRead, StepTrailRead, ToolUseStep, TrailStep } from "../../src/shared/lib/work-status/tauri-work-status";

import { FIVE, monitorWorld, type SampleSession } from "./monitor-sessions-fixture";
import { openWorkStatus, setHidden, setLoad, setTrail, type OpenOptions } from "./work-status-bridge";

/** Fifteen invented minutes of a computer with 18 cores and 64 GB, on the page's own paused clock. */

const GB = 1024 ** 3;
export const SAMPLE_S = 5;
/** 09:33:18 in the browser's time zone, which the specs leave at the machine's: only whole minutes are asserted against it. */
export const END_MS = new Date(2026, 11, 22, 9, 33, 18).getTime();

/** Cores by seconds before the end, for sessions 1 to 5 and the programs outside them; straight between the points. */
type Points = readonly (readonly [agoS: number, cores: number])[];
const at = (points: Points, agoS: number): number => {
  const after = points.findIndex(([ago]) => ago <= agoS);
  if (after === -1) return points.at(-1)![1];
  if (after === 0) return points[0]![1];
  const [fromAgo, from] = points[after - 1]!;
  const [toAgo, to] = points[after]!;
  return from + ((to - from) * (fromAgo - agoS)) / (fromAgo - toAgo);
};
/** The same small unevenness at every run, between 0 and 1. */
const uneven = (seed: number) => (Math.sin(seed * 12.9898) * 43758.5453) % 1 * 0.5 + 0.5;

const BUSY: readonly Points[] = [
  [[900, 0.1], [650, 0.1], [645, 3], [640, 0.1], [500, 0.1], [490, 3.6], [485, 0.2], [470, 0.2], [450, 5.4], [435, 6.5], [420, 4.8], [410, 6.9], [395, 1.6], [370, 4.7], [350, 0.9], [330, 2.8], [320, 0.1], [240, 0.1], [228, 5.6], [222, 0.1], [160, 0.1], [140, 7.6], [130, 0.2], [120, 2.5], [115, 0], [90, 0.1], [80, 4.4], [70, 7.3], [60, 5.6], [40, 5.5], [25, 3], [10, 7.7], [5, 7.7], [0, 6.8]],
  [[900, 0], [620, 0.1], [615, 1.7], [610, 0], [520, 0.4], [500, 0.1], [490, 6.4], [485, 5.7], [470, 5.2], [450, 6.6], [435, 6.8], [420, 7], [405, 5.2], [395, 1.1], [385, 5.6], [370, 4.2], [350, 0.8], [330, 1.2], [300, 3.4], [270, 0.7], [250, 4.9], [230, 0.8], [210, 0.6], [180, 1.1], [170, 7], [160, 0.3], [145, 0.6], [120, 6.8], [100, 7.2], [90, 0.4], [75, 6.2], [60, 4], [40, 4.6], [25, 3.1], [10, 7.8], [5, 7.8], [0, 7.2]],
  [[900, 0], [690, 0], [685, 0.6], [680, 0], [0, 0]],
  [[900, 0], [780, 0], [750, 0.5], [690, 0], [670, 0.4], [580, 0.4], [540, 0.1], [530, 0.4], [500, 0], [0, 0]],
  [[900, 0], [0, 0]],
];
const OUTSIDE: Points = [[900, 1.8], [870, 1.6], [860, 0.8], [600, 0.9], [570, 2.4], [550, 1], [480, 1], [430, 1.8], [390, 1], [330, 1.4], [200, 1.1], [90, 1.2], [60, 1], [10, 0.9], [5, 0.7], [0, 0.4]];
const MEMORY: readonly Points[] = [
  [[900, 0.8], [480, 0.9], [400, 1.6], [300, 1], [140, 1.4], [40, 3.6], [0, 2.3]],
  [[900, 0.8], [490, 1.2], [430, 3.4], [350, 1.8], [100, 2.2], [40, 4.2], [0, 3.8]],
  [[900, 0.7], [0, 0.7]],
  [[900, 1], [500, 0.9], [0, 0.8]],
  [[900, 0.7], [0, 0.7]],
];
const OUTSIDE_MEMORY: Points = [[900, 24.5], [500, 25.5], [430, 27], [350, 25], [120, 25.5], [40, 28], [0, 26.1]];

/** What a session's cores and memory are of: they add up to them, as in one reading of a Mac. */
const KINDS = [["rust", 6, 0.62, 0.5], ["node", 11, 0.31, 0.3], ["agent", 1, 0.05, 0.17], ["git", 2, 0.02, 0.03]] as const;
const kindsOf = (cpuCores: number, memoryBytes: number) => KINDS.map(([tool, count, ofCores, ofMemory]) => ({ tool, count, cpuCores: cpuCores * ofCores, memoryBytes: memoryBytes * ofMemory }));

export function loadAt(agoS: number, samples: readonly SampleSession[] = FIVE): LoadRead {
  const cores = samples.map((_, index) => {
    const steady = at(BUSY[index] ?? [[900, 0]], agoS);
    return steady < 0.3 ? steady : steady * (0.9 + 0.1 * uneven(agoS + index * 7)) * (agoS <= 10 ? 1 / (0.9 + 0.1 * uneven(agoS + index * 7)) : 1);
  });
  const memory = samples.map((_, index) => at(MEMORY[index] ?? [[900, 0.7]], agoS));
  const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
  return {
    status: "read",
    sessions: Object.fromEntries(samples.map(({ pid }, index) => [String(pid), { cpuCores: cores[index]!, memoryBytes: memory[index]! * GB, commands: [], groups: kindsOf(cores[index]!, memory[index]! * GB) }])),
    mac: { cpuCores: sum(cores) + at(OUTSIDE, agoS), coreCount: 18, memoryUsedBytes: (sum(memory) + at(OUTSIDE_MEMORY, agoS)) * GB, memoryTotalBytes: 64 * GB, pressure: "normal", gpuPercent: 12, loadAverage1: null },
    ports: [],
    outsidePrograms: null, weights: [],
  };
}
export const failedLoad: LoadRead = { status: "failed", sessions: {}, mac: null, ports: null, outsidePrograms: null, weights: [] };

/** Real time the page may take to open: the clock runs on until it is paused, and is never turned back. */
const OPENS_WITHIN_MS = 30_000;

const usesOf = (index: number, endMs: number): ToolUseStep[] =>
  Array.from({ length: 45 }, (_, bin) => ({ atMs: Math.floor(endMs / 20_000) * 20_000 - (44 - bin) * 20_000, count: index > 3 ? 0 : Math.round(uneven(bin * 3 + index * 11) * (bin === 15 ? [2, 34, 22, 3][index]! : bin < 10 ? 11 : 6)) })).filter(({ count }) => count > 0);

type Command = readonly [index: number, fromAgoS: number, toAgoS: number | null, line: string, kind: TrailStep["line"]["kind"], failed?: boolean, tool?: string];
/** As a session's file tells them: the tool, and its one target as one word. */
const fileStep = (index: number, agoS: number, tool: "Read" | "Edit" | "Write" | "Grep", target: string): Command => [index, agoS, agoS, target, null, false, tool];
const COMMANDS: readonly Command[] = [
  [1, 516, 130, "pnpm checks:changed -- --run --slice --keep-going", "test"],
  [0, 465, 303, "cargo test -q --lib walk::", "test"],
  [1, 427, 294, "npx vitest run src/widgets/walk/first-step.test.ts", "test"],
  [1, 91, null, "pnpm checks:changed -- --run --slice --keep-going", "test"],
  [0, 500, 499, "pnpm ui:look --help", null, true],
  [0, 190, 189, "pnpm vitest run src/widgets/walk", "test", true],
  [0, 98, 94, "pnpm vitest run src/widgets/walk/steps", "test", true],
  [0, 86, null, "pnpm messages:build", "build"],
  [0, 87, null, "sed -n 1,90p scripts/walk.mjs", null],
  fileStep(1, 620, "Read", "src/widgets/walk/first-step.ts"),
  fileStep(1, 612, "Grep", "firstStep"),
  fileStep(1, 604, "Read", "src/widgets/walk/view/WalkStep.tsx"),
  fileStep(1, 570, "Edit", "src/widgets/walk/first-step.ts"),
  fileStep(1, 548, "Edit", "src/widgets/walk/first-step.ts"),
  fileStep(1, 280, "Read", "src/widgets/walk/first-step.test.ts"),
  fileStep(1, 246, "Write", "src/widgets/walk/first-step.test.ts"),
  fileStep(1, 118, "Edit", "src/widgets/walk/view/WalkStep.tsx"),
  fileStep(2, 860, "Read", "src/widgets/review/ReviewScreen.tsx"),
  fileStep(2, 852, "Read", "src/widgets/review/rows.ts"),
  fileStep(2, 780, "Edit", "src/widgets/review/rows.ts"),
  [2, 740, 712, "pnpm vitest run src/widgets/review", "test"],
  fileStep(2, 650, "Read", "src/widgets/review/rows.test.ts"),
  fileStep(2, 590, "Write", "src/widgets/review/rows.test.ts"),
  [2, 520, 488, "pnpm vitest run src/widgets/review", "test"],
  fileStep(2, 430, "Edit", "src/widgets/review/ReviewScreen.tsx"),
  [2, 380, 352, "pnpm typecheck", "typecheck"],
  fileStep(3, 700, "Read", "src/widgets/panel/Panel.tsx"),
  fileStep(3, 520, "Edit", "src/widgets/panel/Panel.tsx"),
  ...Array.from({ length: 26 }, (_, step): Command => [0, 110 + step * 12, 108 + step * 12, ["cat src/widgets/walk/names.ts", "grep -n first src/widgets/walk/admit.ts", "ls src/widgets/walk/view", "sed -n 85,105p src/widgets/walk/admit.ts"][step % 4]!, null]),
];

const trailOf = (endMs: number, samples: readonly SampleSession[]): StepTrailRead => ({
  serial: 1,
  whole: true,
  gone: [],
  hands: samples.map(({ pid }, index) => ({
    pid,
    subagent: null,
    knownSinceMs: endMs - 900_000,
    firstSeq: 0,
    steps: COMMANDS.filter(([hand]) => hand === index)
      .toSorted((a, b) => b[1] - a[1])
      .map(([, from, to, line, kind, failed, tool = "Bash"], seq) => ({
        seq, tool, startedAtMs: endMs - from * 1000, endedAtMs: to === null ? null : endMs - to * 1000, failed: failed ?? false, behind: null, endIsProof: false,
        line: { words: tool === "Bash" ? line.split(" ") : [line], description: null, scriptLines: null, kind },
      })),
  })),
});

export interface TimelineOptions extends Pick<OpenOptions, "width" | "height" | "locale" | "buildOutput"> {
  samples?: readonly SampleSession[];
  /** Seconds recorded before the end; fifteen minutes by default. */
  recordedS?: number;
  /** What the sample `agoS` before the end answers. */
  loadOf?: (agoS: number) => LoadRead;
  /** Seconds before the end the page was hidden from and until. */
  hidden?: readonly [fromAgoS: number, toAgoS: number];
}

/** Opens the chart of this computer and lets the recorded time pass, one load sample after another; the page's clock then stands still. */
export async function openTimeline(page: Page, { samples = FIVE, recordedS = 900, loadOf = (agoS) => loadAt(agoS, samples), hidden, ...options }: TimelineOptions = {}) {
  const startMs = END_MS - (recordedS + SAMPLE_S) * 1000;
  await page.clock.install({ time: startMs - OPENS_WITHIN_MS });
  const world = monitorWorld(END_MS, samples);
  const [first, second] = samples;
  for (const [sample, agosS] of [[first, [272, 266]], [second, [92]]] as const) {
    const activity = sample && world.activity[sample.branch.replaceAll("/", "-")];
    if (activity) activity.commits = agosS.map((agoS, index) => ({ hash: `${sample.pid}c${index}`, subject: "fix(walk): keep the first step in view", at: Math.floor(END_MS / 1000) - agoS }));
  }
  const sessions = world.sessions.map((session, index) => ({ ...session, toolUses: usesOf(index, END_MS) }));
  await openWorkStatus(page, world.rows, world.activity, { sessions, load: null, view: "chart", width: 1440, height: 900, ...options });
  await setTrail(page, trailOf(END_MS, samples));
  await expect(page.getByTestId("computer-overview")).toBeVisible();
  await page.clock.pauseAt(startMs + 1000);
  if (hidden) {
    await passTime(page, recordedS, hidden[0], loadOf);
    await setHidden(page, true);
    await passTime(page, hidden[0] - SAMPLE_S, hidden[1], loadOf);
    await setHidden(page, false);
  }
  await passTime(page, hidden ? hidden[1] - SAMPLE_S : recordedS, 0, loadOf);
}

/** Lets the samples from `fromAgoS` to `toAgoS` before the end land. */
export async function passTime(page: Page, fromAgoS: number, toAgoS: number, loadOf: (agoS: number) => LoadRead = loadAt) {
  for (let agoS = fromAgoS; agoS >= toAgoS; agoS -= SAMPLE_S) {
    await setLoad(page, loadOf(agoS));
    await page.clock.runFor(SAMPLE_S * 1000);
  }
}
