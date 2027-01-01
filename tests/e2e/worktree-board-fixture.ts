import type { Page } from "@playwright/test";

import type { AgentSessionRow, StepTrailRead } from "../../src/shared/contract/work-status";
import type { StartedTask } from "../../src/shared/lib/started-work/started-work-link";
import type { TaskAsk } from "../../src/shared/contract/task-asks";
import type { FileRead, Row as FileRow, StartedWorkChangesOutput, WorktreeFileCompareOutput } from "../../src/shared/contract/work-changes";

import { monitorWorld, type SampleSession } from "./monitor-sessions-fixture";
import { fileIn, rowsOf, textOf } from "./work-file-fixture";
import { inAtlas, taskOf } from "./work-screen-fixture";
import { openWorkStatus, row, setTrail, type Activity, type OpenOptions, type Row, type StepFixture } from "./work-status-bridge";

const edit = (path: string, agoS: number): StepFixture => ({ tool: "Edit", words: [path], startedAgoS: agoS, endedAgoS: agoS - 0.4 });
const read = (path: string, agoS: number): StepFixture => ({ tool: "Read", words: [path], startedAgoS: agoS, endedAgoS: agoS - 0.4 });
const tests = (agoS: number, words = ["pnpm", "vitest", "run", "src/widgets"]): StepFixture => ({ words, kind: "test", description: "Run the tests of the changed files", startedAgoS: agoS, endedAgoS: null });
const inFolder = (folder: string, count: number, agoS: number): [string, number][] => Array.from({ length: count }, (_, index) => [`${folder}/part-${index + 1}.tsx`, agoS + index * 40]);

const GIT_FILES = [...inFolder("src/views/git-history", 14, 0), ...inFolder("app/styles", 7, 0), ...inFolder("src/features/git", 4, 0), ...inFolder("tests/e2e", 3, 0), ...inFolder("messages/ko", 2, 0)].map(([path]) => path);
const COMMITTED: Record<string, string[]> = { "fix/undo-name": inFolder("src/features/undo", 6, 0).map(([path]) => path), "feat/first-screen": inFolder("src/views/download", 3, 0).map(([path]) => path) };
export const PUSH = "git push -u origin feat/git-rounded-area";
export const SHARED_FILE = "src/views/work-status/ui/work/WorkRowItem.tsx";

type Sample = SampleSession & { task: boolean };
const task = (sample: SampleSession): Sample => ({ ...inAtlas(sample), task: true });
const outside = (sample: SampleSession): Sample => ({ ...sample, task: false });

