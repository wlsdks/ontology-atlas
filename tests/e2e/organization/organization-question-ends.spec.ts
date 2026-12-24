import { expect, test, type Page } from "@playwright/test";

import type { LibraryWorkHarness } from "../library-work-harness";
import { FIXTURE_DELIVERABLES, FIXTURE_FLOW, FIXTURE_OVERVIEW } from "./organization-bridge";
import { openWithAgent } from "./organization-screen-harness";
import { waitFrames } from "../settle";

/**
 * A question typed beside Organization, Measures, Flow or Deliverables ends while the person is
 * elsewhere: its card says so and leads back to the screen it was asked on.
 */

const STANDUP = "sources/2026-11-25-standup.md";
const QUESTION = "Who decides a refund above 500?";
const ANSWER = "The claims team lead does.";
/** Taller than the conversation's own window, so coming back can land away from the answer. */
const LONG_ANSWER = Array.from({ length: 30 }, (_, line) => `Line ${line + 1} of what the sources say.`).join("\n\n");
const WORKS = (FIXTURE_FLOW as unknown as { processes: Array<{ slug: string; title: string }> }).processes
  .filter(({ slug }) => !FIXTURE_OVERVIEW.documents.some((document) => document.slug === slug))
  .map(({ slug, title }) => ({ ...FIXTURE_OVERVIEW.documents[0]!, slug, type: "work", title, relations: [] }));
const OVERVIEW = { ...FIXTURE_OVERVIEW, sourcesUnread: [STANDUP], documents: [...FIXTURE_OVERVIEW.documents, ...WORKS] };

const chat = (page: Page) => page.getByTestId("organization-agent-dock").getByTestId("acp-chat-panel");
const card = (page: Page) => page.locator('[data-testid="work-run-card"][data-state="open"]');
const sent = async (page: Page, harness: LibraryWorkHarness, method: string) =>
  (await harness.snapshot(page)).calls.filter((call) => call.method === method).length;

async function go(page: Page, screen: string) {
  await page.getByTestId(`app-nav-rail-item-${screen}`).click();
  await expect(page).toHaveURL(new RegExp(`/en/${screen}/`));
}

async function ask(page: Page, harness: LibraryWorkHarness, question: string) {
  const before = await sent(page, harness, "session/prompt");
  await chat(page).getByRole("textbox").fill(question);
  await page.getByTestId("acp-chat-send").click();
  await expect.poll(() => sent(page, harness, "session/prompt")).toBe(before + 1);
}

/** Opens the screen's conversation by the action that sends a request, and lets that request end. */
async function openConversation(page: Page, harness: LibraryWorkHarness, press: (page: Page) => Promise<void>) {
  await press(page);
  await expect.poll(() => sent(page, harness, "session/prompt"), { timeout: 30_000 }).toBe(1);
  await harness.answer(page, LONG_ANSWER);
  await expect(chat(page)).toHaveAttribute("data-acp-status", "ready");
}

const transcriptTop = (page: Page) => page.getByTestId("acp-chat-transcript").evaluate((list) => list.scrollTop);

const readSources = (page: Page) => page.getByTestId("organization-read-sources").click();

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
});

for (const [name, screen, elsewhere, press] of [
  ["Organization", "organization", "flow", readSources],
  ["Measures", "measures", "organization", (page: Page) => page.getByTestId("measures-find-more").click()],
  ["Flow", "flow", "measures", (page: Page) => page.getByTestId("flow-find").click()],
  ["Deliverables", "deliverables", "flow", async (page: Page) => {
    await page.getByTestId("deliverables-write").first().click();
    await page.getByTestId("deliverables-write-kind").first().click();
  }],
] as const) {
  test(`a question typed beside ${name} has a card while the person is away, for its answer and for its Stop`, async ({ page }) => {
    const harness = await openWithAgent(page, OVERVIEW);
    if (screen !== "organization") await go(page, screen);
    await openConversation(page, harness, press);

    await ask(page, harness, QUESTION);
    await expect(card(page)).toHaveCount(0);
    await go(page, elsewhere);
    await expect(card(page)).toContainText(QUESTION);
    await harness.answer(page, ANSWER);
    await expect(card(page).getByTestId("work-run-title")).toHaveText("The answer is ready");
    await card(page).getByTestId("work-run-open-conversation").click();
    await expect(page).toHaveURL(new RegExp(`/en/${screen}/`));
    await expect(chat(page).getByText(ANSWER)).toBeInViewport();
    await expect(card(page)).toHaveCount(0);

    await ask(page, harness, "And who should know of it?");
    await go(page, elsewhere);
    await card(page).getByTestId("work-run-stop").click();
    await expect.poll(() => sent(page, harness, "session/cancel"), { message: "Stop on the card reaches the agent" }).toBe(1);
    await expect(card(page)).toHaveCount(0);
  });
}

