import type { Page } from "@playwright/test";

import type { Carried, Moment, Place, Places } from "../../../../src/views/download/lib/play/moments";
import type { AgentScreen } from "./agent-screen";
import {
  beQuiet, choosePayments, dropOnMain, holdOverMain, liftBranch, openAccountMenu, openBranches, openNeuralMap, openNewTask, openTask, paymentsOnMap, paymentsToPress, pickAccount, branchRow,
  type Shooting, type WindowOf,
} from "./open-story";
import { around, boxOf, boxOfId, railPlace, taskRow, taskRows, terminalPlaces, windowParts, type WindowParts } from "./story-boxes";
import type { ShopMoment } from "./story-shop";
import type { StoryWords } from "./story-words";

/** The whole window of the app at every moment of the story, with the place of each thing to press and to light. */

/** A whole number: at any other the app gives a terminal letters of another width, and so other columns. */
export const WIDE_SCALE = 2;
const WIDTH = 1488;
/** The window as the page shows it, and as it shows it where the visitor's own window is low. */
export const WINDOWS = { wide: { width: WIDTH, height: 800 }, low: { width: WIDTH, height: 680 } } as const;
export const shownAt = (size: WindowOf["size"]): WindowOf => ({ size, scale: WIDE_SCALE, textSize: "large" });

/** `parts` are the things in the window that a chapter brings forward, by name. */
export interface WindowShot { png: Buffer; place: Place; parts?: WindowParts }
type Shots = Partial<Record<Moment | Carried, WindowShot>>;
export interface WideStory { shots: Shots; carry?: Places["carry"]; plate?: Buffer }

/** Out of the way of everything that answers to a pointer. */
export const awayFrom = (page: Page) => page.mouse.move(WIDTH / 2, page.viewportSize()!.height - 3);

export async function shoot(page: Page, words: StoryWords): Promise<Buffer> {
  await beQuiet(page, words);
  await page.waitForTimeout(400);
  return page.screenshot();
}

type Told = Awaited<ReturnType<typeof terminalPlaces>>;
interface TaskMoment { moment: Moment; shop: ShopMoment; screen: AgentScreen; places: (page: Page, words: StoryWords, terminal: () => Promise<Told>) => Promise<Place> }

const rowOf = (task: "ship" | "refund") => (page: Page, { tasks }: StoryWords) => taskRow(page, tasks[task].title);
const [shipRow, refundRow] = [rowOf("ship"), rowOf("refund")];

const atWork = async (page: Page, words: StoryWords, terminal: () => Promise<Told>): Promise<Place> => ({ lit: [{ box: await shipRow(page, words) }, { box: (await terminal()).written }] });

export const TASK_MOMENTS: readonly TaskMoment[] = [
  { moment: "begins", shop: { ship: "reads", refund: "tests" }, screen: { task: "ship", stage: "reads" }, places: atWork },
  { moment: "searches", shop: { ship: "searches", refund: "tests" }, screen: { task: "ship", stage: "searches" }, places: atWork },
  { moment: "edits", shop: { ship: "edits", refund: "tests" }, screen: { task: "ship", stage: "edits" }, places: atWork },
  {
    moment: "waits", shop: { ship: "tests", refund: "asks" }, screen: { task: "ship", stage: "tests" },
    places: async (page, words, terminal) => { const row = await refundRow(page, words); const { written } = await terminal(); return { press: row, lit: [{ box: row }, { box: written, strength: 0.45 }] }; },
  },
  {
    moment: "asks", shop: { ship: "tests", refund: "asks" }, screen: { task: "refund", stage: "asks" },
    places: async (page, words) => ({ press: await boxOfId(page, "work-ask-allow"), lit: [{ box: await refundRow(page, words) }, { box: await boxOfId(page, "work-ask") }] }),
  },
  {
    moment: "allowed", shop: { ship: "tests", refund: "sends" }, screen: { task: "refund", stage: "sends" },
    places: async (page, words, terminal) => ({ lit: [{ box: await refundRow(page, words) }, { box: (await terminal()).written }] }),
  },
  {
    moment: "finished", shop: { ship: "finished", refund: "sends" }, screen: { task: "refund", stage: "sends" },
    places: async (page, words, terminal) => { const row = await shipRow(page, words); const { written } = await terminal(); return { press: row, lit: [{ box: row }, { box: written, strength: 0.45 }] }; },
  },
  {
    moment: "report", shop: { ship: "finished", refund: "sends" }, screen: { task: "ship", stage: "replies" },
    places: async (page, _words, terminal) => { const { prompt } = await terminal(); return { press: prompt, point: [prompt[0] + 206, prompt[1] + 28], lit: [{ box: await boxOfId(page, "work-came") }, { box: prompt }] }; },
  },
  {
    moment: "goesOn", shop: { ship: "goesOn", refund: "sends" }, screen: { task: "ship", stage: "goesOn" },
    places: async (page) => { const map = await railPlace(page, "map"); return { press: map.press, lit: [{ box: await boxOfId(page, "work-changes") }, { box: map.lit }] }; },
  },
  { moment: "end", shop: { ship: "goesOn", refund: "sends", hasPhotos: true }, screen: { task: "photos", stage: "reads" }, places: async () => ({ lit: [] }) },
];

