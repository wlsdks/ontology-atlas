import type { Browser, Page } from "@playwright/test";

import { bridgeCalls, installWorkStatusBridge } from "../../../../tests/e2e/work-status-bridge";
import { fakeOperations } from "../../../../tests/e2e/fake-operations";
import { actingRepository, MERGE_COMMIT, type ActingRepository } from "../../../../tests/e2e/git/acting-repository";
import { goToPlace } from "../../../../tests/e2e/git/git-bridge";
import { keepMapProbe, openMapOnApp } from "../../../../tests/e2e/map/open-map-on-app";
import { hashAt, mergeCommit, treeCommit, treeWith, twigAt } from "../../../../tests/helpers/branch-tree";
import { branchLike, refsWith } from "../../../../tests/helpers/repository-refs";
import { navigateInApp, openFolderFromFirstRun, workRows } from "../work/app-fixtures";
import { appPage, CAPTURED_AT, settle } from "../work/app-page";
import { refuseRealWindow } from "../work/example-only";
import { SHOP_ROOT } from "../work/shop-work";
import { answering, finishFades, installShop, offerHand } from "../work/site-shop";
import type { CaptureLocale } from "../work/words";
import { agentLines, HIDE_CURSOR, PROJECT_SCREEN, type AgentScreen } from "./agent-screen";
import { pastWork, shopAt, storyAccounts, terminalOf, type ShopMoment, type ShopTask } from "./story-shop";
import { around, grown, roundBox, type Box } from "./story-boxes";
import { branchOf, type StoryWords } from "./story-words";

/** Brings the app to each moment of the website's story. */

export interface Shooting { browser: Browser; baseUrl: string; locale: CaptureLocale; words: StoryWords }
export interface WindowOf { size: { width: number; height: number }; scale: number; textSize: "default" | "large" }

/** The Git rail tile would count this repository's own files, which the made-up shop does not have. */
const QUIET = `
  [data-testid="app-nav-rail-badge-git"] { visibility: hidden !important }
  [data-testid="route-announcer"] { display: none }
  * { caret-color: transparent !important; animation-duration: 0s !important }`;

async function storyPage({ browser, baseUrl, locale }: Shooting, { size, scale, textSize }: WindowOf): Promise<Page> {
  const page = await appPage(browser, { baseUrl, locale, scale, window: size });
  await page.addInitScript((chosen) => {
    localStorage.setItem("atlas.appearance.text-size", chosen);
    // The app takes a finish as read, and its row says less, once it stood a second in the window in front.
    document.hasFocus = () => false;
    // A question keeps its whole height; the terminal under it gives way before it is measured.
    addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: '[data-testid="work-ask"] { flex: none !important }' })));
    // A browser that only pretends to a sharper screen tells the terminal's canvas its size in the wrong pixels.
    Object.defineProperty(ResizeObserverEntry.prototype, "devicePixelContentBoxSize", {
      get(this: ResizeObserverEntry) {
        const { inlineSize, blockSize } = this.contentBoxSize[0]!;
        return [{ inlineSize: Math.round(inlineSize * devicePixelRatio), blockSize: Math.round(blockSize * devicePixelRatio) }];
      },
    });
  }, textSize);
  return page;
}

export async function beQuiet(page: Page, { app }: StoryWords): Promise<void> {
  await refuseRealWindow(page);
  await page.addStyleTag({ content: QUIET });
  // The bar still waits for figures that no program behind the picture will send.
  await page.evaluate((waits) => {
    for (const each of document.querySelectorAll<HTMLElement>("*")) if (!each.children.length && each.textContent === waits) each.style.visibility = "hidden";
  }, app.reading);
}

const TOLD_WITHIN_MS = 10_000;
/** How many columns and rows the app gave a program's terminal, as it told the program's host. */
export async function gridOf(page: Page, terminal: string): Promise<{ cols: number; rows: number }> {
  const until = Date.now() + TOLD_WITHIN_MS;
  for (;;) {
    const { invoked } = await bridgeCalls(page);
    const told = invoked.filter(({ command }) => command === "terminal_resize").map(({ args }) => JSON.parse(args) as { id: string; cols: number; rows: number });
    const last = told.findLast(({ id }) => id === terminal);
    if (last) return last;
    if (Date.now() > until) throw new Error(`the app never told ${terminal} its size`);
    await page.waitForTimeout(100);
  }
}

