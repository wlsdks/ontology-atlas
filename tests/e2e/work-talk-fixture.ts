import { expect, type Page } from "@playwright/test";

import type { AskedQuestion, EarlierLines, KeptDetail, LineBody, OpenAsk, Step, StepState, TalkChange, TalkLine, TalkTurn, TalkView, TaskAsk } from "../../src/shared/contract/task-asks";
import type { StartedTask } from "../../src/shared/lib/started-work/started-work-link";
import { taken } from "../../src/shared/lib/agent-chat/talk/talk-view";

import { FIVE, monitorWorld, type SampleSession } from "./monitor-sessions-fixture";
import { askingScreen } from "./work-asks-fixture";
import { changesOf, SHOP, SHOP_TEXTS } from "./work-file-fixture";
import { inAtlas, taskOf, workRows } from "./work-screen-fixture";
import { openWorkStatus, talkBecame, type OpenOptions } from "./work-status-bridge";

export const AGENT_TERMINAL = `terminal-${FIVE[1]!.pid}`;
const MINUTE = 60_000;
const at = (ms: number) => new Date(ms).toISOString();

export const step = (tool: string, does: Step["does"], about: string, patch: Partial<Step> = {}): Step => ({
  tool, isAtlas: false, does, files: does === "change" || does === "read" ? [about] : [], command: does === "run" ? about : null, description: null, changed: null, helper: null, isCut: false, ...patch,
});
export const stepBody = (of: Step, state: StepState, startedAt: string | null, endedAt: string | null, returned: "nothing" | "kept" = "nothing"): LineBody => ({ kind: "step", step: of, state, startedAt, endedAt, returned, heldBack: null, notes: [] });
export const words = (text: string, shown: string | null = null): LineBody => ({ kind: "words", text, shown, told: null, heard: { kind: "whole" } });
export const person = (text: string): LineBody => ({ kind: "person", text, added: null, written: "elsewhere" });
export const turnOf = (id: string, startedAt: string, patch: Partial<TalkTurn> = {}): TalkTurn => ({ id, startedAt, askedAt: startedAt, endedAt: null, ended: null, files: 0, added: 0, removed: 0, uncounted: 0, undo: null, ...patch });

