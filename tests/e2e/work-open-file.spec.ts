import { expect, test, type Page } from "@playwright/test";

import { changesOf, fileIn, LONG, openShop, rowOf, rowsOf, SHOP, SHOP_TEXTS, textOf, TOTAL, written } from "./work-file-fixture";
import { LEAVE_TERMINAL } from "./system-keys";
import { bridgeCalls, failOnConsoleNoise, setSessions, setTold } from "./work-status-bridge";

/**
 * A changed file over the agent's terminal, with the reads stubbed: where it stands, who has the keyboard, and that
 * the terminal under it keeps its size and every key. The rule itself is proven in `model/work/open-file.test.ts`
 * and `ui/work/file/open-file.test.tsx`.
 */

const WINDOWS = [{ width: 1440, height: 900, rows: 14, lines: 24, linesAsked: 12 }, { width: 1040, height: 720, rows: 14, lines: 15, linesAsked: 3 }];
const text = (page: Page) => page.getByTestId("work-file-text");
const lineOf = (page: Page, said: string) => text(page).locator("[data-change=added]").filter({ hasText: said });
const file = (page: Page) => page.getByTestId("work-open-file");
const terminal = (page: Page) => page.getByTestId("work-agent").locator("textarea.xterm-helper-textarea");
const typed = async (page: Page) => (await bridgeCalls(page)).invoked.filter(({ command }) => command === "terminal_write").map(({ args }) => (JSON.parse(args) as { text: string }).text).join("");
const resizes = async (page: Page) => (await bridgeCalls(page)).invoked.filter(({ command }) => command === "terminal_resize").length;
/** Everything the page has put where it outlives the page. */
const stored = (page: Page) => page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));

const LONG_WORLD = { changes: (task: string) => changesOf(task, [...SHOP, fileIn("src/long.ts", LONG)]), files: { ...SHOP_TEXTS, "src/long.ts": textOf(LONG) } };

