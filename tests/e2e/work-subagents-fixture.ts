import type { Page } from "@playwright/test";

import type { KeptDetail, Step, TalkLine, TalkView } from "../../src/shared/contract/task-asks";

import type { SampleSession } from "./monitor-sessions-fixture";
import { openTalk, shopTalk, step, stepBody, type TalkLocale } from "./work-talk-fixture";

const NAMES = {
  en: { tests: "Fit the order tests to the new rule", old: "Remove the old mail code", find: "Find where the fee is worked out", given: "In src/total.test.mjs some tests expect the old rule. Change them to the new one: free shipping is decided by the price before the coupon.\n\nLeave every other expected value alone, and say in one line why each was changed." },
  ko: { tests: "순서 테스트를 새 규칙에 맞추기", old: "쓰지 않는 옛 메일 코드 지우기", find: "배송비를 계산하는 코드 찾기", given: "src/total.test.mjs에서 옛 규칙을 기대하는 테스트를 새 규칙에 맞게 고쳐 줘. 새 규칙은 이거야: 쿠폰 빼기 전 금액으로 무료 배송을 정한다.\n\n다른 테스트의 기대값은 바꾸지 말고, 고친 이유를 한 줄로 알려 줘." },
};

/** The conversation with three subagents: one works, one runs a command, one is done. */
export function withSubagents(talk: TalkView, locale: TalkLocale, nowMs: number): TalkView {
  const at = (agoS: number) => new Date(nowMs - agoS * 1000).toISOString();
  const names = NAMES[locale];
  const line = (id: string, of: Step, from: number, to: number | null, state: "done" | "failed" = "done"): TalkLine => ({ id, turn: "two", saidAt: at(from), body: stepBody(of, to === null ? "runs" : state, at(from), to === null ? null : at(to)) });
  const hand = (id: string, description: string, from: number, to: number | null) => line(id, step("Agent", "agent", "", { description }), from, to);
  const by = (id: string) => ({ helper: { id, name: "implementer" } });
  return {
    ...talk,
    lines: [
      ...talk.lines.filter(({ id }) => id !== "live"),
      hand("h-find", names.find, 262, 80), hand("h-tests", names.tests, 250, null), hand("h-old", names.old, 200, null),
      line("f1", step("Grep", "search", "", { ...by("find"), description: "SHIPPING_FEE" }), 260, 258),
      line("t1", step("Read", "read", "src/total.test.mjs", by("tests")), 240, 239),
      line("t2", step("Read", "read", "src/total.mjs", by("tests")), 236, 235),
      line("t3", step("Bash", "run", "pnpm exec vitest run src/total.test.mjs", by("tests")), 220, 201, "failed"),
      line("o1", step("Bash", "run", "rg -n legacyReceipt src", by("old")), 190, 189),
      line("t4", step("Edit", "change", "src/total.test.mjs", { ...by("tests"), changed: { added: 26, removed: 9 } }), 170, 169),
      line("f2", step("Read", "read", "src/basket.mjs", by("find")), 90, 82),
      line("t5", step("Bash", "run", "pnpm exec vitest run src/total.test.mjs", by("tests")), 60, 41),
      line("t6", step("Bash", "run", "pnpm exec vitest run src/mail/receipt.test.mjs", by("tests")), 14, null),
      line("o2", step("Bash", "run", "git rm -r src/mail/legacy", by("old")), 48, null),
    ],
  };
}

const subagentsOf = (locale: TalkLocale): SampleSession["subagents"] => [
  { type: "implementer", id: "tests", number: 2, task: NAMES[locale].tests, startedAgoS: 250, steps: [{ words: ["pnpm", "exec", "vitest", "run", "src/mail/receipt.test.mjs"], kind: "test", startedAgoS: 14, endedAgoS: null }] },
  { type: "implementer", id: "old", number: 3, task: NAMES[locale].old, startedAgoS: 200, steps: [{ words: ["git", "rm", "-r", "src/mail/legacy"], startedAgoS: 48, endedAgoS: null }] },
];
const GIVEN = (locale: TalkLocale): Record<string, KeptDetail> => ({ "h-tests": { given: { kind: "tool", name: "Agent", fields: [{ name: "subagent_type", value: "implementer" }, { name: "prompt", value: NAMES[locale].given }] }, returned: null } });

export async function openSubagents(page: Page, locale: TalkLocale = "en", size: { width?: number; height?: number } = {}) {
  const talk = withSubagents(shopTalk(locale), locale, Date.now());
  await openTalk(page, { talk, locale, ...size, sample: { subagents: subagentsOf(locale) }, more: { talkSteps: GIVEN(locale) } });
  await page.getByTestId("talk-switch-terminal").click();
  return talk;
}
