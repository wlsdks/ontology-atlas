import type { Page } from "@playwright/test";

import type { CommandLoad, LoadRead, StepKind, StepTrailRead, TrailStep } from "../../src/shared/lib/work-status/tauri-work-status";

import { monitorWorld, type SampleSession } from "./monitor-sessions-fixture";
import { openWorkStatus, setLoad, setTrail, stepsAt, type OpenOptions, type StepFixture } from "./work-status-bridge";

/** An invented shop where twelve sessions share one turn for their checks. All times are minutes before 14:32, on the page's paused clock. */

const GB = 1024 ** 3;
const MIN = 60_000;
export const NOW_MS = new Date(2026, 11, 22, 14, 32, 0).getTime();
const at = (agoMin: number) => NOW_MS - agoMin * MIN;
const NAMES = ["Delivery notice", "Rebuild the sign-up screens", "Order of search results", "Cart quantity bug", "Alert settings", "Open the order list faster", "Remember the sign-in", "Shrink product photos", "Fix the coupon sum", "Enter an address", "Review stars", "Help pages"];
const NAMES_KO = ["배송 안내 문구", "회원 가입 화면 다시 만들기", "검색 결과 순서", "장바구니 수량 버그", "알림 설정 화면", "주문 목록 빠르게 열기", "로그인 기억하기", "상품 사진 줄이기", "쿠폰 계산 고치기", "배송지 입력", "리뷰 별점", "도움말 고치기"];
const pidOf = (number: number) => 600 + number;

/** A command of session `number`; `turn` is when it waited from and got its turn, both in minutes before now. */
export interface SampleCheck {
  number: number;
  words: string;
  kind: StepKind | null;
  from: number;
  to: number | null;
  failed?: boolean;
  isProof?: boolean;
  turn?: { from: number; came: number | null };
  cores?: number;
  gb?: number;
  /** Since when it uses nothing. */
  idleFrom?: number;
  tool?: string;
}

const edit = (number: number, agoMin: number, file: string, tool = "Edit"): SampleCheck => ({ number, words: file, kind: null, from: agoMin, to: agoMin, tool });
const ended = (number: number, kind: StepKind, words: string, from: number, came: number, to: number, more: Partial<SampleCheck> = {}): SampleCheck => ({ number, kind, words, from, to, isProof: true, ...(from === came ? {} : { turn: { from, came } }), ...more });

export const BUSY: readonly SampleCheck[] = [
  ended(12, "test", "pnpm test:run", 40, 40, 34),
  ended(1, "test", "pnpm test:run", 47, 42, 38), edit(1, 30, "src/delivery/notice.tsx"), edit(1, 24, "src/delivery/rules.ts"), edit(1, 22, "messages/delivery.json"), edit(1, 3, "src/delivery/notice.tsx"),
  ended(6, "build", "pnpm build", 51, 47, 46, { isProof: false }), edit(6, 20, "src/orders/row.tsx"), edit(6, 1, "src/orders/list.tsx"),
  ended(11, "test", "pnpm test:run", 46, 45, 40),
  ended(4, "test", "pnpm test:run", 52, 52, 48), edit(4, 47, "src/cart/quantity.ts"), edit(4, 46, "src/cart/quantity.test.ts", "Read"),
  ended(5, "browserTest", "pnpm exec playwright test", 46, 40, 24, { failed: true, isProof: false }), edit(5, 12, "src/alerts/save.ts"), edit(5, 1, "src/alerts/settings.tsx"),
  ended(8, "rustTest", "cargo test --workspace", 48, 24, 6), edit(8, 4, "src/photos/resize.ts"),
  { number: 4, kind: "test", words: "pnpm test:run", from: 45, to: null, turn: { from: 45, came: 6 }, cores: 6.4, gb: 2.1 },
  edit(2, 43, "src/signup/form.tsx"), { number: 2, kind: "browserTest", words: "pnpm exec playwright test", from: 41, to: null, turn: { from: 41, came: null }, gb: 0.9 },
  edit(7, 35, "src/login/remember.ts"), { number: 7, kind: "typecheck", words: "pnpm typecheck", from: 33, to: null, turn: { from: 33, came: null }, gb: 0.2 },
  { number: 9, kind: "test", words: "pnpm test:run", from: 18, to: null, turn: { from: 18, came: null }, gb: 0.8 },
  { number: 3, kind: "rustTest", words: "cargo test --workspace", from: 11, to: null, turn: { from: 11, came: null }, gb: 0.8 },
  { number: 10, kind: "lint", words: "pnpm lint", from: 3, to: null, turn: { from: 3, came: null }, gb: 0.6 },
];
const QUIET: Record<number, number> = { 11: 24, 12: 31 };