async function openWork(shooting: Shooting, window: WindowOf, moment: ShopMoment, task: ShopTask, output: Record<string, string> = {}): Promise<Page> {
  const { locale, words } = shooting;
  const page = await storyPage(shooting, window);
  await installShop(page, locale);
  const shop = shopAt(moment, locale, words);
  await installWorkStatusBridge(page, shop.rows, shop.activity, { ...shop.options, output: { [`own-folder:${SHOP_ROOT}-1`]: PROJECT_SCREEN.join("\r\n"), ...output } });
  await answering(page, { agent_accounts_list: { is: "done", value: { accounts: storyAccounts(locale, words), chosen: { is: "account", id: "computer", isOwn: true } } } });
  await fakeOperations(page, pastWork(words));
  await offerHand(page);
  await openFolderFromFirstRun(page, locale);
  await navigateInApp(page, `/${locale}/work-status/`);
  await workRows(page).filter({ hasText: words.tasks[task].title }).getByRole("button").first().click();
  return page;
}

export interface TaskShown { page: Page; lines: number; rows: number }

/** Work with one task open, its agent's program in the terminal; the program is drawn for the columns the app gives it. */
export async function openTask(shooting: Shooting, window: WindowOf, moment: ShopMoment, screen: AgentScreen): Promise<TaskShown> {
  const terminal = terminalOf(screen.task);
  const open = async (scale: number, output: Record<string, string>) => {
    const page = await openWork(shooting, { ...window, scale }, moment, screen.task, output);
    await page.locator(".xterm-screen").filter({ visible: true }).first().waitFor();
    await settle(page);
    return page;
  };
  const probe = await open(1, {});
  const { cols: columns } = await gridOf(probe, terminal);
  await probe.context().close();
  const lines = agentLines(screen, columns, shooting.words);
  const page = await open(window.scale, { [terminal]: HIDE_CURSOR + lines.join("\r\n") });
  const { cols: shownIn, rows } = await gridOf(page, terminal);
  if (shownIn !== columns) throw new Error(`the terminal of ${screen.task} was drawn for ${columns} columns and has ${shownIn}`);
  await page.waitForTimeout(500);
  return { page, lines: lines.length, rows };
}

/** The same without a program in the terminal, for a part that is cut out of the window. */
export async function openTaskQuietly(shooting: Shooting, window: WindowOf, moment: ShopMoment, task: ShopTask, lines: readonly string[] = []): Promise<Page> {
  const page = await openWork(shooting, window, moment, task, { [terminalOf(task)]: HIDE_CURSOR + lines.join("\r\n") });
  await page.locator(".xterm-screen").filter({ visible: true }).first().waitFor();
  await settle(page);
  return page;
}

/** The box for a new task with its sentence written. New tasks open on the person's own account. */
export async function openNewTask(shooting: Shooting, window: WindowOf, moment: ShopMoment, task: "ship" | "photos"): Promise<Page> {
  const page = await openWork(shooting, window, moment, "search");
  await settle(page);
  await page.getByTestId("work-new").click();
  await page.getByTestId("work-box").waitFor();
  await page.waitForTimeout(500);
  await page.keyboard.type(shooting.words.tasks[task].asked);
  await page.waitForTimeout(300);
  return page;
}

export async function openAccountMenu(page: Page): Promise<void> {
  await page.getByTestId("new-worktree-agent").click();
  await page.getByTestId("new-worktree-agent-options").waitFor();
  await page.waitForTimeout(500);
}

export async function pickAccount(page: Page, name: string): Promise<void> {
  await page.getByTestId("new-worktree-agent-options").getByText(name, { exact: true }).click();
  await page.getByTestId("new-worktree-agent").filter({ hasText: name }).waitFor();
  await page.waitForTimeout(500);
}