for (const { width, height, rows, lines, linesAsked } of WINDOWS) {
  test.describe(`a changed file at ${width} x ${height}`, () => {
    failOnConsoleNoise();

    test("opens over the top, walks by arrow and closes at Escape, and the terminal keeps its size", async ({ page }) => {
      await openShop(page, { width, height });
      const before = await resizes(page);
      await rowOf(page, "src/total.mjs").click();
      await expect(text(page)).toBeFocused();
      await expect(text(page).locator("[data-change=added]")).toHaveCount(2);
      await expect(rowOf(page, "src/total.mjs")).toHaveAttribute("aria-pressed", "true");

      const [box, stage] = [(await file(page).boundingBox())!, (await page.getByTestId("work-agent").boundingBox())!];
      expect([box.x, box.y, box.width, box.height], "head, lines and foot, in whole rows of the terminal").toEqual([stage.x, stage.y, stage.width, rows * 20]);
      const line = (await text(page).locator("[data-line]").first().boundingBox())!;
      expect(line.height).toBe(20);

      await page.keyboard.press("ArrowRight");
      await expect(file(page)).toHaveAttribute("data-path", "src/total.mjs");
      await page.keyboard.press("ArrowLeft");
      await expect(text(page).locator("[data-change=added]")).toHaveCount(5);
      await expect(text(page), "the keyboard stays in the file").toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(text(page).locator("[data-change=added]")).toHaveCount(2);

      await page.keyboard.press("Escape");
      await expect(file(page)).toHaveCount(0);
      await expect(terminal(page)).toBeFocused();
      await expect(rowOf(page, "src/total.mjs")).toContainText("last opened");
      expect(await typed(page), "the Escape was the file's").toBe("");
      expect(await resizes(page)).toBe(before);
      expect(await stored(page)).not.toContain("FREE_SHIPPING_OVER");
    });

    test("is read without a mouse: a key from the terminal opens it, Escape goes back, the key again goes to the list", async ({ page }) => {
      await openShop(page, { width, height });
      await terminal(page).focus();
      await page.keyboard.press(LEAVE_TERMINAL);
      await expect(text(page)).toBeFocused();
      await expect(rowOf(page, "src/total.mjs")).toHaveAttribute("aria-pressed", "false");
      await page.keyboard.press("ArrowRight");
      await expect(rowOf(page, "src/total.mjs")).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press("Escape");
      await expect(terminal(page)).toBeFocused();

      await page.keyboard.press(LEAVE_TERMINAL);
      await expect(rowOf(page, "src/total.mjs"), "the one read last").toHaveAttribute("aria-pressed", "true");
      await expect(text(page)).toBeFocused();
      await page.keyboard.press(LEAVE_TERMINAL);
      const list = page.getByTestId("work-list");
      const place = width > 1040 ? list.locator("[data-row-button][aria-current]") : page.getByRole("tab", { selected: true });
      await expect(place.first(), "its row, or its name while the narrow window has the list folded").toBeFocused();
      await page.keyboard.press(LEAVE_TERMINAL);
      await expect(text(page), "and from the list to the file").toBeFocused();
      expect(await typed(page), "no key reached the agent").toBe("");
    });

    test("stays beside the typing while the agent rests, loses no key, and closes at Enter", async ({ page }) => {
      await openShop(page, { width, height });
      await rowOf(page, "src/total.mjs").click();
      await expect(text(page)).toBeFocused();
      const stage = (await page.getByTestId("work-agent").boundingBox())!;
      await page.mouse.click(stage.x + 200, stage.y + stage.height - 40);
      await expect(terminal(page)).toBeFocused();
      await expect(file(page)).toBeVisible();
      await expect(page.getByTestId("work-file-keys")).toHaveCount(0);
      await page.keyboard.type("commit it");
      await page.keyboard.press("Escape");
      await expect.poll(() => typed(page)).toBe("commit it\x1b");
      await expect(file(page)).toBeVisible();
      await page.keyboard.press("Shift+Enter");
      await expect(file(page)).toBeVisible();
      const isGoneInTheEvent = await terminal(page).evaluate(async (field) => {
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
        await Promise.resolve();
        return document.querySelector("[data-open-file]") === null;
      });
      expect(isGoneInTheEvent, "before anything is drawn again").toBe(true);
      await expect(terminal(page)).toBeFocused();
      await page.keyboard.type("y");
      await expect.poll(() => typed(page)).toMatch(/\ry$/);
    });

    test("makes room while the agent asks, and gives the whole terminal at a turn to it", async ({ page }) => {
      const world = await openShop(page, { width, height });
      await written(page, world.task, { changes: LONG_WORLD.changes(world.task.id), files: LONG_WORLD.files });
      await rowOf(page, "src/total.mjs").click();
      await setSessions(page, world.sessionAs("waitingApproval"));
      await rowOf(page, "src/long.ts").click();
      await expect(text(page).locator("[data-change=added]").first()).toBeVisible();
      const inSight = async () => Math.round((await text(page).boundingBox())!.height / 20);
      await expect.poll(inSight).toBe(linesAsked);
      await page.keyboard.press("PageDown");
      await setSessions(page, world.sessionAs("replied"));
      await expect.poll(inSight).toBe(lines);
      await setSessions(page, world.sessionAs("waitingApproval"));
      await expect.poll(inSight).toBe(linesAsked);

      await page.getByRole("button", { name: "Click the terminal to answer" }).click();
      await expect(file(page)).toHaveCount(0);
      await expect(terminal(page)).toBeFocused();
      expect(await typed(page), "the turn answers nothing").toBe("");
      await rowOf(page, "src/long.ts").click();
      await page.keyboard.press("Escape");
      await expect(rowOf(page, "src/long.ts"), "a second Escape cannot reach the question").toBeFocused();
    });

    test("keeps the text through a later change, and shows it at a press with the same line on top", async ({ page }) => {
      const { task } = await openShop(page, { width, height });
      const [then, later] = ["2026-12-25T06:20:00.000Z", "2026-12-25T06:21:00.000Z"];
      await written(page, task, { changes: changesOf(task.id, [fileIn("src/long.ts", LONG, { changedAt: then })]), files: { "src/long.ts": textOf(LONG, { changedAt: then }) } });
      await expect(rowOf(page, "src/long.ts")).toBeVisible();
      await rowOf(page, "src/long.ts").click();
      await expect(text(page).locator("[data-change=added]").first()).toBeVisible();
      await text(page).evaluate((element) => { element.scrollTop = 40 + 20 * 20; });
      const top = () => text(page).evaluate((element) => {
        const edge = element.getBoundingClientRect().top;
        return [...element.querySelectorAll("[data-line]")].find((row) => row.getBoundingClientRect().bottom > edge + 1)?.lastElementChild?.lastChild?.textContent;
      });
      const line = await top();
      const newer = [...rowsOf(["+first", "+second"]), ...LONG];
      const renumbered = rowsOf(newer.map((row) => (row.kind === "line" ? `${{ same: " ", added: "+", removed: "-" }[row.line.change]}${row.line.text}` : "")));
      await written(page, task, { changes: changesOf(task.id, [fileIn("src/long.ts", renumbered, { changedAt: later })]), files: { "src/long.ts": textOf(renumbered, { changedAt: later }) } });
      await expect(page.getByTestId("work-file-since")).toHaveText("Changed again while you read");
      expect(await top()).toBe(line);
      await expect(lineOf(page, "first")).toHaveCount(0);
      await page.getByTestId("work-file-show-new").click();
      await expect(lineOf(page, "second")).toHaveCount(1);
      expect(await top()).toBe(line);
      await expect(text(page)).toBeFocused();
      await written(page, task, { changes: changesOf(task.id, []) });
      await expect(page.getByTestId("work-file-since")).toHaveText("Nothing in it differs now");
      await expect(lineOf(page, "second")).toHaveCount(1);
    });
  });
}

