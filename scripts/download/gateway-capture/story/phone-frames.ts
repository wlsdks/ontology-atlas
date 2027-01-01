import type { Page } from "@playwright/test";

import type { Carried, Moment, Place, Places } from "../../../../src/views/download/lib/play/moments";
import type { AgentScreen } from "./agent-screen";
import type { Piece, Veil } from "./compose-picture";
import { from, HISTORY, markTree, PHONE_SCALE, pieceOf, RADIUS, TALL, TALL_PLAIN, TREE, TREE_ASKS } from "./phone-parts";
import { cutLonePart, type LonePart } from "./lone-part";
import {
  beQuiet, choosePayments, dropOnMain, holdOverMain, liftBranch, openAccountMenu, openBranches, openNeuralMap, openNewTask, openTaskQuietly, paymentsOnMap, paymentsToPress, pickAccount,
  type Shooting,
} from "./open-story";
import { railPlace, roundBox, type Box } from "./story-boxes";
import { phoneTerminals } from "./phone-terminal";
import type { ShopMoment } from "./story-shop";
import { branchOf } from "./story-words";
import { besideRing, TASK_MOMENTS } from "./wide-windows";

/** The same story for a phone: at each moment the one or two real parts of the app it is about, at a phone's width, in one slot of the same height. */

export const SLOT = { width: 358, height: 448 };
const GAP = 8;
/** The rail beside a part, so that its place can be pressed. */
const RAIL = 52;
const RAIL_TOP = 44;

export interface PhoneShot { layers: (Piece | Veil)[]; place: Place }
type Shots = Partial<Record<Moment | Carried, PhoneShot>>;
export interface PhoneStory {
  shots: Shots;
  carry?: Places["carry"];
  /** Real parts that stand by themselves elsewhere on the site, by the name of their picture. */
  alone?: Record<string, LonePart>;
  /** The phone's whole map with Payments chosen, of which a chapter shows a part. */
  chosenMap?: Buffer;
}

const by = ([x, y, width, height]: Box, dx: number, dy: number): Box => roundBox([x + dx, y + dy, width, height]);

const LIST = '[data-testid="work-project-group"]';