const HISTORY = { main: [10, 11, 12], ship: 90, search: 91, refund: 92 } as const;
/** Git's own history of the shop: three branches that hang on main, whose merge would stop in one file. */
export type Merged = "search" | "refund";
export async function openBranches(shooting: Shooting, window: WindowOf, merges: Merged = "search"): Promise<Page> {
  const { locale, words } = shooting;
  const page = await storyPage(shooting, window);
  await installShop(page, locale);
  const at = (minutes: number) => new Date(CAPTURED_AT - minutes * 60_000).toISOString();
  const shortHash: Record<number, string> = { 10: "17f3a9d0", 11: "c86b04e5", 12: "3e9d71aa", 90: "9c41e07b", 91: "5ad8f213", 92: "e2706bc4" };
  const commit = (n: number, subject: string, minutes: number) => treeCommit(n, { subject, author: "Dana", isoTime: at(minutes), shortHash: shortHash[n]! });
  const past = HISTORY.main.map((n, index) => commit(n, words.commits.main[index]!, 300 + index * 170));
  const hanging = [["ship", 3], ["search", 2], ["refund", 1]] as const;
  const named = [...past, ...hanging.map(([task], index) => commit(HISTORY[task], words.commits[task], 4 + index * 6))];
  const branch = (task: "ship" | "search" | "refund") => branchOf(words.tasks[task].title);
  const twig = (index: number) => twigAt(branch(hanging[index]![0]), HISTORY[hanging[index]![0]], hanging[index]![1]);
  const head = hashAt(10);
  let repository: ActingRepository | null = null;
  const refs = refsWith({ head: { kind: "branch", name: "main", hash: head }, branches: [branchLike("main", head, { isCurrent: true, committedAt: at(300) }), ...hanging.map(([task], index) => branchLike(branch(task), hashAt(HISTORY[task]), { committedAt: at(4 + index * 5) }))] });
  const newest = [{ kind: "mine" as const, hash: head }, [twig(0), twig(1)]] as [{ kind: "mine"; hash: string }, ReturnType<typeof twigAt>[]];
  const apart = () => treeWith({ checkedOut: "main", mine: [...HISTORY.main], below: 4, meets: null, commits: named, places: [newest, [{ kind: "mine", hash: hashAt(11) }, [twig(2)]]] });
  // As Rust answers once Git has made the merge: main's own commit for it on top, the branch inside main.
  const knot = { ...mergeCommit(7, 1), hash: MERGE_COMMIT, shortHash: "4d2c90e1", subject: `Merge branch '${branch("refund")}'`, author: "Dana", isoTime: at(0), pullRequestTitle: null };
  const joined = () => treeWith({ checkedOut: "main", mine: [7, ...HISTORY.main], below: 4, meets: null, commits: [...named, knot], places: [newest], inside: [{ names: [branch("refund")], hash: hashAt(HISTORY.refund), holder: "main", by: MERGE_COMMIT }] });
  const isMerged = (): boolean => repository?.pressed.some(({ act }) => act === "branch_merge") ?? false;
  Object.defineProperty(refs.branches[0]!, "committedAt", { enumerable: true, get: () => at(isMerged() ? 0 : 300) });
  repository = await actingRepository(page, {
    refs, tree: () => (isMerged() ? joined() : apart()), commits: past, ownName: "Dana",
    merged: { [MERGE_COMMIT]: [commit(HISTORY.refund, words.commits.refund, 14)] }, histories: { [hashAt(HISTORY.search)]: [commit(HISTORY.search, words.commits.search, 10)] },
  });
  const { commits, files, conflicts } = merges === "search" ? { commits: 2, files: 2, conflicts: ["src/shown.mjs"] } : { commits: 1, files: 1, conflicts: [] };
  repository.mergeLooks({ commits, brings: { kind: "merge", files, conflicts: { total: conflicts.length, names: conflicts }, undecided: { total: 0, names: [] } } });
  await fakeOperations(page, { merge_count: () => ({ here: { branch: "main", head }, commit: hashAt(HISTORY[merges]), commits, leftFrom: "here", against: null }) });
  await openMapOnApp(page, `/${locale}/topology/?guides=off`);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor();
  await goToPlace(page, "history");
  await branchRow(page, words).waitFor();
  await settle(page);
  return page;
}

export const branchRow = (page: Page, words: StoryWords, task: Merged = "search") => page.locator(`[data-testid="git-tree-row"][data-branch="${branchOf(words.tasks[task].title)}"]`);

export async function liftBranch(page: Page, words: StoryWords, task: Merged = "search"): Promise<void> {
  const row = (await branchRow(page, words, task).boundingBox())!;
  await page.mouse.move(row.x + 200, row.y + 20);
  await page.mouse.down();
  await page.mouse.move(row.x + 230, row.y + 40, { steps: 4 });
  await page.getByTestId("git-merge-target").waitFor();
  await page.waitForTimeout(500);
}

export async function holdOverMain(page: Page): Promise<void> {
  const target = (await page.getByTestId("git-merge-target").boundingBox())!;
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 6 });
  await page.waitForTimeout(500);
}

export async function dropOnMain(page: Page, task: Merged = "search"): Promise<void> {
  await page.mouse.up();
  const question = page.getByTestId("git-merge-question");
  await (task === "search" ? question.getByText("shown.mjs").first() : question.locator('[data-testid="git-merge-go"]:enabled')).waitFor();
  await page.waitForTimeout(900);
  await finishFades(page);
}

/** Presses Merge in the app's own question, and waits until the way back is offered. */
export async function mergeIt(page: Page, words: StoryWords): Promise<void> {
  await page.getByTestId("git-merge-go").click();
  await undoMerge(page, words).waitFor();
  await page.waitForTimeout(1_500);
  await finishFades(page);
}
export const undoMerge = (page: Page, words: StoryWords) => page.getByRole("button").filter({ hasText: words.app.undo, visible: true });