const EN = {
  name: "Free shipping before the coupon",
  first: "A coupon takes free shipping away. An order of 50,000 or more before the coupon should ship free. Fix the tests with it.",
  begins: "I'll start with where the shipping fee is worked out.",
  found: `Found it. Checkout compares the free shipping limit with the price **after** the coupon. The same rule is written in three places, and two of them are wrong.

| Place | File | Limit is met by | Should be |
|---|---|---|---|
| Basket | \`src/basket.mjs\` | before the coupon | before the coupon |
| Checkout | \`src/total.mjs\` | after the coupon | before the coupon |
| Receipt mail | \`src/mail/receipt.mjs\` | after the coupon | before the coupon |

I changed checkout first, as you asked.

\`\`\`js
const paid = subtotal - coupon;
const shipping = subtotal >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;
\`\`\``,
  checkout: `Checkout now decides free shipping by the price before the coupon. An order of 52,000 with a coupon of 5,000 pays no fee. That case is a test now, and all 214 tests pass.

I left the receipt mail as it is, because you did not ask for it. Until it changes, checkout ships free while the mail says 3,000 for shipping.`,
  second: "Change the mail to the same rule. The help page too.",
  looks: "I'll look for every place in the mail and the help page that uses this rule.",
  mail: `The mail no longer works the price out by itself. It takes what \`total()\` gives back, so the next change of the rule is made in one place.

One test failed at first. An order without a coupon has \`coupon\` as \`null\`, which I had missed. It now counts as 0.`,
  pictures: "The checkout page's pictures still show the old fee. I'll take them again in WebKit.",
  done: `The mail and the help page now follow the same rule as checkout.

- **Receipt mail**: an order of 52,000 with a coupon of 5,000 goes out with "Shipping 0".
- **Help page**: "Orders of 50,000 or more before coupons ship free."
- **Tests**: all 228 pass. 14 of them are new.

Mails that already went out do not change. The checkout page's pictures still show the old fee and have to be taken again.`,
  picked: [["Which price should meet the free shipping limit when a coupon is used?", "Before the coupon"], ["What should the help page say?", "Before discounts"]],
  reason: "Not now. Those pictures belong to another change.",
};
const KO: typeof EN = {
  name: "쿠폰 빼기 전 금액으로 무료 배송",
  first: "쿠폰을 쓰면 무료 배송이 풀려. 쿠폰 빼기 전 금액이 50,000원 이상이면 무료여야 해. 테스트도 같이 고쳐 줘.",
  begins: "배송비를 어디서 계산하는지부터 볼게요.",
  found: `원인을 찾았어요. 결제가 무료 배송 기준을 **쿠폰을 뺀 뒤 금액**과 비교해요. 같은 규칙이 세 곳에 따로 적혀 있고, 그중 두 곳이 틀렸어요.

| 곳 | 파일 | 지금 기준 | 맞는 기준 |
|---|---|---|---|
| 장바구니 | \`src/basket.mjs\` | 쿠폰 빼기 전 | 쿠폰 빼기 전 |
| 결제 | \`src/total.mjs\` | 쿠폰 뺀 뒤 | 쿠폰 빼기 전 |
| 영수증 메일 | \`src/mail/receipt.mjs\` | 쿠폰 뺀 뒤 | 쿠폰 빼기 전 |

부탁하신 결제부터 고쳤어요.

\`\`\`js
const paid = subtotal - coupon;
const shipping = subtotal >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;
\`\`\``,
  checkout: `결제가 이제 쿠폰 빼기 전 금액으로 무료 배송을 정해요. 52,000원 주문에 5,000원 쿠폰을 쓰면 배송비가 0원이에요. 이 경우를 테스트로 넣었고, 테스트 214개가 모두 통과했어요.

영수증 메일은 고치지 않았어요. 부탁하신 범위 밖이라 먼저 여쭤볼게요. 그대로 두면 결제는 무료인데 메일에는 배송비 3,000원이 적혀요.`,
  second: "메일도 같은 기준으로 바꿔 줘. 도움말 문구도 맞춰 주고.",
  looks: "메일과 도움말에서 이 규칙을 쓰는 곳을 모두 찾을게요.",
  mail: `메일은 금액을 직접 계산하지 않고 \`total()\`이 돌려준 값을 쓰도록 바꿨어요. 이러면 다음에 규칙이 바뀌어도 한 곳만 고치면 돼요.

첫 시도에서 테스트 1개가 실패했어요. 쿠폰이 없는 주문은 \`coupon\`이 \`null\`로 오는데 그 경우를 빠뜨렸고, 지금은 0원으로 봐요.`,
  pictures: "결제 화면 그림이 아직 예전 배송비를 보여 줘요. WebKit에서 다시 찍을게요.",
  done: `메일과 도움말을 결제와 같은 기준으로 맞췄어요.

- **영수증 메일**: 52,000원에 5,000원 쿠폰을 쓴 주문이 "배송비 0원"으로 나가요.
- **도움말**: "쿠폰을 쓰기 전 금액이 50,000원 이상이면 무료로 배송해요."
- **테스트**: 228개가 모두 통과했어요. 새로 넣은 것은 14개예요.

이미 나간 메일은 바뀌지 않아요. 결제 화면 그림은 아직 예전 그림이라 다시 찍어야 해요.`,
  picked: [["쿠폰을 쓸 때 무료 배송 기준은 어느 금액으로 볼까요?", "쿠폰 빼기 전"], ["도움말에는 뭐라고 적을까요?", "할인 전 금액"]],
  reason: "지금은 말고요. 그 그림은 다른 작업에서 다뤄요.",
};
export const SAID = { en: EN, ko: KO };
export type TalkLocale = keyof typeof SAID;

export const PICTURES = "pnpm exec playwright test tests/checkout --project=webkit --update-snapshots";
export const FAILED_STEP = "s-mail-test";
export const OUTPUT = ` FAIL  src/mail/receipt.test.mjs > receipt > order without a coupon
AssertionError: expected 'NaN' to be '55,000'

 - Expected  "55,000"
 + Received  "NaN"

  src/mail/receipt.test.mjs:41:32
     39|   const mail = receipt({ items: ITEMS, coupon: null });
     40|
     41|   expect(mail.paid).toBe("55,000");
       |                     ^

 Test Files  1 failed | 3 passed (4)
      Tests  1 failed | 27 passed (28)`;
export const STEP_DETAILS: Record<string, KeptDetail> = {
  [FAILED_STEP]: { given: null, returned: { text: OUTPUT, shows: { kind: "end", lines: 14, of: 412 } } },
  "s-test": { given: null, returned: { text: "214 passed", shows: { kind: "all" } } },
};

