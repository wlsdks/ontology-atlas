import { expect, type Locator, type Page } from "@playwright/test";

import type { StartedTask } from "../../src/shared/lib/started-work/started-work-link";
import type { TaskAsk } from "../../src/shared/contract/task-asks";

import { FIVE, monitorWorld } from "./monitor-sessions-fixture";
import { changesOf, SHOP, SHOP_TEXTS } from "./work-file-fixture";
import { inAtlas, taskOf, workRows } from "./work-screen-fixture";
import { openWorkStatus } from "./work-status-bridge";

type What = TaskAsk["what"];
const command = (text: string, description: string, patch: Partial<Extract<What, { kind: "command" }>> = {}): What => ({ kind: "command", command: text, description, inBackground: false, limitMs: null, others: [], ...patch });
const question = (text: string, options: [string, string][], takesSeveral = false) => ({ text, takesSeveral, options: options.map(([label, description]) => ({ label, description })) });

const CASES = Array.from({ length: 96 }, (_, index) => `    (${41_000 + index * 1_250}, ${[0, 2_000, 5_000, 9_000][index % 4]}, ${41_000 + index * 1_250 >= 50_000 ? 0 : 3_000}),`);
const BEFORE = ["export function total(items, coupon = 0) {", "  const paid = subtotal - coupon;", "  const shipping = paid >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;", "  return paid + shipping;", "}"];
const PLAN = `# Free shipping before the coupon

The limit is met by the price of what is in the basket. A coupon no longer pushes an order under it.

1. \`src/total.mjs\`: compare \`subtotal\` with \`FREE_SHIPPING_OVER\`, not \`paid\`.
2. \`src/total.test.mjs\`: add an order of 52,000 with a coupon of 5,000. It ships free.

## What stays

${Array.from({ length: 14 }, (_, index) => `- Page ${index + 1} of the shop reads the total as it does today, and none of its words change.`).join("\n")}

## If it goes wrong

The change is one comparison. Taking it back is one commit.`;

/** What an agent can ask, each kind with real length. */
export const WANTS = {
  command: command("pnpm exec playwright test tests/checkout --project=webkit --update-snapshots", "Take the checkout page's pictures again in WebKit"),
  chain: command("git fetch origin && git reset --hard origin/main && rm -rf test-results .cache/snapshots && pnpm install --frozen-lockfile", "Bring the main copy up to date", { inBackground: true, limitMs: 600_000, others: [{ name: "dangerouslyDisableSandbox", value: "true" }] }),
  long: command(["python3 - <<'PY'", "ORDERS = [", ...CASES, "]", "for price, coupon, fee in ORDERS:", "    print(price, coupon, fee)", "PY"].join("\n"), "Write the sample orders again and run the tests"),
  edit: { kind: "edit", file: "src/total.mjs", before: BEFORE.join("\n"), after: [...BEFORE.slice(0, 2), "  // The limit is met by what is in the basket, before the coupon.", "  const shipping = subtotal >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;", ...BEFORE.slice(3)].join("\n"), everywhere: false, others: [] },
  write: { kind: "write", file: "docs/free-shipping.md", text: "# Free shipping\n\nAn order ships free from 50,000, counted before any coupon.\n\n- Fee under the limit: 3,000\n", others: [] },
  tool: { kind: "tool", name: "mcp__tickets__create_ticket", fields: [{ name: "project", value: "shop" }, { name: "body", value: "The rule changed on 25 December. The page under /help/shipping needs new wording.\nSee src/total.mjs." }, { name: "labels", value: '["docs","checkout"]' }] },
  plan: { kind: "plan", plan: PLAN },
  choice: { kind: "choice", questions: [question("Which price should meet the free shipping limit when a coupon is used?", [["Before the coupon", "52,000 with a coupon of 5,000 ships free. Matches what the basket shows."], ["After the coupon", "The same order pays 3,000. This is how it works today."], ["Before, for members only", "Needs the customer's level at checkout, which the total does not have yet."]])] },
  choiceKo: { kind: "choice", questions: [question("쿠폰을 쓸 때 무료 배송 기준은 어느 금액으로 볼까요?", [["쿠폰 빼기 전", "52,000원에 5,000원 쿠폰을 써도 무료 배송이에요. 장바구니에 보이는 금액과 같아요."], ["쿠폰 뺀 뒤", "같은 주문에 배송비 3,000원이 붙어요. 지금 방식이에요."]])] },
  four: { kind: "choice", questions: [
    question("Which price should meet the free shipping limit when a coupon is used?", [["Before the coupon", "52,000 with a coupon of 5,000 ships free."], ["After the coupon", "The same order pays 3,000. This is how it works today."]]),
    question("Which browsers should the new pictures cover?", [["WebKit", "What Mac and iPhone customers see."], ["Chromium", "Most orders come from here."], ["Firefox", "Adds about 4 minutes to each run."]], true),
    question("The receipt mail has its own copy of the rule. What should happen to it?", [["Change it too", "Both say the same from the first day."], ["Leave it for a second change", "Mails are wrong until then."]]),
    question("What should the help page say?", [["Before discounts", "Short, and the word the basket uses."], ["Before coupons", "Exact, but sales prices raise questions."]]),
  ] },
} satisfies Record<string, What>;