export interface ChecksWorld {
  checks?: readonly SampleCheck[];
  sessions?: readonly number[];
  /** Since when a session did nothing, in minutes before now. */
  quiet?: Record<number, number>;
}

/** The steps as Rust tells them at `nowMs`: what ended over fifteen minutes ago is held no more. */
function trailAt(nowMs: number, { checks = BUSY, sessions }: Required<Pick<ChecksWorld, "checks" | "sessions">>): StepTrailRead {
  return {
    serial: nowMs, whole: true, gone: [],
    hands: sessions.map((number) => ({
      pid: pidOf(number), subagent: null, knownSinceMs: at(60), firstSeq: 0,
      steps: checks.map((check, seq) => ({ check, seq })).filter(({ check }) => check.number === number && at(check.from) <= nowMs).toSorted((a, b) => b.check.from - a.check.from).map(({ check: { words, kind, from, to, failed = false, isProof = false, tool = "Bash" }, seq }): TrailStep => ({
        seq, tool, line: { words: tool === "Bash" ? words.split(" ") : [words], description: null, scriptLines: null, kind }, startedAtMs: at(from),
        endedAtMs: to === null || at(to) > nowMs ? null : at(to), failed: failed && to !== null && at(to) <= nowMs, behind: null, endIsProof: isProof,
      })).filter(({ endedAtMs }) => endedAtMs === null || endedAtMs >= nowMs - 15 * MIN),
    })),
  };
}

const wave = (seed: number, ms: number) => 0.86 + 0.1 * Math.sin(ms / 23_000 + seed) + 0.05 * Math.sin(ms / 7_100);

function loadAt(nowMs: number, { checks, sessions }: Required<Pick<ChecksWorld, "checks" | "sessions">>): LoadRead {
  const perSession = Object.fromEntries(sessions.map((number) => {
    const commands = checks.filter((check) => check.number === number && (check.tool ?? "Bash") === "Bash" && at(check.from) <= nowMs && (check.to === null || at(check.to) > nowMs)).map(({ from, turn, cores = 2, gb = 0.5, idleFrom }): CommandLoad => {
      const cameAtMs = !turn || turn.came === null || at(turn.came) > nowMs ? null : at(turn.came);
      const isWaiting = turn !== undefined && cameAtMs === null;
      const ranMs = nowMs - (cameAtMs ?? at(from));
      const isIdle = idleFrom !== undefined && nowMs >= at(idleFrom);
      return { startedAtMs: at(from), memoryBytes: gb * GB, cpuCores: isWaiting || isIdle ? 0 : cores * Math.min(1, ranMs / 30_000) * (ranMs < 6_000_000 ? wave(number, nowMs) : 1), turn: turn ? { waitedFromMs: at(turn.from), cameAtMs } : null };
    });
    const cpuCores = commands.reduce((sum, command) => sum + (command.cpuCores ?? 0), 0);
    const memoryBytes = commands.reduce((sum, command) => sum + command.memoryBytes, 0.4 * GB);
    return [String(pidOf(number)), { cpuCores, memoryBytes, commands, groups: [{ tool: "node" as const, count: 3, cpuCores, memoryBytes }], stepCpuCores: null }];
  }));
  const used = Object.values(perSession).reduce((sum, { cpuCores }) => sum + cpuCores, 0);
  return {
    status: "read", sessions: perSession, ports: [], weights: [],
    mac: { cpuCores: used + 2.2, coreCount: 18, memoryUsedBytes: 36 * GB, memoryTotalBytes: 64 * GB, pressure: "normal", gpuPercent: 9, loadAverage1: null },
    outsidePrograms: { programs: [], rest: null, agents: [] },
  };
}

