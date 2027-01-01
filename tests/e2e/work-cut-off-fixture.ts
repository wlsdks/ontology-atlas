import type { Page } from "@playwright/test";

import type { StartedTask } from "../../src/shared/lib/started-work/started-work-link";

import { monitorWorld } from "./monitor-sessions-fixture";
import { inAtlas, taskOf } from "./work-screen-fixture";
import { openWorkStatus, type OpenOptions } from "./work-status-bridge";

export interface CutOffWork {
  branch: string;
  name: string;
  cutOff: StartedTask["cutOff"];
  patch?: Partial<StartedTask>;
}

const gone: CutOffWork["patch"] = { place: { is: "gone", branchIsThere: true }, canContinue: false };

/** Nine that stopped as Atlas closed: three at work, four at rest and two that cannot go on. */
export const NINE: readonly CutOffWork[] = [
  { branch: "feat/order-search", name: "주문 검색 만들기", cutOff: "atWork" },
  { branch: "fix/pay-retry", name: "결제 재시도 간격", cutOff: "atWork" },
  { branch: "fix/photo-size", name: "사진 크기 줄이기", cutOff: "atWork" },
  { branch: "fix/login-words", name: "로그인 오류 문구", cutOff: "atRest" },
  { branch: "feat/coupon", name: "쿠폰 입력 칸", cutOff: "atRest" },
  { branch: "fix/menu-keys", name: "메뉴 키보드 이동", cutOff: "atRest" },
  { branch: "feat/reviews", name: "후기 정렬", cutOff: "atRest" },
  { branch: "chore/footer", name: "푸터 링크 정리", cutOff: "atRest", patch: gone },
  { branch: "perf/first-screen", name: "첫 화면 속도", cutOff: "atWork", patch: gone },
];

/** Work as it stands once Atlas is open again: no terminal is left, and nothing was heard of an end. */
export async function openAfterRestart(page: Page, works: readonly CutOffWork[], options: Pick<OpenOptions, "locale" | "width" | "height" | "mostTerminals"> = {}) {
  const nowMs = Date.now();
  const samples = works.map(({ branch, name }, index) => inAtlas({ branch, name, pid: 801 + index, state: "replied", steps: [] }));
  const world = monitorWorld(nowMs, samples);
  const tasks = works.map(({ name, cutOff, patch }, index) => taskOf(nowMs, samples[index]!, { name, cutOff, terminals: [], canContinue: true, fromEarlierRun: "agentOpened", ...patch }));
  const rows = world.rows.map((row) => ({ ...row, agentProcesses: [] }));
  await openWorkStatus(page, rows, world.activity, { system: "macos", sessions: [], tasks, ends: [], standings: [], width: 1728, height: 1085, ...options });
}

/** Holds each Continue until it is let go, as a slow start of the agent does. */
export const holdContinue = (page: Page) => page.evaluate(() => {
  const held = window as unknown as { __workStatusContinueWaits?: Promise<void>; __letContinueGo?: () => void };
  held.__workStatusContinueWaits = new Promise((resolve) => (held.__letContinueGo = resolve));
});
export const letContinueGo = (page: Page) => page.evaluate(() => (window as unknown as { __letContinueGo: () => void }).__letContinueGo());
