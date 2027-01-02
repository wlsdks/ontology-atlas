import type { Page } from "@playwright/test";

import type { Beat, ChapterId, ForePart } from "../../../../src/views/download/lib/play/chapters";
import type { Moment } from "../../../../src/views/download/lib/play/moments";
import type { AgentScreen } from "./agent-screen";
import type { Piece } from "./compose-picture";
import { cutLonePart, type LonePart } from "./lone-part";
import { beQuiet, branchRow, dropOnMain, holdOverMain, liftBranch, mergeIt, openAgents, openBranches, openTask, openTaskQuietly, undoMerge, type Merged, type Shooting } from "./open-story";
import { from, HISTORY, markTree, PHONE_SCALE, pieceOf, RADIUS, TALL, TREE, TREE_ASKS } from "./phone-parts";
import { phoneTerminals } from "./phone-terminal";
import { around, boxOf, grown, roundBox, windowParts, type Box, type WindowParts } from "./story-boxes";
import type { ShopMoment } from "./story-shop";
import { awayFrom, shoot, shownAt, WINDOWS, type WideStory } from "./wide-windows";

/** The six chapters under the played window: which part of the app each beat brings forward, and the few windows the story itself does not show. */

interface ChapterWindow { png: Buffer; parts: WindowParts }
type Extra = "waiting" | "answered" | "told" | "search" | "clean" | "merged" | "accounts" | "everyTask";
export type ChapterWindows = Partial<Record<Extra, ChapterWindow>>;

const TWO_WAIT: ShopMoment = { ship: "tests", refund: "asks", doesStockAsk: true };
const TOLD = { shop: { ship: "tests", refund: "sends" }, screen: { task: "refund", stage: "told" } } as const;

/** Every task with its account, of which one is the person's own. */
const EVERY_TASK: ShopMoment = { ship: "goesOn", refund: "sends", hasPhotos: true, isStockOwn: true };

const writeInstead = (page: Page, words: Shooting["words"]) => page.getByTestId("work-ask-reason").filter({ visible: true }).first().fill(words.refund.instead);

/** Air at both ends of the rows of the accounts, so that no mark stands at the edge of what comes forward. */
const ACCOUNT_AIR = 28;

/** Where the merge says that it is done and offers to undo it, with the commit it made: the whole width of the tree. */
async function undoRow(page: Page, words: Shooting["words"]): Promise<Box> {
  const press = await boxOf(undoMerge(page, words), "button to undo the merge");
  const [left] = await boxOf(page.locator(TREE), "tree of branches");
  const commit = await boxOf(page.getByTestId("git-tree-row"), "commit of the merge");
  return roundBox([left + 6, press[1] - 5, press[0] + press[2] + 10 - left - 6, commit[1] + commit[3] - press[1] + 5]);
}

/** The rows of the accounts, their names, and how much of the five hours each has used. */
async function accountParts(page: Page): Promise<{ rows: Box; names: Box[]; first: Box[]; all: Box[] }> {
  const rows = await page.getByTestId("agents-account").evaluateAll((all) => all.map((row) => {
    const plain = ({ x, y, width, height }: DOMRect): Box => [x, y, width, height];
    const [choose, limits] = [row.querySelector('[data-testid="agents-account-choose"]')!, row.querySelector('[data-testid="agents-account-choose"] + div')!];
    const written = document.createRange();
    const rights: number[] = [];
    const texts = document.createTreeWalker(choose, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      written.selectNodeContents(texts.currentNode);
      rights.push(written.getBoundingClientRect().right);
    }
    // From the row's own edge, so the mark that chooses an account is read with its name.
    const { x } = row.getBoundingClientRect();
    const { y, height } = choose.getBoundingClientRect();
    return { row: plain(row.getBoundingClientRect()), name: [x, y, Math.max(...rights) - x, height] as Box, limits: [...limits.children].map((each) => plain(each.getBoundingClientRect())) };
  }));
  if (rows.length !== 2 || rows.some(({ limits }) => limits.length < 2)) throw new Error("the agents page does not show two accounts with what each has used");
  return { rows: around(rows.map(({ row }) => row)), names: rows.map(({ name }) => name), first: rows.map(({ limits }) => limits[0]!), all: rows.map(({ limits }) => around(limits)) };
}