/** Fifteen agents at once, as one person ran them on 24 December: most in Atlas, three in terminals of another app. */
const SAMPLES: readonly Sample[] = [
  task({ pid: 601, branch: "feat/git-rounded-area", name: "Git 화면 둥근 영역", state: "waitingApproval", unpushed: 2, commits: ["Git 화면을 둥근 영역으로", "커밋 목록 모서리"], steps: [{ words: PUSH.split(" "), startedAgoS: 250, endedAgoS: null }] }),
  task({ pid: 602, branch: "feat/start-page-box", name: "시작 화면 글 상자", state: "waitingAnswer", files: inFolder("src/views/start", 4, 130), question: "글 상자를 화면 가운데에 둘까요, 아래에 둘까요?", steps: [{ tool: "AskUserQuestion", words: [], startedAgoS: 130, endedAgoS: null }] }),
  outside({ pid: 603, branch: "fix/port-owner", name: "포트 주인 보여 주기", state: "waitingApproval", terminal: "ghostty", files: inFolder("src/views/this-computer", 3, 200), steps: [{ words: ["pnpm", "test:desktop:bridge"], description: "Run the bridge's tests", startedAgoS: 70, endedAgoS: null }] }),
  task({ pid: 604, branch: "feat/project-ground", name: "프로젝트 목록 구분", files: [[SHARED_FILE, 40], ...inFolder("src/views/work-status/list", 9, 300), ...inFolder("messages/ko", 5, 900), ...inFolder("tests/e2e", 3, 1200)], commits: ["프로젝트마다 바탕 나누기", "목록 줄 간격"], steps: [edit(SHARED_FILE, 3)] }),
  outside({ pid: 605, branch: "feat/worktree-card", name: "워크트리 카드 다듬기", terminal: "iterm", files: [[SHARED_FILE, 200], ...inFolder("src/views/work-status/card", 6, 400)], steps: [edit("src/views/work-status/card/part-1.tsx", 6)] }),
  task({ pid: 606, branch: "perf/commit-graph", name: "커밋 그래프 빠르게", files: inFolder("src/views/git-history/graph", 5, 1000), steps: [{ words: ["pnpm", "bench"], startedAgoS: 900, endedAgoS: 860 }] }),
  task({ pid: 607, branch: "feat/settings-columns", name: "설정 열 칸 정리", files: inFolder("src/widgets/app-settings-menu", 7, 60), steps: [edit("src/widgets/app-settings-menu/part-1.tsx", 4)] }),
  task({ pid: 608, branch: "feat/switch-account", name: "계정 바꾸기", files: inFolder("src/features/accounts", 2, 600), steps: [read("src/features/accounts/model.ts", 5)] }),
  task({ pid: 609, branch: "feat/recent-work", name: "최근 작업 보여 주기", files: inFolder("src/views/recent-work", 6, 80), steps: [edit("src/views/recent-work/Recent.tsx", 9)], subagents: [{ type: "implementer", number: 1, task: "행 모델 쓰기", steps: [{ words: ["pnpm", "vitest"], kind: "test", startedAgoS: 12, endedAgoS: null }] }] }),
  task({ pid: 610, branch: "feat/split-windows", name: "창 나누기", files: inFolder("src/features/terminal", 8, 200), steps: [tests(48)] }),
  task({ pid: 611, branch: "feat/memory-graph", name: "메모리 그래프", files: inFolder("src/widgets/work-monitor", 5, 50), steps: [edit("src/widgets/work-monitor/part-1.tsx", 7)] }),
  task({ pid: 612, branch: "chore/build-folder", name: "빌드 폴더 정리", steps: [read("scripts/web/build.mjs", 8)] }),
  task({ pid: 613, branch: "perf/map-zoom", name: "지도 확대 부드럽게", files: inFolder("src/widgets/ontology-map", 4, 500), steps: [{ words: ["cargo", "build"], kind: "rustBuild", description: "Build the layout crate", startedAgoS: 40, endedAgoS: null }] }),
  outside({ pid: 614, branch: "docs/intro-pictures", name: "소개 페이지 새 사진", terminal: "ghostty", files: inFolder("docs/assets", 9, 90), steps: [{ tool: "WebFetch", words: ["https://example.com"], startedAgoS: 6, endedAgoS: null }] }),
  task({ pid: 615, branch: "feat/source-marks", name: "출처 표시", files: inFolder("src/features/library", 6, 30), steps: [edit("src/features/library/part-2.tsx", 2)] }),
  task({ pid: 616, branch: "fix/undo-name", name: "되돌리기 이름", state: "replied", unpushed: 3, commits: ["되돌리기 이름을 바꿈", "테스트 고침", "문구 다듬기"], steps: [tests(1900)].map((step) => ({ ...step, endedAgoS: 1880 })) }),
  task({ pid: 617, branch: "feat/first-screen", name: "내려받기 첫 화면", state: "replied", commits: ["첫 화면 문장"], steps: [{ words: ["git", "push"], startedAgoS: 1500, endedAgoS: 1490 }] }),
];

const startedMs = (nowMs: number, place: number) => nowMs - (1500 + ((place * 797) % 2000)) * 1000;

/** Steady at the time a sample's place gives it, so two captures are alike. */
function hourOf(nowMs: number, sample: SampleSession, place: number): AgentSessionRow["toolUses"] {
  const rests = sample.state === "replied";
  const lastAgoS = rests ? 900 : (sample.steps.at(-1)?.startedAgoS ?? 0);
  const firstAgoS = (nowMs - startedMs(nowMs, place)) / 1000;
  return Array.from({ length: 175 }, (_, index) => 3500 - index * 20)
    .filter((agoS) => agoS >= lastAgoS && agoS <= firstAgoS)
    .map((agoS) => ({ atMs: nowMs - agoS * 1000, count: Math.max(0, Math.round(1.6 + 1.9 * Math.sin(agoS / (170 + place * 13) + place) + Math.sin(agoS / 61 + place * 2))) }))
    .filter(({ count }) => count > 0);
}