export function phoneStory(shooting: Shooting): (() => Promise<PhoneStory>)[] {
  const { words } = shooting;
  const at = Object.fromEntries(TASK_MOMENTS.map((moment) => [moment.moment, moment])) as unknown as Record<Moment, { shop: ShopMoment; screen: AgentScreen }>;
  const rowWith = (title: string) => ['[data-testid="work-row"]', title] as const;

  const terminalPiece = phoneTerminals(shooting);
  const under = (y: number, x = 0): Box => [x, y, SLOT.width - x, SLOT.height - y];

  const terminalAlone = (moment: Moment) => async (): Promise<PhoneStory> => ({ shots: { [moment]: { layers: [(await terminalPiece(at[moment], under(0))).piece], place: { lit: [] } } } });

  /** A part, and under it the terminal that fills the slot to its foot. */
  const partOverTerminal = (moment: Moment, selector: string, press: ((part: LonePart) => Promise<Box>) | "prompt" | null) => async (): Promise<PhoneStory> => {
    const { shop, screen } = at[moment];
    const [part, pressed] = await from(openTaskQuietly(shooting, TALL, shop, screen.task), async (page) => {
      const cut = await cutLonePart(page, words, selector, SLOT.width, { styles: '[data-testid="work-ask"] ::placeholder { white-space: nowrap }' });
      return [cut, typeof press === "function" ? roundBox(await press(cut)) : null] as const;
    });
    const below = await terminalPiece(at[moment], under(part.height + GAP), { hasPrompt: press === "prompt" });
    const place: Place = press === "prompt" ? { press: below.prompt, point: [196, below.prompt[1] + 28], lit: [] } : { ...(pressed && { press: pressed }), lit: [] };
    return { shots: { [moment]: { layers: [pieceOf(part, 0, 0), below.piece], place } }, ...(moment === "report" && { alone: { report: part } }) };
  };

  /** The rail as the window has it, down to the slot's foot, and the place in it to press. */
  async function railPiece(page: Page, place: "map" | "git" | "workStatus"): Promise<{ piece: Piece; press: Box }> {
    const { press } = await railPlace(page, place);
    await beQuiet(page, words);
    const png = await page.screenshot({ clip: { x: 0, y: RAIL_TOP, width: RAIL, height: SLOT.height } });
    return { piece: { png, scale: PHONE_SCALE, at: [0, 0, RAIL, SLOT.height], radius: 10 }, press: by(press, 0, -RAIL_TOP) };
  }

  const goesOn = async (): Promise<PhoneStory> => {
    const width = SLOT.width - RAIL;
    const { shop, screen } = at["goesOn"];
    const { rail, changes } = await from(openTaskQuietly(shooting, TALL, shop, screen.task), async (page) => ({ rail: await railPiece(page, "map"), changes: await cutLonePart(page, words, '[data-testid="work-changes"]', width) }));
    const { piece } = await terminalPiece(at["goesOn"], under(changes.height + GAP, RAIL));
    return { shots: { "goesOn": { layers: [rail.piece, pieceOf(changes, RAIL, 0), piece], place: { press: rail.press, lit: [] } } } };
  };

  /** The box for a new task, which the app never lays out this narrow by itself. A little wider than the slot its words break as they should, and once shrunk to it no letter is under 12 px. */
  const LAID = 380;
  const SHRUNK = SLOT.width / LAID;
  const AIR = { x: 12, y: 16 };
  const NARROW = `
    [data-testid="work-recent"], [data-testid="work-recent"] * { min-width: 0 !important }
    [data-testid="work-recent"] > * { grid-template-columns: minmax(0, 1fr) !important; margin-inline: 0 !important }
    [data-testid="work-recent"] li:nth-child(n + 2), [data-testid="work-recent"] li:nth-child(n + 2) * { visibility: hidden !important }`;
  /** With the first of the finished tasks: the slot would cut the next one through its words. */
  const cutBox = async (page: Page): Promise<LonePart> => {
    const box = await cutLonePart(page, words, '[data-testid="work-box"]', LAID - 2 * AIR.x, { air: AIR, styles: NARROW });
    const [, top, , height] = await inBox(box, "work-recent-row");
    if (top + height > SLOT.height) throw new Error("the slot of a phone cuts the first finished task");
    return box;
  };
  const boxPiece = (box: LonePart): Piece => ({ png: box.png, scale: PHONE_SCALE / SHRUNK, at: [0, 0, SLOT.width, SLOT.height], radius: 14, ground: box.ground });
  const inBox = async (box: LonePart, id: string): Promise<Box> => roundBox(by(await box.boxOf(`[data-testid="${id}"]`), AIR.x, AIR.y).map((side) => side * SHRUNK) as unknown as Box);
  const newTask = (shop: ShopMoment, task: "ship" | "photos", account: string | null) => (async () => {
    const page = await openNewTask(shooting, TALL, shop, task);
    if (account) {
      await openAccountMenu(page);
      await pickAccount(page, account);
    }
    return page;
  })();
  const ready = (moment: Moment, shop: ShopMoment, task: "ship" | "photos") => (): Promise<PhoneStory> => from(newTask(shop, task, words.accounts.work), async (page) => {
    const box = await cutBox(page);
    return { shots: { [moment]: { layers: [boxPiece(box)], place: { press: await inBox(box, "work-box-start"), lit: [] } } } };
  });
  const goingOn = at["goesOn"].shop;
  const chooseAccount = async (): Promise<PhoneStory> => {
    const { box, agent } = await from(newTask(goingOn, "photos", null), async (page) => { const cut = await cutBox(page); return { box: cut, agent: await inBox(cut, "new-worktree-agent") }; });
    const { menu, company } = await from(openNewTask(shooting, TALL_PLAIN, goingOn, "photos"), async (page) => {
      await openAccountMenu(page);
      const cut = await cutLonePart(page, words, '[data-testid="new-worktree-agent-options"]', SLOT.width - 2 * AIR.x);
      return { menu: cut, company: await cut.boxOf('[role="menuitemradio"], [data-lone] [role="option"], [data-lone] [role="radio"]', words.accounts.work) };
    });
    // Under the choice, and whole in the slot.
    const top = Math.min(agent[1] + agent[3] + 4, SLOT.height - menu.height - 6);
    return {
      shots: {
        // Its corner lies on Start here, so the needle points at its middle instead.
        next: { layers: [boxPiece(box)], place: { press: agent, point: [agent[0] + agent[2] / 2, agent[1] + agent[3] - 6], lit: [] } },
        accounts: { layers: [boxPiece(box), pieceOf(menu, AIR.x, top, { radius: 10 })], place: { press: by(company, AIR.x, top), lit: [] } },
      },
    };
  };

  /** The whole app at the phone's own width, without what would stand over the map there. */
  const OVER_MAP = ["topology-index-tab", "topology-cluster-hint", "map-bottom-row", "map-camera-line", "topology-readout-stack", "map-detail-panel", "topology-node-panel", "moru"];
  const MAP_WINDOW = { width: 358, height: 540 };
  const MAP_TOP = 46;
  const MAP_WIDTH = 350;
  const map = async (): Promise<PhoneStory> => from(openNeuralMap(shooting, { size: MAP_WINDOW, scale: PHONE_SCALE, textSize: "default" }), async (page) => {
    await page.addStyleTag({ content: `${OVER_MAP.flatMap((id) => [`[data-testid="${id}"]`, `[data-testid="${id}"] *`]).join(", ")} { visibility: hidden !important }` });
    await beQuiet(page, words);
    const layersNow = async (): Promise<Piece[]> => {
      await page.mouse.move(5, MAP_WINDOW.height - 5);
      await page.waitForTimeout(900);
      return [{ png: await page.screenshot(), scale: PHONE_SCALE, from: [0, MAP_TOP, MAP_WIDTH, SLOT.height], at: [0, 0, MAP_WIDTH, SLOT.height], radius: RADIUS }];
    };
    const { x, y } = await paymentsOnMap(page);
    const git = await railPlace(page, "git");
    const whole = await layersNow();
    const payments = await paymentsToPress(page, words);
    await choosePayments(page);
    await page.evaluate(() => {
      let panel = document.querySelector<HTMLElement>('[data-testid="map-detail-panel-close"]');
      while (panel && panel.getBoundingClientRect().width < 300) panel = panel.parentElement;
      for (const each of panel ? [panel, ...panel.querySelectorAll<HTMLElement>("*")] : []) each.style.setProperty("visibility", "hidden", "important");
    });
    const chosen = await layersNow();
    return { shots: { map: { layers: whole, place: { press: by(payments, 0, -MAP_TOP), point: besideRing(x, y - MAP_TOP), lit: [] } }, payments: { layers: chosen, place: { press: by(git.press, 0, -MAP_TOP), lit: [] } } }, chosenMap: chosen[0]!.png };
  });

  const HEAD = 64;
  const branches = async (): Promise<PhoneStory> => {
    const searched = `[data-testid="git-tree-row"][data-branch="${branchOf(words.tasks.search.title)}"]`;
    const { band, rail } = await from(openBranches(shooting, HISTORY), async (page) => ({ rail: await railPiece(page, "workStatus"), band: await cutLonePart(page, words, '[data-testid="git-band"]', SLOT.width) }));
    const { tree, row } = await from(openBranches(shooting, HISTORY), async (page) => { await markTree(page); const cut = await cutLonePart(page, words, TREE, SLOT.width, { styles: TREE_ASKS }); return { tree: cut, row: await cut.boxOf(searched) }; });
    const beside = await from(openBranches(shooting, HISTORY), async (page) => { await markTree(page); return cutLonePart(page, words, TREE, SLOT.width - RAIL, { styles: TREE_ASKS }); });
    const targetAt = (isOver: boolean) => from(openBranches(shooting, HISTORY), async (page) => {
      await liftBranch(page, words);
      const { width, height } = (await page.getByTestId("git-merge-plate").boundingBox())!;
      if (isOver) await holdOverMain(page);
      return { target: await cutLonePart(page, words, '[data-testid="git-merge-target"]', SLOT.width), plate: [Math.round(width), Math.round(height)] as const };
    });
    const [lifted, over] = await Promise.all([targetAt(false), targetAt(true)]);
    const question = await from(openBranches(shooting, HISTORY), async (page) => {
      await liftBranch(page, words);
      await holdOverMain(page);
      await dropOnMain(page);
      const cut = await cutLonePart(page, words, '[data-testid="git-merge-question"]', SLOT.width);
      return { cut, cancel: await cut.boxOf("button", words.app.cancel) };
    });
    const underHead = (head: LonePart): Piece[] => [
      pieceOf(head, 0, 0, { at: [0, 0, SLOT.width, HEAD], ground: head.ground }),
      pieceOf(tree, 0, HEAD + GAP, { at: [0, HEAD + GAP, SLOT.width, SLOT.height - HEAD - GAP], ground: tree.ground }),
    ];
    const carried: Box = roundBox([0, row[1] + HEAD + GAP, SLOT.width, row[3]]);
    const middle = (SLOT.height - question.cut.height) / 2;
    return {
      shots: {
        branches: { layers: underHead(band), place: { press: carried, point: [196, carried[1] + 50], lit: [] } },
        lifted: { layers: underHead(lifted.target), place: { lit: [] } },
        over: { layers: underHead(over.target), place: { lit: [] } },
        conflict: { layers: [...underHead(band), { veil: 0.62 }, pieceOf(question.cut, 0, middle, { radius: 16 })], place: { press: by(question.cancel, 0, middle), lit: [] } },
        cancelled: { layers: [rail.piece, pieceOf(beside, RAIL, 0, { at: [RAIL, 0, SLOT.width - RAIL, SLOT.height], ground: beside.ground })], place: { press: rail.press, lit: [] } },
      },
      carry: { row: carried, drop: [0, 0, SLOT.width, HEAD], plate: lifted.plate },
    };
  };

  const { ship, refund } = words.tasks;
  return [
    ready("start", { ship: null, refund: "tests" }, "ship"), ready("workAccount", goingOn, "photos"), chooseAccount,
    ...(["begins", "searches", "edits"] as const).map(terminalAlone),
    partOverTerminal("waits", LIST, (list) => list.boxOf(...rowWith(refund.title))),
    partOverTerminal("asks", '[data-testid="work-ask"]', (ask) => ask.boxOf('[data-testid="work-ask-allow"]')),
    partOverTerminal("allowed", LIST, null),
    partOverTerminal("finished", LIST, (list) => list.boxOf(...rowWith(ship.title))),
    partOverTerminal("report", '[data-testid="work-came"]', "prompt"),
    partOverTerminal("end", LIST, null),
    goesOn, map, branches,
  ];
}