/** Drops the branch on main, and lets `then` go on from the app's question. */
async function withQuestion<Taken>(shooting: Shooting, window: Parameters<typeof openBranches>[1], merges: Merged, then: (page: Page) => Promise<Taken>): Promise<Taken> {
  return from(openBranches(shooting, window, merges), async (page) => {
    await branchRow(page, shooting.words, merges).waitFor();
    await liftBranch(page, shooting.words, merges);
    await holdOverMain(page);
    await dropOnMain(page, merges);
    return then(page);
  });
}

export function chapterWindows(shooting: Shooting): (() => Promise<ChapterWindows>)[] {
  const { words } = shooting;
  const window = shownAt(WINDOWS.wide);
  const take = async (page: Page, terminal?: Parameters<typeof windowParts>[1]): Promise<ChapterWindow> => {
    await awayFrom(page);
    const png = await shoot(page, words);
    return { png, parts: await windowParts(page, terminal) };
  };
  const task = async (shop: ShopMoment, screen: AgentScreen, act?: (taken: ChapterWindow, page: Page) => Promise<ChapterWindows>, name?: Extra): Promise<ChapterWindows> => {
    const { page, ...terminal } = await openTask(shooting, window, shop, screen);
    const taken = await take(page, screen.stage === "asks" ? undefined : terminal);
    const windows = act ? await act(taken, page) : { [name!]: taken };
    await page.context().close();
    return windows;
  };
  return [
    () => task(TWO_WAIT, { task: "refund", stage: "asks" }, async (waiting, page) => {
      await writeInstead(page, words);
      return { waiting, answered: await take(page) };
    }),
    () => task(TOLD.shop, TOLD.screen, undefined, "told"),
    () => task({ ship: "goesOn", refund: "sends" }, { task: "search", stage: "tests" }, undefined, "search"),
    () => withQuestion(shooting, window, "refund", async (page) => {
      const question = page.getByTestId("git-merge-question");
      const clean = await take(page);
      clean.parts.question = await boxOf(question, "question before the merge");
      await mergeIt(page, words);
      const merged = await take(page);
      if (await branchRow(page, words, "refund").count()) throw new Error("the merged branch still hangs beside main");
      await markTree(page);
      merged.parts.undo = await undoRow(page, words);
      merged.parts.merged = roundBox(grown(await boxOf(page.locator(TREE), "tree of branches"), 4));
      return { clean, merged };
    }),
    () => task(EVERY_TASK, { task: "photos", stage: "reads" }, undefined, "everyTask"),
    () => from(openAgents(shooting, window), async (page) => {
      const accounts = await take(page);
      const { rows, names, all } = await accountParts(page);
      const usage = grown(around(all), 14);
      Object.assign(accounts.parts, { accounts: roundBox([rows[0] - ACCOUNT_AIR, rows[1], rows[2] + 2 * ACCOUNT_AIR, rows[3]]), names: grown(around(names), 12), usage } satisfies WindowParts);
      return { accounts };
    }),
  ];
}

type WideBeat = Omit<Beat, "phone"> & { phone: string; phoneLit?: readonly string[] };