const BEFORE = [
  "import { rowClass, rowPressClass } from './work-classes';", "import { StateGlyph } from './StateGlyph';", "", "/** One line of the list. */", "export function WorkRowItem({ row, isOpen, onOpen }: WorkRowItemProps) {",
  "  const t = useTranslations('workStatus');", "  return (", "    <li className={rowClass(isOpen)}>", "      <button type=\"button\" onClick={onOpen} className={rowPressClass}>", "        <StateGlyph glyph={row.glyph} />",
  "        <span className=\"truncate\">{row.name}</span>", "        <Lines sum={row.lines} />", "      </button>", "    </li>", "  );", "}",
];
/** `BEFORE` with old lines, counted from 1, changed into others; `0` puts them in at the top. */
function changed(edits: Record<number, string[]>): FileRow[] {
  return rowsOf(BEFORE.flatMap((line, index) => (edits[index + 1] ? [`-${line}`, ...edits[index + 1]!.map((each) => `+${each}`)] : [` ${line}`])));
}
const readOf = (nowMs: number, rows: FileRow[], agoS: number): FileRead => {
  const answer = textOf(rows, { changedAt: new Date(nowMs - agoS * 1000).toISOString() });
  return answer.kind === "asked" ? answer.answer : { kind: "no-longer-changed" };
};
/** What the two that write `SHARED_FILE` made of it: one line both changed, and more that only one did. */
export const sharedFileRead = (nowMs: number, there: Record<number, string[]> = { 8: ["    <li className={cn(rowClass(isOpen), 'px-3')}>"], 12: ["        {row.lines ? <Lines sum={row.lines} /> : null}"] }): WorktreeFileCompareOutput => ({
  kind: "asked", hadOneText: true,
  here: readOf(nowMs, changed({ 1: ["import { rowOnGroundClass, rowPressClass } from './work-classes';"], 8: ["    <li data-glide={row.key} className={isOnGround ? rowOnGroundClass(isOpen) : rowClass(isOpen)}>"] }), 40),
  there: readOf(nowMs, changed(there), 200),
});

/** Who wrote to whom, in minutes ago. */
const HEARD: Record<number, [fromPid: number, agoMin: number][]> = { 604: [[605, 11], [605, 3], [608, 12]], 605: [[604, 13], [604, 9], [604, 4]], 612: [[604, 14]] };

export interface BoardWorld {
  rows: Row[];
  activity: Activity;
  sessions: AgentSessionRow[];
  tasks: StartedTask[];
  asks: TaskAsk[];
  trail: StepTrailRead;
  changes: StartedWorkChangesOutput;
}