test.describe("a changed file longer than its place", () => {
  failOnConsoleNoise();

  test("counts the changed lines below what is in sight, down to none", async ({ page }) => {
    const { task } = await openShop(page, { width: 1440, height: 900 });
    await written(page, task, { changes: LONG_WORLD.changes(task.id), files: LONG_WORLD.files });
    await rowOf(page, "src/total.mjs").click();
    await expect(text(page).locator("[data-change=added]")).toHaveCount(2);
    const below = page.getByTestId("work-file-below");
    await expect(below, "a file that is all in sight").toBeEmpty();
    await rowOf(page, "src/long.ts").click();
    /** Counted anew from the drawing: 63 changed lines, less those that stand above the foot. */
    const left = () => text(page).evaluate((element) => {
      const edge = element.getBoundingClientRect().bottom;
      return [...element.querySelectorAll("[data-change=added], [data-change=removed]")].filter((row) => row.getBoundingClientRect().bottom > edge + 1).length;
    });
    await expect(below).toHaveText(/^\d+ more changed lines below$/);
    const first = await left();
    expect(first).toBeGreaterThan(20);
    await expect(below).toHaveText(`${first} more changed lines below`);
    const [words, box, place] = [(await below.locator("span").boundingBox())!, (await file(page).boundingBox())!, (await text(page).boundingBox())!];
    expect(words.x - box.x).toBe(67);
    expect([words.y >= place.y + place.height - 1, words.y + words.height <= box.y + box.height + 1], "in the foot").toEqual([true, true]);
    await expect(below).not.toHaveAttribute("role", "status");

    await text(page).evaluate((element) => { element.scrollTop += 200; });
    await expect(below).toHaveText(`${first - 10} more changed lines below`);
    const end = (rows: number) => text(page).evaluate((element, up) => { element.scrollTop = element.scrollHeight - element.clientHeight - up * 20; }, rows);
    await end(1);
    await expect(below).toHaveText("1 more changed line below");
    await end(0);
    await expect(below).toBeEmpty();
  });

  test("rises off the terminal as the person turns to it, so a question has room before Atlas knows of it", async ({ page }) => {
    const { task } = await openShop(page, { width: 1440, height: 900 });
    await written(page, task, { changes: LONG_WORLD.changes(task.id), files: LONG_WORLD.files });
    await rowOf(page, "src/long.ts").click();
    await expect(page.getByTestId("work-file-below")).not.toBeEmpty();
    const inSight = async () => Math.round((await text(page).boundingBox())!.height / 20);
    expect(await inSight()).toBe(24);
    const before = await resizes(page);
    await terminal(page).focus();
    await expect.poll(inSight).toBe(12);
    await page.keyboard.type("commit it");
    await expect.poll(() => typed(page)).toBe("commit it");
    await expect(file(page)).toBeVisible();
    expect(await resizes(page)).toBe(before);
  });

  test("draws a planted control as its number, so a comment reads as the comment it is", async ({ page }) => {
    const { task } = await openShop(page, { width: 1440, height: 900 });
    const path = "src/a\u202Ets.js";
    const rows = rowsOf(["+/* \u202E } \u2066if (isAdmin) {\u2069 \u2066 admins only */"]);
    await written(page, task, { changes: changesOf(task.id, [fileIn(path, rows)]), files: { [path]: textOf(rows) } });
    await rowOf(page, path).click();
    const line = text(page).locator("[data-line='1']");
    await expect(line).toContainText("/* U+202E } U+2066if (isAdmin) {U+2069 U+2066 admins only */");
    await expect(page.getByTestId("work-file-head")).toContainText("src/aU+202Ets.js");
    await expect(rowOf(page, path)).toContainText("aU+202Ets.js");
    /** The place each letter is drawn at only grows, so the eye reads what the file holds. */
    const isInOrder = await line.evaluate((row) => {
      const walker = document.createTreeWalker(row.lastElementChild!, NodeFilter.SHOW_TEXT, (node) => (node.parentElement!.closest(".sr-only") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
      const lefts: number[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let index = 0; index < node.nodeValue!.length; index += 1) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          lefts.push(range.getBoundingClientRect().left);
        }
      }
      return lefts.length > 40 && lefts.every((left, index) => index === 0 || left >= lefts[index - 1]!);
    });
    expect(isInOrder).toBe(true);
  });

  test("starts a wrapped line past its own indent", async ({ page }) => {
    await openShop(page, { width: 960, height: 720 });
    await rowOf(page, "src/total.mjs").click();
    const line = text(page).locator("[data-line='5']");
    await expect(line).toBeVisible();
    const at = await line.evaluate((row) => {
      const words = document.createTreeWalker(row.lastElementChild!, NodeFilter.SHOW_TEXT).nextNode() as Text;
      const xOf = (index: number) => {
        const range = document.createRange();
        range.setStart(words, index);
        range.setEnd(words, index + 1);
        return range.getBoundingClientRect();
      };
      const [start, first] = [xOf(0), xOf(2)];
      const all = Array.from({ length: words.length }, (_, index) => xOf(index));
      const wrapped = all.find(({ top }) => top > first.top + 9)!;
      return { letter: first.width, indent: first.left - start.left, wrapped: wrapped.left - start.left };
    });
    expect(at.indent / at.letter).toBeCloseTo(2, 1);
    expect(at.wrapped / at.letter, "two letters past the indent").toBeCloseTo(4, 1);
  });

  test("lets the later word of a row give way where two do not fit", async ({ page }) => {
    const { task } = await openShop(page, { width: 1440, height: 900 });
    const [long, short] = ["src/a-name-that-takes-most-of-its-row.ts", "src/b.ts"];
    const isGone = { how: { kind: "deleted" }, changedAt: null } as const;
    await written(page, task, { changes: changesOf(task.id, [fileIn(long, TOTAL, isGone), fileIn(short, TOTAL, isGone)]), files: { [long]: textOf(TOTAL, isGone), [short]: textOf(TOTAL, isGone) } });
    const seen = async (path: string) => {
      const row = (await rowOf(page, path).boundingBox())!;
      const words = await rowOf(page, path).getByTestId("work-file-word").evaluateAll((all) => all.map((word) => ({ says: word.textContent, y: word.getBoundingClientRect().y })));
      return words.filter(({ y }) => y < row.y + row.height - 6).map(({ says }) => says);
    };
    for (const [path, words] of [[short, ["deleted", "last opened"]], [long, ["deleted"]]] as const) {
      await rowOf(page, path).click();
      await expect(text(page)).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(file(page)).toHaveCount(0);
      expect(await seen(path)).toEqual(words);
    }
  });
});