const SAMPLE = inAtlas({ ...FIVE[1]!, branch: "fix/free-shipping", name: "Free shipping before the coupon", state: "waitingApproval" });
export const ASKING_TERMINAL = `terminal-${SAMPLE.pid}`;
const TASK = "fix-free-shipping";

export const askOf = (kind: keyof typeof WANTS, patch: Partial<TaskAsk> = {}): TaskAsk => ({
  id: `ask-${kind}`, task: TASK, terminal: ASKING_TERMINAL, askedAt: new Date().toISOString(), elsewhere: kind === "chain" ? "/Users/dana/dev/shop" : null, tool: "Bash", isAtlas: false, arguments: { json: "{}", isCut: false }, what: WANTS[kind], ...patch,
});

const N = "\r\n";
const [DIM, CYAN, PLAIN] = ["\x1b[90m", "\x1b[36m", "\x1b[0m"];
/** The same question as Claude Code draws it, its cursor on the first answer, low in a terminal that is full or right at the top of a young one. */
export const askingScreen = (isYoung: boolean) => [
  ...(isYoung ? [] : [...Array(30).fill(""), ...Array.from({ length: 14 }, (_, index) => `● Read src/page-${index + 1}.mjs`)]),
  "● The totals are right. The checkout page's pictures still show the old fee, so I'll take them again.", "", `${CYAN}${"─".repeat(76)}${PLAIN}`,
  ` ${CYAN}Bash command${PLAIN}`, "", "   pnpm exec playwright test tests/checkout --project=webkit --update-snapshots", `   ${DIM}Take the checkout page's pictures again in WebKit${PLAIN}`, "",
  " Do you want to proceed?", ` ${CYAN}❯ 1. Yes${PLAIN}`, "   2. Yes, and don't ask again for: pnpm exec playwright test *", "   3. No", "", ` ${DIM}Esc to cancel · Tab to amend${PLAIN}`,
].join(N) + "\x1b[4A";

/** Work, open on a task whose agent asks, among others that are at work. */
export async function openAsking(page: Page, { width, height, locale = "en", asks, isYoung = false }: { width: number; height: number; locale?: "en" | "ko" | "ja" | "zh"; asks: TaskAsk[]; isYoung?: boolean }): Promise<StartedTask> {
  const nowMs = Date.now();
  const samples = [inAtlas(FIVE[0]!), SAMPLE, inAtlas(FIVE[2]!)];
  const world = monitorWorld(nowMs, samples);
  const tasks = samples.map((sample) => taskOf(nowMs, sample));
  const task = tasks[1]!;
  await openWorkStatus(page, world.rows, world.activity, { system: "macos", width, height, locale, sessions: world.sessions, tasks, asks, changes: changesOf(task.id, SHOP), files: SHOP_TEXTS, output: { [ASKING_TERMINAL]: askingScreen(isYoung) } });
  await workRows(page).filter({ hasText: SAMPLE.name! }).getByRole("button").first().click();
  await page.getByTestId("work-agent").locator(".xterm-screen").waitFor();
  // The strip of a start stands over the page until the folder is read, and an answer that has just moved takes no press.
  await expect.poll(async () => (await page.getByTestId("work-agent").boundingBox())?.y).toBe(44);
  return task;
}

/** Presses `keys` the moment the keyboard comes to `field`, as the second of two quick taps does. */
export const tapOnFocus = (field: Locator, keys: Record<string, number>) => field.evaluate((element, codes) => {
  element.addEventListener("focus", () => requestAnimationFrame(() => {
    for (const [key, keyCode] of Object.entries(codes)) document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, keyCode, bubbles: true, cancelable: true }));
  }), { once: true });
}, keys);