const shootTask = (shooting: Shooting, window: WindowOf, { moment, shop, screen, places }: TaskMoment) => async (): Promise<WideStory> => {
  const { page, ...told } = await openTask(shooting, window, shop, screen);
  await awayFrom(page);
  const png = await shoot(page, shooting.words);
  const place = await places(page, shooting.words, () => terminalPlaces(page, told));
  const rows = await taskRows(page, shooting.words);
  const parts = await windowParts(page, screen.stage === "asks" ? undefined : told);
  await page.context().close();
  return { shots: { [moment]: { png, parts, place: { ...place, rows } } } };
};

const shootStart = (shooting: Shooting, window: WindowOf) => async (): Promise<WideStory> => {
  const page = await openNewTask(shooting, window, { ship: null, refund: "tests" }, "ship");
  await openAccountMenu(page);
  await pickAccount(page, shooting.words.accounts.work);
  await awayFrom(page);
  const png = await shoot(page, shooting.words);
  const place = { press: await boxOfId(page, "work-box-start"), lit: [{ box: await boxOfId(page, "work-box") }], rows: await taskRows(page, shooting.words) };
  await page.context().close();
  return { shots: { start: { png, place } } };
};

const shootNextTask = (shooting: Shooting, window: WindowOf) => async (): Promise<WideStory> => {
  const { words } = shooting;
  const page = await openNewTask(shooting, window, { ship: "goesOn", refund: "sends" }, "photos");
  await awayFrom(page);
  const shots: Shots = {};
  const box = await boxOfId(page, "work-box");
  const sentence = await boxOf(page.getByTestId("work-box-text").locator('xpath=ancestor::*[.//*[@data-testid="work-box-start"]][1]'), "box for the sentence");
  shots.next = { png: await shoot(page, words), place: { press: await boxOfId(page, "new-worktree-agent"), lit: [{ box }] } };
  await openAccountMenu(page);
  const options = page.getByTestId("new-worktree-agent-options");
  shots.accounts = {
    png: await shoot(page, words),
    place: { press: await boxOf(options.getByRole("menuitemradio").or(options.getByRole("option")).or(options.getByRole("radio")).filter({ hasText: words.accounts.work }), "choice of the company's account"), lit: [{ box: await boxOf(options, "menu of accounts") }, { box: sentence, strength: 0.5 }] },
  };
  await pickAccount(page, words.accounts.work);
  await awayFrom(page);
  shots["workAccount"] = { png: await shoot(page, words), place: { press: await boxOfId(page, "work-box-start"), lit: [{ box }] } };
  await page.context().close();
  return { shots };
};

/** Where the needle rests: at the ring of the mark, not at the far corner of all that can be pressed. */
export const besideRing = (x: number, y: number) => [Math.round(x + 13), Math.round(y + 13)] as const;