/** Two turns of one piece of work, the second still going on. */
export function shopTalk(locale: TalkLocale, nowMs = Date.now()): TalkView {
  const said = SAID[locale];
  const start = nowMs - 22 * MINUTE;
  let clock = start;
  const lines: TalkLine[] = [];
  const add = (turn: string, id: string, body: LineBody) => lines.push({ id, turn, saidAt: at((clock += 1_000)), body });
  const steps = (turn: string, each: [string, Step, number, StepState?, boolean?][]) => {
    for (const [id, of, tookS, state = "done", isKept = false] of each) {
      const from = clock + 1_000;
      add(turn, id, stepBody(of, state, at(from), at(from + tookS * 1_000), isKept ? "kept" : "nothing"));
      clock += tookS * 1_000;
    }
  };
  const read = (id: string, file: string): [string, Step, number] => [id, step("Read", "read", file), 1];
  const change = (file: string, added: number, removed: number) => step("Edit", "change", file, { changed: { added, removed } });
  const run = (command: string) => step("Bash", "run", command);
  add("one", "p1", person(said.first));
  add("one", "w1", words(said.begins));
  steps("one", [read("s1", "src/total.mjs"), read("s2", "src/total.test.mjs"), read("s3", "src/basket.mjs"), ["s4", run("rg -n FREE_SHIPPING_OVER src"), 2]]);
  add("one", "w2", words(said.found));
  steps("one", [["s5", change("src/total.mjs", 2, 1), 1], ["s6", change("src/total.test.mjs", 5, 0), 1], ["s-test", run("pnpm test"), 96, "done", true]]);
  add("one", "w3", words(said.checkout));
  const firstEnd = clock;
  add("two", "p2", person(said.second));
  const secondStart = clock;
  add("two", "w4", words(said.looks));
  steps("two", [
    ...["src/mail/receipt.mjs", "src/mail/receipt.test.mjs", "src/total.mjs", "docs/help/shipping.md", "src/mail/template.mjs", "src/basket.mjs", "src/mail/order.mjs", "src/mail/send.mjs", "docs/help/coupons.md", "src/coupon.mjs", "src/price.mjs", "src/order.mjs", "src/coupon.test.mjs"].map((file, index) => read(`r${index}`, file)),
    ["s7", run("rg -n 'FREE_SHIPPING_OVER|SHIPPING_FEE' src docs"), 2],
    ["s8", run("git log --oneline -8 -- src/mail"), 1],
    ["s9", change("src/mail/receipt.mjs", 4, 3), 1],
    ["s10", change("src/mail/receipt.test.mjs", 11, 0), 1],
    [FAILED_STEP, run("pnpm exec vitest run src/mail"), 21, "failed", true],
    ["s11", run("rg -n 'coupon: null' src"), 1],
    ["s12", run("pnpm exec vitest run src/mail"), 19],
    ["s13", run("pnpm exec vitest run src/mail"), 18],
  ]);
  add("two", "w5", words(said.mail));
  steps("two", [["s14", change("docs/help/shipping.md", 3, 2), 1], ["s15", run("pnpm test"), 96], ["s16", run("pnpm exec eslint src/mail src/total.mjs"), 9], read("s17", "docs/help/returns.md"), read("s18", "docs/help/index.md")]);
  add("two", "w6", words(said.pictures));
  lines.push({ id: "live", turn: "two", saidAt: at(nowMs - 72_000), body: stepBody(run(PICTURES), "runs", at(nowMs - 72_000), null) });
  return {
    hears: "yes", lastHeardAt: at(nowMs - 72_000), asksFirst: null, stands: "works", runsWith: { mode: "default", model: null }, notBegun: null,
    turns: [turnOf("one", at(start), { endedAt: at(firstEnd), ended: { kind: "whole" }, files: 2, added: 7, removed: 1 }), turnOf("two", at(secondStart), { files: 3, added: 18, removed: 5 })],
    hasUnheardPast: false, letGo: 0, earlier: 0, lines, asks: [], sending: null, stopping: null,
  };
}

const without = (lines: readonly TalkLine[], ids: readonly string[]) => lines.filter(({ id }) => !ids.includes(id));

/** The same work, its second turn over. */
export function answeredTalk(locale: TalkLocale, nowMs = Date.now()): TalkView {
  const talk = shopTalk(locale, nowMs);
  const lines = [...without(talk.lines, ["live", "w6"]), { id: "w7", turn: "two", saidAt: at(nowMs - MINUTE), body: words(SAID[locale].done) }];
  return { ...talk, stands: "answered", lines, turns: [talk.turns[0]!, { ...talk.turns[1]!, endedAt: at(nowMs - MINUTE), ended: { kind: "whole" } }] };
}