const door = (page: Page) => page.getByTestId("organization-open-conversation");

test("the conversation opens again from its button on each of the four screens, at its answer, and sends nothing", async ({ page }) => {
  // An idle conversation closes with its screen; the next one asks the agent to tell it again.
  const harness = await openWithAgent(page, OVERVIEW, {}, undefined, { listsConversations: true });
  await openConversation(page, harness, readSources);
  await expect(door(page)).toHaveAttribute("aria-expanded", "true");
  await door(page).click();
  await expect(page.getByTestId("organization-agent-dock-frame")).toHaveAttribute("data-dock-state", "put-away");

  for (const screen of ["organization", "measures", "flow", "deliverables"]) {
    if (screen !== "organization") await go(page, screen);
    for (const press of ["first", "second"]) {
      await expect(door(page), `${screen}, before the ${press} press`).toHaveAttribute("aria-expanded", "false");
      await door(page).click();
      await expect(chat(page).getByText("Line 30 of what the sources say."), `${screen}, ${press} press`).toBeInViewport();
      await expect(chat(page).locator('[data-user-request="app-written"]'), "a request Atlas wrote is one short line, told again or not").toHaveText("Read 1 new source");
      await door(page).click();
      await expect(page.getByTestId("organization-agent-dock-frame")).toHaveAttribute("data-dock-state", "put-away");
    }
  }
  expect(await sent(page, harness, "session/prompt"), "opening a conversation asks the agent nothing").toBe(1);
});

test("a turn started on one screen marks the button on another until it ends", async ({ page }) => {
  const harness = await openWithAgent(page, OVERVIEW);
  await readSources(page);
  await expect.poll(() => sent(page, harness, "session/prompt"), { timeout: 30_000 }).toBe(1);
  await expect(door(page), "an open dock shows the turn itself").not.toHaveAttribute("data-agent-running", "true");
  const width = (await door(page).boundingBox())!.width;

  await go(page, "flow");
  await expect(door(page)).toHaveAttribute("data-agent-running", "true");
  await expect(door(page)).toHaveAccessibleName(/is still working/);
  expect((await door(page).boundingBox())!.width, "the dot takes the icon's place").toBe(width);
  await harness.answer(page, ANSWER);
  await expect(door(page)).not.toHaveAttribute("data-agent-running", "true");
  await door(page).click();
  await expect(chat(page).getByText(ANSWER)).toBeInViewport();
});