/** The first `count` agents of the day, with the worktrees nobody works in while it is whole; those of `finished` ended their turn. */
export function boardWorld(nowMs: number, count = SAMPLES.length, finished: readonly number[] = []): BoardWorld {
  const samples = SAMPLES.slice(0, count).map((sample): Sample => (finished.includes(sample.pid) ? { ...sample, state: "replied" } : sample));
  const world = monitorWorld(nowMs, samples);
  const isWhole = count === SAMPLES.length;
  const rest = isWhole ? [
    row("feat/map-edge", { ahead: 1, lastCommitAt: Math.floor(nowMs / 1000) - 5400 }),
    row("spike/light", { standing: "noCommits", ahead: 0 }),
    row("feat/work-colours", { standing: "merged", ahead: 0 }),
    row("fix/rail-badge", { standing: "merged", ahead: 0 }),
  ] : [];
  const aheadOf = new Map(samples.map(({ branch, commits }) => [branch, commits?.length ?? 0]));
  const commandAt = (seq: number, agoS: number, words: string[], kind: "test" | null, failed = false) => ({ seq, tool: "Bash", line: { words, kind, description: null, scriptLines: null }, startedAtMs: nowMs - agoS * 1000 - 20_000, endedAtMs: nowMs - agoS * 1000, failed });
  const fileStep = (seq: number, tool: string, path: string, agoS: number) => ({ seq, tool, line: { words: [path], kind: null, description: null, scriptLines: null }, startedAtMs: nowMs - agoS * 1000 - 400, endedAtMs: nowMs - agoS * 1000, failed: false });
  const lastStepsOf = (paths: string[]) => [fileStep(1, "Read", paths.at(-1)!, 560), fileStep(2, "Read", paths[0]!, 540), fileStep(3, "Edit", paths.at(-1)!, 430), commandAt(4, 260, ["pnpm", "vitest"], "test"), fileStep(5, "Edit", paths[0]!, 150)];
  return {
    rows: [...world.rows.map((each) => ({ ...each, agentProcesses: each.agentProcesses.map((agent) => ({ ...agent, startedAt: Math.floor(startedMs(nowMs, agent.pid - 601) / 1000) })) })).map((each) => (aheadOf.has(each.branch!) ? { ...each, ahead: aheadOf.get(each.branch!)!, standing: aheadOf.get(each.branch!)! > 0 ? "ahead" as const : "noCommits" as const } : each)), ...rest],
    activity: {
      ...world.activity,
      "feat-git-rounded-area": { ...world.activity["feat-git-rounded-area"], committedFiles: GIT_FILES, committedCount: 30 },
      "feat-map-edge": { commits: [{ hash: "9a8b7c6", subject: "지도 가장자리 여백", at: Math.floor(nowMs / 1000) - 5400 }], uncommitted: 0, unpushed: 0, files: [], onBase: false, committedFiles: ["src/widgets/ontology-map/edge.ts"], committedCount: 1 },
      "spike-light": { commits: [], uncommitted: 0, files: [], onBase: false },
      "feat-work-colours": { commits: [], uncommitted: 0, files: [], onBase: false },
      "fix-rail-badge": { commits: [], uncommitted: 0, files: [], onBase: false },
    },
    sessions: world.sessions.map((session, place) => ({ ...session, toolUses: hourOf(nowMs, samples[place]!, place), heardFrom: (HEARD[session.pid] ?? []).map(([fromPid, agoMin]) => ({ fromPid, atMs: nowMs - agoMin * 60_000 })) })),
    tasks: samples.flatMap((sample, place) => (sample.task ? [taskOf(nowMs, sample, { title: sample.name === "Git 화면 둥근 영역" ? "Git 화면도 다른 화면처럼 둥근 영역으로 맞춰 줘." : sample.name, name: sample.name, startedAt: startedMs(nowMs, place) })] : [])),
    asks: samples.length === 0 ? [] : [{ id: "ask-push", task: "feat-git-rounded-area", terminal: "terminal-601", askedAt: new Date(nowMs - 250_000).toISOString(), elsewhere: null, what: { kind: "command", command: PUSH, description: "Push the branch", inBackground: false, limitMs: null, others: [] } }],
    changes: { kind: "read", map: "not-asked", tasks: samples.filter(({ task }) => task).map(({ branch, files = [] }) => {
      const paths = branch === "feat/git-rounded-area" ? GIT_FILES : COMMITTED[branch] ?? files.map(([path]) => path);
      return { task: branch.replaceAll("/", "-"), read: { kind: "read", since: "a".repeat(40), uncommitted: null, landed: "not-seen", places: [{ of: { kind: "folder", folder: "src" }, sharedWith: [] }], total: { files: paths.length, added: paths.length * 14 - 8, removed: paths.length * 9, extent: "whole" }, files: paths.map((path) => fileIn(path, [], { lines: { kind: "counted", added: 14, removed: 9 } })) } };
    }) },
    trail: { serial: 1, hands: [...samples.flatMap(({ pid, files = [], state }) => (pid === 601 || pid === 604 || pid === 606 || state === "replied" || files.length === 0 ? [] : [{ pid, subagent: null, knownSinceMs: nowMs - 900_000, firstSeq: 1, steps: lastStepsOf(files.map(([path]) => path)) }])), ...(samples.length === 0 ? [] : [
      { pid: 601, subagent: null, knownSinceMs: nowMs - 900_000, firstSeq: 1, steps: [commandAt(1, 700, ["pnpm", "vitest"], "test", true), commandAt(2, 520, ["pnpm", "vitest"], "test")] },
      { pid: 604, subagent: null, knownSinceMs: nowMs - 900_000, firstSeq: 1, steps: [commandAt(1, 420, ["pnpm", "vitest"], "test")] },
    ])], gone: [] } as unknown as StepTrailRead,
  };
}

export async function openBoard(page: Page, { count, finished, ...options }: Pick<OpenOptions, "width" | "height" | "locale"> & { count?: number; finished?: readonly number[] } = {}): Promise<BoardWorld> {
  const nowMs = Date.now();
  const { trail, ...world } = boardWorld(nowMs, count, finished);
  await openWorkStatus(page, world.rows, world.activity, { system: "macos", width: 1728, height: 1085, view: "worktrees", sessions: world.sessions, tasks: world.tasks, asks: world.asks, changes: world.changes, compared: { [SHARED_FILE]: sharedFileRead(nowMs) }, ...options });
  await page.getByTestId("board-list").or(page.getByTestId("board-bare")).waitFor();
  await setTrail(page, trail);
  return { ...world, trail };
}