/** Settings of the agents: both accounts signed in, each with what is left of its plan. */
export async function openAgents(shooting: Shooting, window: WindowOf): Promise<Page> {
  const { locale, words } = shooting;
  const page = await storyPage(shooting, window);
  await installShop(page, locale);
  await answering(page, {
    agent_accounts_list: { is: "done", value: { accounts: storyAccounts(locale, words), chosen: null } },
    acp_detect_runtimes: [{ id: "claude-acp", cliPath: "/opt/homebrew/bin/claude", state: "ready" }],
    agent_sign_in: { is: "program", path: "/opt/homebrew/bin/claude", version: "2.1.330", signIn: { is: "signedIn", address: null }, before: null, sameAs: null },
  });
  await openFolderFromFirstRun(page, locale);
  await navigateInApp(page, `/${locale}/agents/?tab=agents`);
  await page.getByTestId("agents-account").nth(1).waitFor();
  await settle(page);
  await page.waitForTimeout(900);
  return page;
}

const PAYMENTS = "domain:payment";
interface MapNode { id: string; x: number; y: number }

/** Where Payments stands in the window, which the map's canvas tells through its probe alone. */
export async function paymentsOnMap(page: Page): Promise<MapNode> {
  const found = await page.evaluate((id) => {
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
    const node = (window as unknown as { __atlasMap: { nodes: () => MapNode[] } }).__atlasMap.nodes().find((each) => each.id === id);
    return node ? { id, x: canvas.left + node.x, y: canvas.top + node.y } : null;
  }, PAYMENTS);
  if (!found) throw new Error("the map draws no Payments");
  return found;
}

interface Drawn { text: string; box: Box; at: number }

/** Keeps where the map's canvas last wrote each word: it is ink there, which no element tells of. */
const keepWritten = (page: Page) => page.addInitScript(() => {
  const written = new Map<string, Drawn>();
  Object.assign(window, { __writtenOnMap: written });
  const write = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (this: CanvasRenderingContext2D, text: string, x: number, y: number, ...rest: number[]) {
    const canvas = this.canvas;
    if (canvas instanceof HTMLCanvasElement && canvas.isConnected && this.globalAlpha > 0.1) {
      const { a, d, e, f } = this.getTransform();
      const { left, top, width } = canvas.getBoundingClientRect();
      const share = width / canvas.width;
      const ink = this.measureText(text);
      const at = performance.now();
      const box = [left + (e + a * (x - ink.actualBoundingBoxLeft)) * share, top + (f + d * (y - ink.actualBoundingBoxAscent)) * share, a * (ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight) * share, d * (ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent) * share] as const;
      written.set(`${text} ${Math.round(box[0])} ${Math.round(box[1])}`, { text, box, at });
    }
    return write.call(this, text, x, y, ...(rest as []));
  };
});

/** What a visitor may take for Payments: its mark with the ring, and its name and the count under that where the map has room to write them. */
export async function paymentsToPress(page: Page, words: StoryWords): Promise<Box> {
  const { x, y } = await paymentsOnMap(page);
  const drawn = await page.evaluate(() => {
    const all = [...(window as unknown as { __writtenOnMap: Map<string, Drawn> }).__writtenOnMap.values()];
    const latest = Math.max(...all.map(({ at }) => at));
    return all.filter(({ at }) => latest - at < 200);
  });
  const mark: Box = [x - 26, y - 26, 52, 52];
  const name = drawn.find(({ text, box }) => text === words.parts.payments && Math.hypot(box[0] + box[2] / 2 - x, box[1] - y) < 120)?.box;
  // A name that would stand on another cell is left out there, and the mark alone is what there is to press.
  if (!name) return roundBox(mark);
  const middle = name[0] + name[2] / 2;
  const under = drawn.map(({ box }) => box).filter((box) => box !== name && box[1] > name[1] + name[3] - 2 && box[1] < name[1] + name[3] + 16 && Math.abs(box[0] + box[2] / 2 - middle) < 6);
  return roundBox(around([mark, grown(name, 6), ...under.map((box) => grown(box, 6))]));
}

/** The map as Neural draws it, whole in the window. */
export async function openNeuralMap(shooting: Shooting, window: WindowOf): Promise<Page> {
  const { locale, words } = shooting;
  const page = await storyPage(shooting, window);
  await installShop(page, locale);
  await keepWritten(page);
  await keepMapProbe(page);
  await openMapOnApp(page, `/${locale}/topology/?guides=off`);
  await page.locator('[data-testid="ontology-map-canvas"]').waitFor();
  const fold = page.getByTestId("topology-index-fold");
  if (await fold.isVisible()) await fold.click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(1_500);
  await page.keyboard.press("0");
  await page.waitForTimeout(1_500);
  await page.getByRole("button", { name: new RegExp(`^${words.app.view}`) }).first().click();
  await page.getByTestId("topology-view-3d-choice-neural").click();
  await page.waitForTimeout(4_500);
  return page;
}

export async function choosePayments(page: Page): Promise<void> {
  const { x, y } = await paymentsOnMap(page);
  await page.mouse.click(x, y);
  await page.waitForTimeout(3_200);
}