test("a request to fix a file's form still knows its file after the person left and came back by the button", async ({ page }) => {
  const [broken] = FIXTURE_DELIVERABLES.items.filter((item) => item.problem !== null);
  // A name only this request may write: any other turn writes the names the screen makes.
  const path = "deliverables/handover notes.md";
  const table = { items: FIXTURE_DELIVERABLES.items.map((item) => (item === broken ? { ...item, path } : item)), documents: { ...FIXTURE_DELIVERABLES.documents, [path]: { ...FIXTURE_DELIVERABLES.documents[broken!.path]!, path } } };
  const harness = await openWithAgent(page, OVERVIEW, { deliverables: table }, { permissionFile: path, permissionText: "---\ntype: field-note\n---\n" });
  await go(page, "deliverables");
  await page.locator(`[data-testid="deliverable-row"][data-path="${path}"]`).click();
  await page.getByTestId("deliverable-fix-shape").first().click();
  await expect.poll(() => sent(page, harness, "session/prompt"), { timeout: 30_000 }).toBe(1);
  await go(page, "flow");
  await door(page).click();
  await expect(page).toHaveURL(/\/en\/deliverables\//);
  await harness.read(page);
  await harness.wait(page);
  await expect(page.getByTestId("acp-permission-card"), "the person is asked; the write is not refused for them").toContainText(path);
});

test("a reader who left the end of the conversation comes back to the line they were on", async ({ page }) => {
  const harness = await openWithAgent(page, OVERVIEW);
  await openConversation(page, harness, readSources);
  await ask(page, harness, QUESTION);
  await page.getByTestId("acp-chat-transcript").hover();
  await page.mouse.wheel(0, -200);
  await expect(page.getByTestId("acp-chat-jump-latest")).toBeVisible();
  await waitFrames(page, 2);
  const line = await transcriptTop(page);
  expect(line, "the reader is between the start and the end").toBeGreaterThan(100);

  await go(page, "flow");
  await harness.answer(page, ANSWER);
  await card(page).getByTestId("work-run-open-conversation").click();
  await expect.poll(() => transcriptTop(page)).toBe(line);
  await page.getByTestId("acp-chat-jump-latest").click();
  await expect(chat(page).getByText(ANSWER)).toBeInViewport();
});

/**
 * Ends the turn from inside the page while its screen is being left: at the `press`, while the screen
 * fades out, or at the `address`, once the router names the next screen and the old one still stands.
 */
async function answerWhileLeaving(page: Page, moment: "press" | "address", text: string) {
  await page.evaluate(({ moment, text }) => {
    const probe = window as unknown as { __answeredOver?: boolean; __atlasLibraryWorkHarness: { answer(text: string): void } };
    const answer = () => {
      probe.__answeredOver = document.querySelector('[data-testid="organization-agent-dock"]') !== null;
      probe.__atlasLibraryWorkHarness.answer(text);
    };
    if (moment === "press") {
      // Bubbling to the document, so the rail's own handler has begun the navigation first.
      document.addEventListener("click", () => queueMicrotask(answer), { once: true });
      return;
    }
    const push = window.history.pushState;
    window.history.pushState = function (...args: Parameters<History["pushState"]>) {
      push.apply(window.history, args);
      window.history.pushState = push;
      queueMicrotask(answer);
    };
  }, { moment, text });
}

for (const moment of ["press", "address"] as const) {
  test(`an answer that lands as its screen is left, at the ${moment}, has its card and brings the reader back to their line`, async ({ page }) => {
    const harness = await openWithAgent(page, OVERVIEW);
    await openConversation(page, harness, readSources);
    await ask(page, harness, QUESTION);
    await page.getByTestId("acp-chat-transcript").hover();
    await page.mouse.wheel(0, -200);
    await expect(page.getByTestId("acp-chat-jump-latest")).toBeVisible();
    const line = await transcriptTop(page);
    expect(line, "the reader is between the start and the end").toBeGreaterThan(100);

    await answerWhileLeaving(page, moment, ANSWER);
    await go(page, "flow");
    expect(await page.evaluate(() => (window as unknown as { __answeredOver?: boolean }).__answeredOver), "the answer missed the moment its screen still stood").toBe(true);
    await expect(card(page).getByTestId("work-run-title")).toHaveText("The answer is ready");
    await card(page).getByTestId("work-run-open-conversation").click();
    await expect(chat(page).getByText(ANSWER)).toBeAttached();
    await expect.poll(() => transcriptTop(page)).toBe(line);
  });
}

test("an empty screen says the sources are being read only while they are, not while a question runs", async ({ page }) => {
  const harness = await openWithAgent(page, OVERVIEW, { flow: { ...FIXTURE_FLOW, processes: [], withoutSteps: [] } });
  const reading = page.locator("[data-organization-reading]");
  await readSources(page);
  await expect.poll(() => sent(page, harness, "session/prompt"), { timeout: 30_000 }).toBe(1);
  await go(page, "flow");
  await expect(reading).toBeVisible();
  await harness.answer(page, "Done.");
  await expect(reading).toHaveCount(0);

  await card(page).getByTestId("work-run-open-conversation").click();
  await ask(page, harness, QUESTION);
  await go(page, "flow");
  await expect(card(page)).toContainText(QUESTION);
  await expect(page.getByTestId("flow-none")).toBeVisible();
  await expect(reading).toHaveCount(0);
});