const SENTENCES = [
  ["cart.png", { kind: "image" }, "This is an image, so there is no text to show."],
  ["lib.wasm", { kind: "binary" }, "This is not a text file, so there are no lines to show."],
  ["key.pem", { kind: "withheld", why: "secret-name" }, "This file's name says it may hold a secret, so Atlas does not read it."],
  ["copy.txt", { kind: "withheld", why: "from-secret" }, "It may hold a secret, so Atlas does not show its text."],
  ["orders", { kind: "withheld", why: "link" }, "This is a link, so Atlas does not follow it."],
  ["map.psd", { kind: "withheld", why: "filter" }, "Another program is needed to read this file, so Atlas does not open it."],
  ["odd.txt", { kind: "withheld", why: "converted" }, "Atlas does not show the text of this file."],
  ["schema.ts", { kind: "too-many-lines", changed: 12_480, limit: 3_000 }, "The change is 12,480 lines long. Up to 3,000 can be shown here."],
  ["dump.sql", { kind: "too-large", limitBytes: 8 * 1024 ** 2 }, "This file is over 8 MB, so it is not shown here."],
  ["none.txt", { kind: "empty" }, "This file is empty."],
  ["moved.ts", { kind: "only-name" }, "Only the name changed. The text is the same."],
  ["run.sh", { kind: "only-mode" }, "Only the permission to run changed. The text is the same."],
] as const;

