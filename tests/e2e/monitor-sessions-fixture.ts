import { mainRow, row, stepsAt, subagentAt, REPO_ROOT, type Activity, type Row, type StepFixture, type SubagentFixture } from "./work-status-bridge";
import type { AgentSessionRow, AgentSessionState, TerminalProgram } from "../../src/shared/contract/work-status";

/** One session in a worktree of its own, for Work. */
export interface SampleSession {
  branch: string;
  pid: number;
  name: string;
  state?: AgentSessionState;
  /** Oldest first. */
  steps: StepFixture[];
  question?: string;
  terminal?: TerminalProgram | null;
  subagents?: (Omit<SubagentFixture, "startedAgoS"> & { type: string; startedAgoS?: number })[];
  background?: StepFixture[];
  /** Files not committed, with how long ago each changed. */
  files?: [path: string, agoS: number][];
  /** More files not committed than are named. */
  uncommitted?: number;
  commits?: string[];
  unpushed?: number;
}

const idOf = (branch: string) => branch.replaceAll("/", "-");

export function monitorWorld(nowMs: number, samples: readonly SampleSession[], root = REPO_ROOT): { rows: Row[]; activity: Activity; sessions: AgentSessionRow[] } {
  const nowS = Math.floor(nowMs / 1000);
  return {
    rows: [
      mainRow(root),
      // Numbers follow the order programs started in, so the first sample is session 1.
      ...samples.map((sample, index) => row(sample.branch, { id: idOf(sample.branch), agentProcesses: [{ pid: sample.pid, tool: "claudeCode", startedAt: nowS - 7_200 + index, standsHere: true, terminal: sample.terminal === undefined ? "ghostty" : sample.terminal }] }, root)),
    ],
    activity: Object.fromEntries(samples.map((sample) => {
      const files = (sample.files ?? []).map(([path, agoS]) => ({ path, changedAt: nowS - agoS, isNew: false }));
      return [idOf(sample.branch), {
        commits: (sample.commits ?? []).map((subject, index) => ({ hash: `${index}a1b2c3d`, subject, at: nowS - 600 * (index + 1) })),
        uncommitted: sample.uncommitted ?? files.length, latestFile: files[0]?.path ?? null, onBase: false, files, unpushed: sample.unpushed ?? 0,
      }];
    })),
    sessions: samples.map((sample) => sessionOf(nowMs, sample)),
  };
}

export const sessionOf = (nowMs: number, sample: SampleSession): AgentSessionRow => ({
  worktreeId: idOf(sample.branch), pid: sample.pid, state: sample.state ?? "working", name: sample.name, model: "claude-opus",
  subagents: { status: "read", unknown: 0, running: (sample.subagents ?? []).map(({ type, ...run }) => ({ ...subagentAt(nowMs, { startedAgoS: 600, ...run }), type })) },
  steps: stepsAt(nowMs, sample.steps, { background: sample.background, question: sample.question ?? null, contextTokens: 82_000 }),
});

const script = (description: string, startedAgoS: number, endedAgoS: number | null): StepFixture => ({ words: ["python3"], description, scriptLines: 40, startedAgoS, endedAgoS });
const files = (prefix: string, count: number, agoS: number): [string, number][] => Array.from({ length: count }, (_, index) => [`src/widgets/${prefix}/view/${prefix}-part-${index + 1}.ts`, agoS + index]);

