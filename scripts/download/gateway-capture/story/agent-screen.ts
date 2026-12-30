import type { ShopTask } from "./story-shop";
import { HISTORY_FILE, SEND_MAIL } from "./story-shop";
import type { StoryWords } from "./story-words";

/** What an agent's program shows in the app's terminal at each moment of the story. Written for the made-up shop, not recorded. */

export type AgentScreen =
  | { task: Extract<ShopTask, "ship">; stage: "reads" | "searches" | "edits" | "tests" | "finished" | "replies" | "goesOn" }
  | { task: Extract<ShopTask, "refund">; stage: "asks" | "sends" | "told" }
  | { task: Extract<ShopTask, "search">; stage: "tests" }
  | { task: Extract<ShopTask, "photos">; stage: "reads" };

const RESET = "\x1b[0m";
const paint = (code: string) => (text: string) => `\x1b[${code}m${text}${RESET}`;
const [dim, bold, white, green] = [paint("2"), paint("1"), paint("97"), paint("32")];
const ADDED = "48;2;32;56;40";
const REMOVED = "48;2;66;34;36";
const PLAIN_TEXT = /\x1b\[[\d;]*m/g;

/** Terminal columns: a Hangul letter takes two. */
const columnsOf = (text: string) => [...text.replace(PLAIN_TEXT, "")].reduce((all, letter) => all + (/[\u1100-\uffdc]/.test(letter) ? 2 : 1), 0);

const DONE = green("●");
const BUSY = dim("●");
const TELLS = white("●");
const call = (dot: string, tool: string, about: string) => `${dot} ${bold(tool)}(${about})`;
const returned = (text: string) => `  ⎿  ${text}`;
const asked = (text: string) => `${dim("❯")} ${text}`;
const BAND = { added: (text: string, columns: number) => band(ADDED, text, columns), removed: (text: string, columns: number) => band(REMOVED, text, columns) };
const band = (ground: string, text: string, columns: number) => paint(ground)(text + " ".repeat(Math.max(0, columns - 2 - columnsOf(text))));

const prompt = (columns: number, written = "") => ["─".repeat(columns), `❯ ${written}`, "─".repeat(columns), dim("  ? for shortcuts")];
const working = (columns: number) => [dim("· Working…"), "", ...prompt(columns)];

function shipLines(stage: Extract<AgentScreen, { task: "ship" }>["stage"], columns: number, { tasks, ship, money }: StoryWords): string[] {
  const starts = [asked(tasks.ship.asked), "", `${TELLS} ${ship.begins}`, ""];
  if (stage === "reads") return [...starts, call(BUSY, "Read", "src/total.mjs"), returned(dim("Reading…")), "", ...working(columns)];
  const searched = [
    ...starts, call(DONE, "Read", "src/total.mjs"), returned("Read 11 lines"), "",
    call(DONE, "Bash", "rg -n FREE_SHIPPING_OVER src"), returned(`src/total.mjs:1:export const FREE_SHIPPING_OVER = ${money.over};`), "     src/total.mjs:7:  const shipping = paid >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;", "",
  ];
  if (stage === "searches") return [...searched, ...working(columns)];
  const edited = [
    ...searched, call(DONE, "Update", "src/total.mjs"), returned("Added 2 lines, removed 1 line"),
    BAND.removed("     7 -  const shipping = paid >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;", columns), BAND.added(`     7 +  // ${ship.comment}`, columns), BAND.added("     8 +  const shipping = subtotal >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;", columns), "",
  ];
  if (stage === "edits") return [...edited, ...working(columns)];
  const tested = [...edited, call(DONE, "Update", "src/total.test.mjs"), returned("Added 4 lines"), ""];
  if (stage === "tests") return [...tested, call(BUSY, "Bash", "pnpm test"), returned(dim("Running…")), "", ...working(columns)];
  const finished = [
    ...tested, call(DONE, "Bash", "pnpm test"), returned("214 passed"), "", `${TELLS} ${ship.done}`, "",
    `  ${bold("Left out:")}`, `  - ${ship.leftOut} ${HISTORY_FILE}`, "", `  ${bold("Not checked:")}`, `  - ${ship.notChecked}`, "",
  ];
  if (stage === "finished") return [...finished, ...prompt(columns)];
  if (stage === "replies") return [...finished, ...prompt(columns, ship.reply)];
  return [...finished, asked(ship.reply), "", call(BUSY, "Read", HISTORY_FILE), returned(dim("Reading…")), "", ...working(columns)];
}

function refundLines(stage: "asks" | "sends" | "told", columns: number, { tasks, refund }: StoryWords): string[] {
  const starts = [
    asked(tasks.refund.asked), "", call(DONE, "Read", "src/mail/refund.mjs"), returned("Read 9 lines"), "",
    call(BUSY, "Agent", refund.helpers[0]!), returned(dim("In the background")), "",
    call(DONE, "Update", "src/mail/refund.mjs"), returned("Added 1 line, removed 1 line"),
    BAND.removed(`     4 -  const line = \`${refund.line} \${order.id}\`;`, columns), BAND.added(`     4 +  const line = \`${refund.line} \${order.number}\`;`, columns), "",
    call(BUSY, "Bash", SEND_MAIL),
  ];
  if (stage !== "asks") return [...starts, returned(dim("Running…")), "", dim("· Working…"), "", ...prompt(columns, stage === "told" ? refund.alsoDo : "")];
  return [
    ...starts, returned(dim("Waiting…")), "", "─".repeat(columns), ` ${bold("Bash command")}`, "", `   ${SEND_MAIL}`, `   ${dim(refund.why)}`, "", " Do you want to proceed?", " ❯ 1. Yes", "   2. No",
  ];
}

function searchLines(columns: number, { search }: StoryWords): string[] {
  const update = (file: string, change: string) => [call(DONE, "Update", file), returned(change), ""];
  return [
    asked(search.asked), "", `${TELLS} ${search.begins}`, "", call(DONE, "Read", "src/orders/list.mjs"), returned("Read 34 lines"), "",
    ...update("src/orders/list.mjs", "Added 2 lines, removed 1 line"), ...update("src/orders/list.test.mjs", "Added 4 lines"), ...update("src/shown.mjs", "Added 1 line, removed 1 line"),
    call(BUSY, "Bash", "pnpm test src/orders"), returned(dim("Running…")), "", ...working(columns),
  ];
}

function photosLines(columns: number, { tasks, photos }: StoryWords): string[] {
  return [
    asked(tasks.photos.asked), "", `${TELLS} ${photos.begins}`, "",
    call(DONE, "Bash", "rg -n photo src"), returned("(No output)"), "",
    call(BUSY, "Read", "src/reviews.mjs"), returned(dim("Reading…")), "", ...working(columns),
  ];
}

/** Breaks a line between words where the terminal ends, and hangs what follows under its own text. */
function folded(line: string, columns: number): string[] {
  if (columnsOf(line) <= columns) return [line];
  const indent = /^\s*(?:- )?/.exec(line.replace(PLAIN_TEXT, ""))![0].length;
  const hang = " ".repeat(Math.min(indent || 2, 5));
  const lines: string[] = [];
  let [current, taken] = ["", 0];
  for (const piece of line.match(/(?:\x1b\[[\d;]*m)+|\s+|[^\s\x1b]+/g) ?? []) {
    if (piece.startsWith("\x1b")) { current += piece; continue; }
    const width = columnsOf(piece);
    if (taken + width > columns && taken > hang.length) {
      if (piece.trim() === "") continue;
      lines.push(current);
      [current, taken] = [hang, hang.length];
    }
    current += piece;
    taken += width;
  }
  return [...lines, current];
}

/** The lines at the foot of the screen that wait for a person: a rule, the line itself, a rule and a hint. */
export const PROMPT_LINES = 4;

export function agentLines(screen: AgentScreen, columns: number, words: StoryWords): string[] {
  const lines = screen.task === "ship" ? shipLines(screen.stage, columns, words) : screen.task === "refund" ? refundLines(screen.stage, columns, words) : screen.task === "search" ? searchLines(columns, words) : photosLines(columns, words);
  return lines.flatMap((line) => folded(line, columns));
}

export const HIDE_CURSOR = "\x1b[?25l";

/** The project's own terminal, under the screen for a new task. */
export const PROJECT_SCREEN = [
  "", ` ${paint("90")("$")} pnpm dev`, "", " > shop dev", " > node scripts/serve.mjs --watch", "", ` ${green("ready")}   shop at http://localhost:4310`, ` ${paint("90")("08:41")}   GET /cart          200   12 ms`, ` ${paint("90")("08:41")}   GET /orders/1042   200   18 ms`, "",
];