/** What every beat shows, from what the windows themselves say of their parts. */
export function wideBeats(shots: WideStory["shots"], windows: ChapterWindows): Record<ChapterId, WideBeat[]> {
  const partOf = (picture: string, name: keyof WindowParts): Box => {
    const parts = picture.startsWith("chapter-") ? windows[picture.slice("chapter-".length) as Extra]?.parts : shots[picture.slice("wide-".length) as Moment]?.parts;
    const box = parts?.[name];
    if (!box) throw new Error(`${picture} shows no ${name}`);
    return box;
  };
  const within = ([x, y, width, height]: Box, [left, top]: Box): Box => roundBox([x - left, y - top, width, height]);
  const fore = (picture: string, name: keyof WindowParts, reads?: (keyof WindowParts)[], room = 8): ForePart => {
    const box = partOf(picture, name);
    return { picture, box, ...(reads && { lit: within(grown(around(reads.map((each) => partOf(picture, each))), room), box) }) };
  };
  const beat = (part: ForePart, phone: string, phoneLit?: string[]): WideBeat => ({ picture: part.picture, lit: [part.box], part, phone, ...(phoneLit && { phoneLit }) });
  // Behind its own question the app already darkens the window.
  const asked = (part: ForePart, phone: string): WideBeat => ({ ...beat(part, phone), lit: [] });
  return {
    tasks: [beat(fore("wide-waits", "terminal"), "terminal"), beat(fore("wide-allowed", "subagents"), "subagents"), beat(fore("chapter-told", "foot"), "told")],
    waiting: [beat(fore("chapter-waiting", "list"), "waiting"), beat(fore("chapter-waiting", "ask"), "ask"), beat(fore("chapter-answered", "ask", ["reason"]), "instead")],
    report: [
      beat(fore("wide-report", "report", ["leftOut"]), "report", ["leftOut"]), beat(fore("wide-report", "report", ["notChecked", "decided"]), "report", ["notChecked"]), beat(fore("wide-report", "changes"), "changes"),
    ],
    overlap: [
      beat(fore("wide-goesOn", "changes", ["overlap"]), "overlap", ["overlap"]),
      beat(fore("chapter-search", "changes"), "otherTask"),
      { picture: "wide-payments", lit: [partOf("wide-payments", "map")], phone: "map" },
    ],
    merge: [asked(fore("chapter-clean", "question"), "clean"), asked(fore("wide-conflict", "question"), "conflict"), beat(fore("chapter-merged", "merged", ["undo"], 0), "merged", ["undo"])],
    accounts: [
      beat(fore("chapter-accounts", "accounts", ["names"], 0), "accounts", ["names"]), beat(fore("chapter-accounts", "accounts", ["usage"], 0), "accounts", ["usage"]), beat(fore("chapter-everyTask", "list"), "everyTask"),
    ],
  };
}

/** One part, or two under each other, and what can be lit in it. */
export interface PhoneBeat { layers: Piece[]; height: number; lit?: Record<string, Box[]> }
const WIDE = 358;
const GAP = 8;

