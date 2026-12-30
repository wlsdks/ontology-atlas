import type { Locator, Page } from "@playwright/test";

import type { Box, Lit } from "../../../../src/views/download/lib/play/moments";
import { PROMPT_LINES } from "./agent-screen";
import type { StoryWords } from "./story-words";

export type { Box, Lit };

/** Reads from the running app where each thing stands that the page lets a visitor press or that the light rests on. */

const round = (value: number) => Math.round(value * 10) / 10;
export const roundBox = (box: Box): Box => box.map(round) as unknown as Box;
export const grown = ([x, y, width, height]: Box, by: number): Box => [x - by, y - by, width + 2 * by, height + 2 * by];

/** Fails when the app draws no such thing, or not whole in the window: the page would have nothing under its button. */
export async function boxOf(found: Locator, called: string): Promise<Box> {
  const box = await found.filter({ visible: true }).first().boundingBox({ timeout: 10_000 }).catch(() => null);
  if (!box || box.width < 1 || box.height < 1) throw new Error(`the app shows no ${called}`);
  const window = found.page().viewportSize()!;
  if (box.x < 0 || box.y < 0 || box.x + box.width > window.width + 1 || box.y + box.height > window.height + 1) throw new Error(`${called} is not whole in the window`);
  return roundBox([box.x, box.y, box.width, box.height]);
}

export const boxOfId = (page: Page, id: string, text?: string) => boxOf(page.getByTestId(id).filter(text ? { hasText: text } : {}), text ? `${id} with "${text}"` : id);

export const taskRow = (page: Page, title: string) => boxOfId(page, "work-row", title);

export async function taskRows(page: Page, { tasks }: StoryWords): Promise<Record<string, Box>> {
  const rows: Record<string, Box> = {};
  for (const [task, { title }] of Object.entries(tasks)) {
    if (await page.getByTestId("work-row").filter({ hasText: title, visible: true }).count()) rows[task] = await taskRow(page, title);
  }
  return rows;
}

/** A place in the rail: its button, and the cell of the rail the light rests on. */
export async function railPlace(page: Page, place: "map" | "git" | "workStatus"): Promise<{ press: Box; lit: Box }> {
  const press = await boxOfId(page, `app-nav-rail-item-${place}`);
  const center = press[1] + press[3] / 2;
  return { press, lit: [0, center - 22, 52, 44] };
}

/** The terminal, how far down its agent has written, and the line a person writes in, under the rule that ends it. */
export async function terminalPlaces(page: Page, { lines, rows }: { lines: number; rows: number }): Promise<{ whole: Box; written: Box; prompt: Box; foot: Box }> {
  const whole = await boxOf(page.locator(".terminal.xterm"), "terminal");
  const screen = await boxOf(page.locator(".xterm-screen"), "terminal's screen");
  const rowHeight = screen[3] / rows;
  const shown = Math.min(lines, rows);
  const top = (line: number) => screen[1] + line * rowHeight;
  return {
    whole,
    written: roundBox([whole[0], whole[1], whole[2], Math.min(whole[3], top(shown - PROMPT_LINES) - whole[1])]),
    foot: roundBox([whole[0], top(shown - PROMPT_LINES - 0.7), whole[2], rowHeight * (PROMPT_LINES + 1.2)]),
    prompt: roundBox([screen[0] - 8, top(shown - PROMPT_LINES + 1) - rowHeight * 0.4, screen[2] + 16, rowHeight * 1.8]),
  };
}

/** What a chapter may bring forward, by the name the chapters use. */
const PARTS = {
  list: "work-project-group", ask: "work-ask", reason: "work-ask-reason", subagents: "work-subagents", report: "work-came", changes: "work-changes", overlap: "work-overlap",
} as const;
const SECTIONS = ["leftOut", "notChecked", "decided"] as const;
export type WindowParts = Partial<Record<keyof typeof PARTS | (typeof SECTIONS)[number] | "terminal" | "foot" | "map" | "question" | "merged" | "undo" | "accounts" | "names" | "usage", Box>>;

/** Every such thing that this window shows. Under a question the terminal reaches below the window, so it is not asked for there. */
export async function windowParts(page: Page, terminal?: { lines: number; rows: number }): Promise<WindowParts> {
  const found: WindowParts = {};
  const selectors = [...Object.entries(PARTS).map(([name, id]) => [name, `[data-testid="${id}"]`] as const), ...SECTIONS.map((name) => [name, `[data-section="${name}"]`] as const)];
  for (const [name, selector] of selectors) {
    const each = page.locator(selector).filter({ visible: true });
    if (await each.count()) found[name as keyof WindowParts] = await boxOf(each, name);
  }
  if (!terminal) return found;
  const { written, foot } = await terminalPlaces(page, terminal);
  return { ...found, terminal: written, foot };
}

/** The one box around several. */
export function around(boxes: readonly Box[]): Box {
  const [left, top] = [Math.min(...boxes.map((box) => box[0])), Math.min(...boxes.map((box) => box[1]))];
  return roundBox([left, top, Math.max(...boxes.map((box) => box[0] + box[2])) - left, Math.max(...boxes.map((box) => box[1] + box[3])) - top]);
}