/** The dots under the pointer say their names, so it rests where the map draws nothing. */
const RESTS_AT = 577;
const shootMap = (shooting: Shooting, window: WindowOf) => async (): Promise<WideStory> => {
  const { words } = shooting;
  const page = await openNeuralMap(shooting, window);
  await choosePayments(page);
  // A little further out, so that the parts it lights are whole beside the panel.
  await page.mouse.move(RESTS_AT, window.size.height * 0.54);
  await page.mouse.wheel(0, -45);
  await page.waitForTimeout(1_500);
  await page.mouse.move(RESTS_AT, window.size.height - 3);
  await page.waitForTimeout(900);
  const canvas = { box: await boxOfId(page, "ontology-map-canvas") };
  const git = await railPlace(page, "git");
  const payments: WindowShot = { png: await shoot(page, words), parts: { map: canvas.box }, place: { press: git.press, lit: [canvas, { box: git.lit }] } };
  const chosenAt = await paymentsOnMap(page);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(3_000);
  const { x, y } = await paymentsOnMap(page);
  if (Math.hypot(x - chosenAt.x, y - chosenAt.y) > 1) throw new Error("the map moved when nothing was chosen any more, so its two pictures do not lie on each other");
  const map: WindowShot = { png: await shoot(page, words), place: { press: await paymentsToPress(page, words), point: besideRing(x, y), lit: [canvas] } };
  await page.context().close();
  return { shots: { map, payments } };
};

/** The question without the plate the hand holds: the page draws that one itself, under the visitor's own hand. */
const setPlate = (page: Page, isShown: boolean) => page.evaluate((shown) => {
  document.querySelector<HTMLElement>('[data-testid="git-merge-plate"]')!.style.opacity = shown ? "" : "0";
}, isShown);

const shootBranches = (shooting: Shooting, window: WindowOf) => async (): Promise<WideStory> => {
  const { words } = shooting;
  const page = await openBranches(shooting, window);
  await awayFrom(page);
  const shots: Shots = {};
  const png = await shoot(page, words);
  const row = await boxOf(branchRow(page, words), "branch to merge");
  const rows = await page.getByTestId("git-tree-row").all();
  const boxes = await Promise.all(rows.map((each) => boxOf(each, "branch in the tree")));
  const tree = around(boxes);
  shots.branches = { png, place: { press: row, point: [row[0] + 212, row[1] + 38], lit: [{ box: row }, { box: await boxOfId(page, "git-band") }] } };
  const work = await railPlace(page, "workStatus");
  shots.cancelled = { png, place: { press: work.press, lit: [{ box: work.lit }, { box: tree, strength: 0.6 }] } };
  await liftBranch(page, words);
  const drop = await boxOfId(page, "git-merge-target");
  const held = await boxOfId(page, "git-merge-plate");
  await beQuiet(page, words);
  const plate = await page.getByTestId("git-merge-plate").screenshot({ omitBackground: true });
  await setPlate(page, false);
  shots.lifted = { png: await shoot(page, words), place: { lit: [{ box: row }, { box: drop }] } };
  await holdOverMain(page);
  await setPlate(page, false);
  shots.over = { png: await shoot(page, words), place: { lit: [{ box: row }, { box: drop }] } };
  await dropOnMain(page);
  await awayFrom(page);
  const question = page.getByTestId("git-merge-question");
  const asked = await boxOf(question, "question before the merge");
  shots.conflict = { png: await shoot(page, words), parts: { question: asked }, place: { press: await boxOf(question.getByRole("button", { name: words.app.cancel, exact: true }), "button to cancel the merge"), lit: [{ box: asked }] } };
  await page.context().close();
  return { shots, carry: { row, drop, plate: [held[2], held[3]] }, plate };
};

export function wideStory(shooting: Shooting, size: WindowOf["size"]): (() => Promise<WideStory>)[] {
  const window = shownAt(size);
  return [shootStart, shootMap, shootBranches, shootNextTask].map((shootPart) => shootPart(shooting, window)).concat(TASK_MOMENTS.map((moment) => shootTask(shooting, window, moment)));
}
