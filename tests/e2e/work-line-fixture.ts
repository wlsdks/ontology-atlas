import type { CheckRun, LineBody, Report, StepState, TalkLine, TalkTurn, TalkView, TaskAsk, TaskEnd } from "../../src/shared/contract/task-asks";

import { ASKING_TERMINAL } from "./work-asks-fixture";
import { fileIn, rowsOf } from "./work-file-fixture";
import { openAskOf, person, step, stepBody, turnOf } from "./work-talk-fixture";

/** A coupon for the basket: one turn that read, changed, failed, mended, asked and passed in five and a half minutes, and where wanted a second one. */
export const COUPON = {
  name: "장바구니 쿠폰 할인",
  first: "장바구니에서 쿠폰을 쓰면 할인된 합계가 바로 보이게 해 줘. 쿠폰은 한 번에 하나만 쓸 수 있어야 해.",
  second: "주문 완료 화면에도 할인 금액을 보여 줘.",
  lead: "쿠폰을 넣으면 장바구니 합계가 바로 바뀌고, 쿠폰은 하나만 남아요.",
  seeds: "고친 합계를 확인하려면 쿠폰이 들어 있어야 해서, 개발용 데이터에 쿠폰 세 개를 넣을게요.",
  goesOn: "주문 완료 화면의 합계 아래에 할인 금액을 넣었어요. 이제 테스트로 확인할게요.",
};
const ANSWER = `${COUPON.lead} 할인은 상품 합계에서만 빼고 배송비에는 닿지 않게 했어요. 무료 배송 주문에서 합계가 0보다 작아지는 문제가 테스트에서 나와, 0 아래로는 내려가지 않게 막았어요.

- 두 번째 쿠폰을 넣으면 먼저 쓴 쿠폰이 빠지고, 무엇이 빠졌는지 입력칸 아래에 알려요.
- 기간이 지난 쿠폰은 합계를 바꾸지 않고 이유를 보여 줘요.
- 쿠폰을 지우면 합계가 원래대로 돌아와요.

쿠폰 규칙은 \`src/coupon/rules.ts\` 한 곳에 모았어요. 종류를 늘릴 때는 거기만 고치면 돼요.`;
const told = (...lines: string[]): Report["did"] => ({ kind: "told", lines: lines.map((text) => ({ text, names: [] })) });
const REPORT: Report = {
  did: told("쿠폰 하나로 상품 합계를 깎는 규칙"),
  notChecked: told("브라우저에서 쿠폰을 직접 넣어 보지 않았어요", "휴대폰 너비에서 입력칸이 어떻게 보이는지 보지 않았어요"),
  leftOut: told("주문 완료 화면의 합계에는 아직 할인이 안 보여요"),
  decided: told("새 쿠폰을 넣으면 먼저 쓴 쿠폰을 대신하게 했어요"),
  whole: "yes",
};
const said = (text: string, report: Report | null = null): LineBody => ({ kind: "words", text: report ? `${text}\n\nDid: -` : text, shown: null, told: report && { others: text, report }, heard: { kind: "whole" } });

const SEED = "pnpm db:seed coupons";
const TEST = "pnpm test cart";
const TOOK_S = 328;

export type CouponStands = "answered" | "works" | "asks" | "failed";