export function phoneChapters(shooting: Shooting, chosenMap: Buffer): (() => Promise<Record<string, PhoneBeat>>)[] {
  const { words } = shooting;
  const terminalPiece = phoneTerminals(shooting);
  const byId = (id: string) => `[data-testid="${id}"]`;
  const whole = (part: LonePart, lit?: PhoneBeat["lit"]): PhoneBeat => ({ layers: [pieceOf(part, 0, 0)], height: part.height, ...(lit && { lit }) });
  const task = <Taken>(shop: ShopMoment, open: Parameters<typeof openTaskQuietly>[3], take: (page: Page) => Promise<Taken>) => from(openTaskQuietly(shooting, TALL, shop, open), take);
  const cut = (page: Page, id: string) => cutLonePart(page, words, byId(id), WIDE, { styles: '[data-testid="work-ask"] { padding-bottom: 0 !important } [data-testid="work-ask"] ::placeholder { white-space: nowrap }' });
  const only = (name: string, shop: ShopMoment, open: Parameters<typeof openTaskQuietly>[3], id: string) => () => task(shop, open, async (page) => ({ [name]: whole(await cut(page, id)) }));
  const goesOn: ShopMoment = { ship: "goesOn", refund: "sends" };
  const room = (box: Box): Box => roundBox([Math.max(6, box[0] - 8), box[1] - 8, Math.min(WIDE - 12, box[2] + 16), box[3] + 16]);

  /** The rows of the accounts as the app stacks them in its own narrowest window. */
  const accounts = () => from(openAgents(shooting, { ...HISTORY, size: { width: 440, height: 900 }, textSize: "default" }), async (page) => {
    await beQuiet(page, words);
    const { rows, names, all } = await accountParts(page);
    const [x, y] = [Math.round(rows[0] + rows[2] / 2 - WIDE / 2), Math.round(rows[1])];
    const height = Math.round(rows[3]);
    const png = await page.screenshot({ clip: { x, y, width: WIDE, height } });
    const inside = (boxes: Box[]) => boxes.map(([left, top, width, high]) => room([left - x, top - y, width, high]));
    return { accounts: { layers: [{ png, scale: PHONE_SCALE, at: [0, 0, WIDE, height] as const, radius: RADIUS }], height, lit: { names: inside(names), usage: inside(all) } } };
  });
  /** Pieces under each other. */
  const stacked = (...pieces: Piece[]): PhoneBeat => {
    let y = 0;
    const layers = pieces.map((piece): Piece => {
      const placed: Piece = { ...piece, at: [0, y, WIDE, piece.at[3]] };
      y += piece.at[3] + GAP;
      return placed;
    });
    return { layers, height: y - GAP };
  };
  const terminalOver = async (told: Parameters<typeof terminalPiece>[0], height: number, more?: Parameters<typeof terminalPiece>[2]) => (await terminalPiece(told, [0, 0, WIDE, height], more)).piece;
  /** The files a task changed, with the line that names the other task in the same part, over what it does now. */
  const overlap = async () => {
    const { card, said } = await task(goesOn, "ship", async (page) => {
      const files = await cut(page, "work-changes");
      return { card: files, said: await files.boxOf(byId("work-overlap")) };
    });
    return { overlap: { ...stacked(pieceOf(card, 0, 0), await terminalOver({ shop: goesOn, screen: { task: "ship", stage: "goesOn" } }, 152)), lit: { overlap: [room(said)] } } };
  };
  /** Around Payments, a little larger than the phone's own map draws it. */
  const map = async (): Promise<Record<string, PhoneBeat>> => {
    const [x, y, width, height] = [52, 130, 298, 336];
    const larger = WIDE / width;
    return { map: { layers: [{ png: chosenMap, scale: PHONE_SCALE / larger, from: [x * larger, y * larger, WIDE, height * larger], at: [0, 0, WIDE, Math.floor(height * larger)], radius: RADIUS }], height: Math.floor(height * larger) } };
  };
  const question = (name: string, merges: Merged) => () => withQuestion(shooting, HISTORY, merges, async (page) => ({ [name]: whole(await cut(page, "git-merge-question")) }));
  /** High enough for a whole edit and the test after it. */
  const TERMINAL_HEIGHT = 370;
  /** The question over what the agent's own program asks: as high as its three lines, so the card stays whole in its slot. */
  const asking = (name: string, act?: (page: Page) => Promise<void>) => async () => {
    const card = await task(TWO_WAIT, "refund", async (page) => { await act?.(page); return cut(page, "work-ask"); });
    return { [name]: stacked(pieceOf(card, 0, 0), await terminalOver({ shop: TWO_WAIT, screen: { task: "refund", stage: "asks" } }, 94)) };
  };

  return [
    async () => ({ terminal: stacked(await terminalOver({ shop: { ship: "tests", refund: "asks" }, screen: { task: "ship", stage: "tests" } }, TERMINAL_HEIGHT)) }),
    async () => ({ told: stacked(await terminalOver(TOLD, TERMINAL_HEIGHT, { hasPrompt: true })) }),
    async () => {
      const [helpers, changes] = await Promise.all(["work-subagents", "work-changes"].map((id) => task(TOLD.shop, "refund", (page) => cut(page, id))));
      return { subagents: stacked(pieceOf(helpers!, 0, 0), pieceOf(changes!, 0, 0)) };
    },
    only("waiting", TWO_WAIT, "ship", "work-project-group"),
    asking("ask"),
    asking("instead", (page) => writeInstead(page, words)),
    () => task({ ship: "finished", refund: "sends" }, "ship", async (page) => {
      const part = await cut(page, "work-came");
      const [leftOut, notChecked, decided] = [await part.boxOf('[data-section="leftOut"]'), await part.boxOf('[data-section="notChecked"]'), await part.boxOf('[data-section="decided"]')];
      return { report: whole(part, { leftOut: [room(leftOut)], notChecked: [room(around([notChecked, decided]))] }) };
    }),
    only("changes", { ship: "finished", refund: "sends" }, "ship", "work-changes"),
    overlap, only("otherTask", goesOn, "search", "work-changes"), map, question("clean", "refund"), question("conflict", "search"),
    () => withQuestion(shooting, HISTORY, "refund", async (page) => {
      await mergeIt(page, words);
      await markTree(page);
      // main's line runs along the tree's own edge, so the ground around the tree comes along.
      const [side, above] = [14, 12];
      const tree = await cutLonePart(page, words, TREE, WIDE - 2 * side, { air: { x: side, y: above }, styles: TREE_ASKS });
      const said = await tree.boxOf("button", words.app.undo);
      const commit = await tree.boxOf(byId("git-tree-row"));
      return { merged: whole({ ...tree, width: WIDE, height: tree.height + above }, { undo: [roundBox([side - 6, said[1] - 5, WIDE - 2 * side + 12, commit[1] + commit[3] - said[1] + 5])] }) };
    }),
    accounts,
    only("everyTask", EVERY_TASK, "photos", "work-project-group"),
  ];
}