/** Five sessions at work, as on the approved pictures. */
export const FIVE: readonly SampleSession[] = [
  { branch: "fix/first-use-walk", pid: 501, name: "First use, step by step", files: files("walk", 30, 180), uncommitted: 108, commits: ["fix(walk): keep the first step in view", "test(walk): walk it by keyboard"], steps: [
    { words: ["cat", "src/widgets/map/view/names.ts"], startedAgoS: 44, endedAgoS: 43 },
    { words: ["grep", "-n", "admit", "src/widgets/map/view/admit.ts"], startedAgoS: 39, endedAgoS: 37 },
    { words: ["sed", "-n", "118,262p", "src/widgets/map/view/admit.ts"], startedAgoS: 33, endedAgoS: 31 },
  ] },
  { branch: "docs/session-list-spec", pid: 502, name: "A long session name that has to give way before its state does", files: files("panel", 12, 35), uncommitted: 42, steps: [
    { words: ["pnpm", "checks:changed", "--", "--run", "--slice", "--keep-going"], kind: "test", startedAgoS: 245, endedAgoS: null },
  ], subagents: [
    { type: "implementer", number: 1, task: "Write the row model", steps: [script("Write the row model, title bar frame and shared scroll", 28, 27)] },
    { type: "implementer", number: 2, task: "Watch the build", steps: [{ words: ["for", "i", "in", "$(seq 118);", "do", "grep", "-q", "ready", "build.log"], startedAgoS: 20, endedAgoS: null }] },
  ] },
  { branch: "feat/rebuilt-review", pid: 503, name: "Rebuilt review screen", steps: [{ tool: "Agent", words: [], description: "Two reviewers", startedAgoS: 300, endedAgoS: null }], subagents: [
    { type: "product-planner", number: 1, task: "Second round", steps: [{ words: ["cat", ">", "planner-round2.md"], startedAgoS: 4, endedAgoS: 2 }] },
    { type: "product-designer", number: 2, task: "Draw it", steps: [{ words: ["python3"], scriptLines: 40, startedAgoS: 9, endedAgoS: 5 }] },
  ] },
  { branch: "feat/panel-redesign", pid: 504, name: "Panel redesign", steps: [{ tool: "Read", words: ["…/shots/c1.png"], startedAgoS: 0.4, endedAgoS: null }], subagents: [
    { type: "product-planner", number: 1, task: "Rules", steps: [{ words: ["python3"], scriptLines: 9, startedAgoS: 12, endedAgoS: 10 }] },
    { type: "product-designer", number: 2, task: "Data", steps: [script("Rebuild the data so only files certainly opened are drawn", 6, null)] },
  ] },
  { branch: "fix/session-list-homes", pid: 505, name: "Read the session list", unpushed: 2, files: files("homes", 3, 400), commits: ["fix(list): read each home", "test(list): two homes"], steps: [
    { words: ["git", "push", "-u", "origin", "fix/session-list-homes"], startedAgoS: 250, endedAgoS: 240 },
  ] },
];

const MORE: readonly (readonly [string, string, StepFixture, number])[] = [
  ["feat/vault-import", "Import a vault", { words: ["pnpm", "exec", "vitest", "related", "--run", "src/app/i18n/metadata.json"], startedAgoS: 27, endedAgoS: 25 }, 0],
  ["feat/layout-in-rust", "Move the layout to Rust", { tool: "Agent", words: [], startedAgoS: 200, endedAgoS: null }, 8],
  ["chore/tool-cleanup", "Tool cleanup", { tool: "Agent", words: [], startedAgoS: 200, endedAgoS: null }, 5],
  ["chore/release-map", "Release map check", { words: ["pnpm", "pr:land", "4843"], startedAgoS: 21, endedAgoS: 20 }, 0],
  ["fix/same-minute-edit", "Same-minute edits", { words: ["cargo", "fmt", "--all"], startedAgoS: 4, endedAgoS: 3 }, 0],
  ["feat/smaller-answers", "Smaller answers", { words: ["pnpm", "mcp:differential"], startedAgoS: 3, endedAgoS: null }, 0],
  ["chore/typescript-edges", "TypeScript edges", { words: ["cargo", "clippy", "--manifest-path", "src-tauri/Cargo.toml"], startedAgoS: 5, endedAgoS: 2 }, 0],
];

export const TWELVE: readonly SampleSession[] = [
  ...FIVE,
  ...MORE.map(([branch, name, step, subagents], index): SampleSession => ({
    branch, name, pid: 506 + index, steps: [step],
    subagents: Array.from({ length: subagents }, (_, number) => ({ type: "implementer", number: number + 1, task: "One part", steps: [{ words: ["cargo", "test"], startedAgoS: 4 + number * 3, endedAgoS: null }] })),
  })),
];

/** `samples` with the one of `pid` changed. */
export const withSample = (samples: readonly SampleSession[], pid: number, patch: Partial<SampleSession>): SampleSession[] =>
  samples.map((sample) => (sample.pid === pid ? { ...sample, ...patch } : sample));

/** The session of `pid` waiting for approval of its last command since `agoS`. */
export const waitingSample = (samples: readonly SampleSession[], pid: number, words: string[], agoS: number): SampleSession[] =>
  withSample(samples, pid, { state: "waitingApproval", steps: [{ words, startedAgoS: agoS, endedAgoS: null }] });