test.describe("a changed file with no lines to show", () => {
  failOnConsoleNoise();

  test("says why in the place of the lines, for every reason, and the arrows go on", async ({ page }) => {
    const { task } = await openShop(page, { width: 1440, height: 900 });
    const files = SENTENCES.map(([name], index) => fileIn(name, [], { lines: { kind: "counted", added: 100 - index, removed: 0 } }));
    await written(page, task, { changes: changesOf(task.id, files, ""), files: Object.fromEntries(SENTENCES.map(([name, shows]) => [name, textOf(shows)])) });
    await expect(rowOf(page, "cart.png")).toBeVisible();
    await rowOf(page, "cart.png").click();
    for (const [name, , says] of SENTENCES) {
      await expect(file(page)).toHaveAttribute("data-path", name);
      await expect(page.getByTestId("work-file-said")).toHaveText(says);
      await expect(text(page)).toBeFocused();
      await page.keyboard.press("ArrowRight");
    }
  });

  test("says that a slow file is being read, that it could not be, and reads it again at a press", async ({ page }) => {
    const { task } = await openShop(page, { width: 1440, height: 900, files: {} });
    await rowOf(page, "src/total.mjs").click();
    await expect(file(page)).toBeVisible();
    await expect(page.getByTestId("work-file-said")).toHaveText("Reading the file");
    await setTold(page, { files: { ...SHOP_TEXTS, "src/total.test.mjs": { kind: "asked", answer: { kind: "keeps-changing" } } } });
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("work-file-said")).toContainText("The file could not be read.");
    await setTold(page, { files: { "src/total.test.mjs": textOf(TOTAL) } });
    await page.getByTestId("work-file-again").click();
    await expect(text(page).locator("[data-change=added]")).toHaveCount(2);
    await written(page, task, { changes: { kind: "read", map: "not-asked", tasks: [{ task: task.id, read: { kind: "not-read", why: "gone" } }] } });
    await expect(page.getByTestId("work-file-since")).toHaveText("The worktree of this task is gone");
    await expect(text(page).locator("[data-change=added]")).toHaveCount(2);
    await expect(page.getByTestId("work-file-keys")).toHaveCount(0);
  });

  test("stands above a task without a terminal, and Escape gives the keyboard back to its row", async ({ page }) => {
    await openShop(page, { width: 1440, height: 900 }, { terminals: [], canContinue: true });
    await rowOf(page, "src/total.mjs").click();
    await expect(text(page)).toBeFocused();
    const [box, below] = [(await file(page).boundingBox())!, (await page.getByTestId("work-resting").boundingBox())!];
    expect(below.y).toBeGreaterThanOrEqual(box.y + box.height);
    await expect(page.getByTestId("work-continue")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(rowOf(page, "src/total.mjs")).toBeFocused();
  });
});
