import { expect, type Page } from "@playwright/test";

import type { AgentStanding, TalkView } from "../../src/shared/contract/task-asks";
import type { AccountRow } from "../../src/shared/lib/agent-accounts/agent-accounts-link";
import type { StartedTask } from "../../src/shared/lib/started-work/started-work-link";

import { FIVE, monitorWorld } from "./monitor-sessions-fixture";
import { changesOf, SHOP } from "./work-file-fixture";
import { inAtlas, taskOf, workRowOf } from "./work-screen-fixture";
import { openWorkStatus, REPO_ROOT } from "./work-status-bridge";
import { AGENT_TERMINAL, answeredTalk, SAID, turnToTalk, words, type TalkLocale } from "./work-talk-fixture";

const NAMES = {
  en: { rests: "Speed up the stock sync", works: "Show the app on the first page", asks: "Reword the refund mail", ended: "Clean up the old build", codex: "Draw the pictures again", other: "Another project's work", work: "Company", own: "Personal" },
  ko: { rests: "재고 맞추기 느린 것 고치기", works: "첫 화면에 실제 앱 보여 주기", asks: "환불 메일 문구 고치기", ended: "예전 빌드 정리", codex: "소개 그림 다시 만들기", other: "다른 프로젝트의 작업", work: "회사", own: "개인" },
};
const BRANCHES = { rests: "fix/stock-sync", works: "feat/first-page", asks: "fix/refund-mail", ended: "chore/old-build", codex: "feat/pictures", other: "feat/elsewhere" };
type Kind = keyof typeof BRANCHES;
const KINDS = Object.keys(BRANCHES) as Kind[];
const pidOf = (kind: Kind) => 700 + KINDS.indexOf(kind);

export const RESTING_TERMINAL = `terminal-${pidOf("rests")}`;
export const RESTING_TASK = "fix-stock-sync";
export const PASSER = "fix-free-shipping";
export const namesOf = (locale: TalkLocale) => NAMES[locale];

const accountRow = (id: string, name: string): AccountRow => ({
  id, name, folder: id === "computer" ? null : `/Users/dana/.claude-${id}`, address: null, shellDecides: false, isSignedOut: false, folderIsThere: true, opensNewTasks: id === "computer", usedIn: [], usage: { is: "neverSeen" } as unknown as AccountRow["usage"],
});
const LINE = "─".repeat(90);
const atItsLine = (said: string) => [...Array(18).fill(""), `● ${said}`, "", LINE].join("\r\n");

/** Work, open on an answer, among a task of each kind that could take it or could not. */
export async function openAnswer(page: Page, { locale = "en", width = 1440, height = 900, answer, shown = null }: { locale?: TalkLocale; width?: number; height?: number; answer?: string; /** As a screen shows it, where something in it is masked. */ shown?: string | null } = {}): Promise<void> {
  const nowMs = Date.now();
  const names = NAMES[locale];
  const passer = inAtlas({ ...FIVE[1]!, branch: "fix/free-shipping", name: SAID[locale].name, subagents: [], state: "replied" });
  const others = KINDS.map((kind) => inAtlas({ branch: BRANCHES[kind], pid: pidOf(kind), name: names[kind], state: kind === "works" ? "working" : kind === "asks" ? "waitingApproval" : "replied", steps: [{ words: ["pnpm", "test"], startedAgoS: 90, endedAgoS: kind === "works" ? null : 60 }] }));
  const world = monitorWorld(nowMs, [passer, ...others.filter(({ branch }) => branch !== BRANCHES.ended)]);
  const codex = world.rows.find(({ branch }) => branch === BRANCHES.codex)!;
  codex.agentProcesses = codex.agentProcesses.map((process) => ({ ...process, tool: "codex" as const }));
  const sessions = world.sessions.filter(({ pid }) => pid !== pidOf("codex"));
  const company: StartedTask["account"] = { id: "company", name: names.work, folder: "/Users/dana/.claude-company", folderIsThere: true, conversation: "there" } as StartedTask["account"];
  const patches: Partial<Record<Kind, Partial<StartedTask>>> = {
    works: { account: company },
    ended: { terminals: [{ id: `terminal-${pidOf("ended")}`, kind: "agent", isRunning: false, agent: { is: "ended" } as never, told: null }], canContinue: true },
    codex: { terminals: [{ id: `terminal-${pidOf("codex")}`, kind: "shell", isRunning: true, agent: null, told: null }], isWithoutAgent: true },
    other: { repository: `${REPO_ROOT}-other` },
  };
  const tasks = [taskOf(nowMs, passer, { account: company }), ...others.map((sample, index) => taskOf(nowMs, sample, patches[KINDS[index]!]))];
  const stands = (kind: Kind): AgentStanding["stands"] => (kind === "works" ? "works" : kind === "asks" ? "asks" : kind === "ended" ? "ended" : "answered");
  const standings = KINDS.filter((kind) => kind !== "codex").map((kind): AgentStanding => ({ task: BRANCHES[kind].replace("/", "-") as AgentStanding["task"], terminal: `terminal-${pidOf(kind)}` as AgentStanding["terminal"], hears: "yes", stands: stands(kind), turnEndedAt: kind === "works" ? null : new Date(nowMs - 60_000).toISOString() }));
  const talk = answeredTalk(locale, nowMs);
  const said: TalkView = answer === undefined ? talk : { ...talk, lines: talk.lines.map((line) => (line.id === "w7" ? { ...line, body: words(answer, shown) } : line)) };
  const quiet: TalkView = { ...talk, turns: [], lines: [], stands: "no-turn" };
  await openWorkStatus(page, world.rows, world.activity, {
    system: "macos", width, height, locale, sessions, tasks, standings, changes: changesOf(PASSER, SHOP),
    accounts: [accountRow("computer", names.own), accountRow("company", names.work)],
    talks: { [AGENT_TERMINAL]: said, ...Object.fromEntries(KINDS.map((kind) => [`terminal-${pidOf(kind)}`, quiet])) },
    output: { [RESTING_TERMINAL]: atItsLine(SAID[locale].done.split("\n")[0]!) },
  });
  await workRowOf(page, SAID[locale].name).getByRole("button").first().click();
  await turnToTalk(page);
  await expect(page.getByTestId("talk-answer-foot").last()).toBeVisible();
}