/** The story as far as `stands`: over, in its second turn, at its question, or over with the failed test. `task`: whose end it is. */
export function couponStory(stands: CouponStands, { task, nowMs = Date.now() }: { task: string; nowMs?: number }) {
  const isShort = stands === "failed";
  const endsAfter = { answered: TOOK_S + 20, works: TOOK_S + 60, asks: 330, failed: 190 }[stands];
  const start = nowMs - endsAfter * 1_000;
  const at = (seconds: number, from = start) => new Date(from + seconds * 1_000).toISOString();
  const lines: TalkLine[] = [];
  const add = (body: LineBody, seconds: number, turn = "one", from = start) => lines.push({ id: `${turn}-${lines.length}`, turn, saidAt: at(seconds, from), body });
  const did = (of: ReturnType<typeof step>, from: number, to: number, state: StepState = "done") => add(stepBody(of, state, at(from), at(to)), from);
  const read = (file: string) => step("Read", "read", file);
  const change = (file: string, added: number, removed: number) => step("Edit", "change", file, { changed: { added, removed } });
  const run = (command: string) => step("Bash", "run", command);

  add(person(COUPON.first), 0);
  add(said("합계와 쿠폰을 계산하는 곳부터 볼게요."), 4);
  did(read("src/cart/total.ts"), 6, 8);
  did(read("src/cart/CartPage.tsx"), 9, 11);
  did(read("src/coupon/rules.ts"), 12, 14);
  did(step("Grep", "search", "applyCoupon"), 16, 19);
  add(said("할인은 규칙 파일 한 곳에서 계산하고, 화면에는 결과만 넘길게요."), 30);
  did(change("src/coupon/rules.ts", 18, 4), 41, 44);
  did(change("src/cart/total.ts", 22, 9), 58, 62);
  did(change("src/cart/CartPage.tsx", 31, 6), 84, 89);
  did(change("src/cart/CouponField.tsx", 64, 0), 112, 118);
  add(said("장바구니 테스트를 돌려 볼게요."), 120);
  did(run(TEST), 121, 158, "failed");
  const runs: CheckRun[] = isShort ? [{ kind: "test", command: TEST, beganAt: at(121), endedAt: at(158), editsFirst: false, outcome: { kind: "failed", tests: 1 } }] : [{ kind: "test", command: TEST, beganAt: at(270), endedAt: at(305), editsFirst: false, outcome: { kind: "passed", tests: 24 } }];
  const turns: TalkTurn[] = [turnOf("one", at(0))];
  const over = (seconds: number) => Object.assign(turns[0]!, { endedAt: at(seconds), ended: { kind: "whole" }, files: 5, added: 166, removed: 20 });
  if (isShort) {
    add(said("쿠폰 계산은 넣었지만 테스트 하나가 실패해서, 무료 배송 주문은 아직 맞지 않아요.", { ...REPORT, leftOut: told("무료 배송 주문에서 합계가 0보다 작아지는 문제"), notChecked: { kind: "said-none" }, decided: { kind: "said-none" } }), 168);
    over(170);
  } else {
    add(said("무료 배송 주문에서 합계가 0보다 작아져서 아래를 막았어요."), 164);
    did(read("src/shipping.ts"), 166, 168);
    did(change("src/cart/total.ts", 3, 1), 183, 186);
    did(change("src/cart/total.test.ts", 28, 0), 205, 210);
    add(said(COUPON.seeds), 212);
  }
  const asks: TaskAsk[] = stands === "asks" ? [{ id: "ask-seed", task, terminal: ASKING_TERMINAL, askedAt: at(214), elsewhere: null, what: { kind: "command", command: SEED, description: null, inBackground: false, limitMs: null, others: [] } }] : [];
  if (stands === "answered" || stands === "works") {
    did(run(SEED), 214, 266);
    add({ kind: "answer", step: lines.at(-1)!.id, helper: null, asked: { kind: "leave", step: run(SEED) }, answer: { kind: "allowed" } }, 262);
    did(run(TEST), 270, 305);
    add(said(ANSWER, REPORT), 326);
    over(TOOK_S);
  }
  if (stands === "works") {
    const second = nowMs - 41_000;
    turns.push(turnOf("two", at(0, second)));
    add(person(COUPON.second), 0, "two", second);
    add(stepBody(read("src/order/OrderDone.tsx"), "done", at(4, second), at(6, second)), 4, "two", second);
    add(stepBody(change("src/order/OrderDone.tsx", 9, 2), "done", at(22, second), at(26, second)), 22, "two", second);
    add(said(COUPON.goesOn), 28, "two", second);
    add(stepBody(run("pnpm test order"), "runs", at(29, second), null), 29, "two", second);
  }
  const talk: TalkView = {
    hears: "yes", lastHeardAt: at(0, nowMs), asksFirst: null, stands: stands === "failed" ? "answered" : stands, runsWith: { mode: "default", model: null }, notBegun: null,
    turns, hasUnheardPast: false, letGo: 0, earlier: 0, lines, asks: asks.map((ask) => openAskOf(ask)), sending: null, stopping: null,
  };
  const last = lines.findLast(({ body }) => body.kind === "words" && body.told !== null)?.body;
  const ends: TaskEnd[] = last?.kind !== "words" || last.told === null ? [] : [{
    task, report: "yes", checks: { runs, commands: 4, heard: "all", tookAwayAt: null, editedAt: at(isShort ? 118 : 210) },
    came: { id: "end", at: turns[0]!.endedAt!, how: { kind: "at-rest", stillRuns: "nothing" }, told: { kind: "report", report: last.told.report }, settled: stands === "works" ? "read" : "not", since: stands === "works" ? "went-on" : "nothing", lastEnded: null },
  }];
  const files = couponFiles(at(100));
  return { talk, asks, ends, files: stands === "works" ? [...files, fileIn("src/order/OrderDone.tsx", rowsOf([...many("+", 9), ...many("-", 2)]), { changedAt: at(26, nowMs - 41_000) })] : files };
}

const many = (sign: string, count: number) => Array.from({ length: count }, (_, at) => `${sign}line ${at}`);
const FILES: [string, number, number][] = [["src/cart/CartPage.tsx", 31, 6], ["src/cart/CouponField.tsx", 64, 0], ["src/cart/total.test.ts", 28, 0], ["src/cart/total.ts", 25, 10], ["src/coupon/rules.ts", 18, 4]];
export const couponFiles = (changedAt: string) => FILES.map(([path, added, removed]) => fileIn(path, rowsOf([...many("+", added), ...many("-", removed)]), { changedAt }));