export interface ChecksOptions extends Pick<OpenOptions, "width" | "height" | "locale">, ChecksWorld {
  /** How long before now the page was opened, in minutes. */
  openedAgo?: number;
  tab?: "checks" | "overview";
  /** How far its looks of the past lie apart, in minutes. */
  lookEvery?: number;
}

const LOOK_EVERY_MIN = 7;
const SAMPLE_MS = 5_000;

/** The list of sessions says what stands now, not what each moment of the past held. */
const backgroundOf = (session: number, checks: readonly SampleCheck[]): StepFixture[] =>
  checks.filter(({ number, to }) => number === session && to === null).map(({ words, kind, from }) => ({ words: words.split(" "), kind, startedAgoS: from * 60, endedAgoS: null }));

const overOf = (session: number, checks: readonly SampleCheck[]): StepFixture[] =>
  checks.filter(({ number, to }) => number === session && to !== null).toSorted((a, b) => a.to! - b.to!).slice(-5).toReversed().map(({ words, kind, from, to, tool }) => ({ tool, words: words.split(" "), kind, startedAgoS: from * 60, endedAgoS: to! * 60 }));

/** Opens the page, lets it see the time pass, a look every few minutes and every reading of the last eight, and stops the clock at 14:32. */
export async function openChecks(page: Page, { checks = BUSY, sessions = NAMES.map((_, index) => index + 1), quiet = QUIET, openedAgo = 50, tab = "checks", locale = "en", lookEvery = LOOK_EVERY_MIN, ...options }: ChecksOptions = {}) {
  const world = { checks, sessions };
  const samples = sessions.map((number): SampleSession => ({ branch: `feat/session-${number}`, pid: pidOf(number), name: (locale === "ko" ? NAMES_KO : NAMES)[number - 1]!, steps: overOf(number, checks), background: backgroundOf(number, checks) }));
  const { rows, activity, sessions: listed } = monitorWorld(NOW_MS, samples);
  const startedAt = (number: number) => at(120) / 1000 + number;
  for (const row of rows) for (const process of row.agentProcesses ?? []) process.startedAt = Math.floor(startedAt(process.pid - 600));
  const told = listed.map((session) => {
    const ago = quiet[session.pid - 600];
    return ago === undefined ? { ...session, toolUses: [{ atMs: at(1), count: 2 }] } : { ...session, state: "replied" as const, steps: stepsAt(NOW_MS, [{ words: ["git", "status"], startedAgoS: ago * 60 + 1, endedAgoS: ago * 60 }]) };
  });
  const openedMs = at(openedAgo);
  await page.clock.install({ time: openedMs - 20_000 });
  await openWorkStatus(page, rows, activity, { sessions: told, load: null, view: "chart", width: 1728, height: 1085, locale, ...options });
  if (tab === "checks") await page.locator("#computer-tab-checks").click();
  const look = async (ms: number) => {
    await setTrail(page, trailAt(ms, world));
    await setLoad(page, loadAt(ms, world));
  };
  await look(openedMs);
  await page.clock.pauseAt(openedMs);
  await page.clock.runFor(SAMPLE_MS + 1000);
  for (let agoMin = openedAgo - lookEvery; agoMin > 8; agoMin -= lookEvery) {
    await look(at(agoMin));
    await page.clock.pauseAt(at(agoMin));
    await page.clock.runFor(SAMPLE_MS + 1000);
  }
  await passChecks(page, Math.min(openedAgo - 0.2, 8), 0, world);
  return { world, activity };
}

/** Lets every reading between the two moments land. */
export async function passChecks(page: Page, fromAgoMin: number, toAgoMin: number, world: Required<Pick<ChecksWorld, "checks" | "sessions">>) {
  await page.clock.pauseAt(at(fromAgoMin) - SAMPLE_MS);
  for (let ms = at(fromAgoMin); ms <= at(toAgoMin); ms += SAMPLE_MS) {
    await setTrail(page, trailAt(ms, world));
    await setLoad(page, loadAt(ms, world));
    await page.clock.runFor(SAMPLE_MS);
  }
}