/** What stays of questions that are over: picks, a refusal with its reason, one that went back to the terminal, and a part nobody heard. */
export function recordsTalk(locale: TalkLocale, nowMs = Date.now()): TalkView {
  const talk = shopTalk(locale, nowMs);
  const questions: AskedQuestion[] = SAID[locale].picked.map(([text]) => ({ text: text!, takesSeveral: false, options: [] }));
  const line = (id: string, body: LineBody): TalkLine => ({ id, turn: "two", saidAt: at(nowMs - 4 * MINUTE), body });
  const cut = talk.lines.findIndex(({ id }) => id === "w5");
  return {
    ...talk,
    lines: [
      ...talk.lines.slice(0, cut + 1),
      line("a1", { kind: "answer", step: null, helper: null, asked: { kind: "choice", questions }, answer: { kind: "chose", picked: SAID[locale].picked.map(([, picked]) => [picked!]) } }),
      line("a2", { kind: "answer", step: null, helper: null, asked: { kind: "leave", step: step("Bash", "run", PICTURES) }, answer: { kind: "refused", reason: SAID[locale].reason } }),
      line("a3", { kind: "answer", step: null, helper: null, asked: { kind: "leave", step: step("Bash", "run", "git push origin fix/free-shipping") }, answer: { kind: "elsewhere" } }),
      line("g1", { kind: "gap", sinceAt: at(nowMs - 12 * MINUTE) }),
      ...talk.lines.slice(cut + 1),
    ],
  };
}

export const openAskOf = ({ id, askedAt, elsewhere, what }: TaskAsk, patch: Partial<OpenAsk> = {}): OpenAsk => ({ id, askedAt, answerable: "here", step: null, helper: null, elsewhere, tool: "Bash", isAtlas: false, what, offers: [], ...patch });

/** One conversation as Rust would tell it: each change goes to the page and into what a page that comes back is told. */
export function teller(page: Page, first: TalkView, terminal = AGENT_TERMINAL) {
  let now = first;
  return async (...changes: TalkChange[]) => {
    now = changes.reduce(taken, now);
    await talkBecame(page, terminal, now, changes);
  };
}

export interface TalkOpen {
  talk: TalkView;
  width?: number;
  height?: number;
  locale?: TalkLocale;
  asks?: TaskAsk[];
  before?: Record<string, EarlierLines>;
  sample?: Partial<SampleSession>;
  task?: Partial<StartedTask>;
  more?: Partial<OpenOptions>;
}

/** Work, open on a task whose agent's conversation is heard, among others that are at work. */
/** A task opens on its terminal; its conversation is one press away, and that terminal keeps the choice. */
export async function turnToTalk(page: Page): Promise<void> {
  await page.getByTestId("talk-switch-talk").click();
  await expect(page.getByTestId("talk-scroller")).toBeVisible();
}

export async function openTalk(page: Page, { talk, width = 1512, height = 900, locale = "en", asks = [], before = {}, sample = {}, task: patch = {}, more = {} }: TalkOpen): Promise<StartedTask> {
  const nowMs = Date.now();
  const samples = [inAtlas(FIVE[0]!), inAtlas({ ...FIVE[1]!, branch: "fix/free-shipping", name: SAID[locale].name, subagents: [], state: asks.length > 0 ? "waitingApproval" : talk.stands === "answered" ? "replied" : "working", ...sample }), inAtlas(FIVE[2]!)];
  const world = monitorWorld(nowMs, samples);
  const tasks = samples.map((each, index) => taskOf(nowMs, each, index === 1 ? patch : {}));
  const task = tasks[1]!;
  await openWorkStatus(page, world.rows, world.activity, { system: "macos", width, height, locale, sessions: world.sessions, tasks, asks, changes: changesOf(task.id, SHOP), files: SHOP_TEXTS, output: { [AGENT_TERMINAL]: askingScreen(false) }, talks: { [AGENT_TERMINAL]: talk }, talkBefore: before, talkSteps: STEP_DETAILS, ...more });
  await workRows(page).filter({ hasText: sample.name ?? SAID[locale].name }).getByRole("button").first().click();
  await page.getByTestId("work-agent").locator(".xterm-screen").waitFor({ state: "attached" });
  await expect.poll(async () => (await page.getByTestId("work-agent").boundingBox())?.y).toBeLessThan(110);
  if (talk.hears === "yes") await turnToTalk(page);
  return task;
}
