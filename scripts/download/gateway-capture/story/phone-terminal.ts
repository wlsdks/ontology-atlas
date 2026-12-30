import { agentLines, PROMPT_LINES, type AgentScreen } from "./agent-screen";
import type { Piece } from "./compose-picture";
import { cutLonePart } from "./lone-part";
import { gridOf, openTaskQuietly, type Shooting } from "./open-story";
import { from, pieceOf, TALL_PLAIN } from "./phone-parts";
import { boxOf, roundBox, type Box } from "./story-boxes";
import { terminalOf, type ShopMoment } from "./story-shop";

/** An agent's terminal cut to a phone's width, its program drawn for the letters that fit there. */

const TERMINAL = ".terminal.xterm";
const AIR = 8;
/** So many lines at most are left out for that. */
const MOST_LEFT_OUT = 5;

export interface PhoneTerminal { piece: Piece; prompt: Box }
export function phoneTerminals(shooting: Shooting) {
  const { words } = shooting;
  /** What a terminal of that width shows: its columns, and the height of a line. */
  const grids = new Map<number, Promise<{ columns: number; lineHeight: number }>>();
  const gridFor = (width: number) => {
    if (!grids.has(width)) {
      grids.set(width, from(openTaskQuietly(shooting, { ...TALL_PLAIN, scale: 1 }, { ship: "edits", refund: "tests" }, "ship"), async (page) => {
        // The app fits a terminal to its window, not to a part cut out of it, so the letters that fit are counted here.
        const { cols, rows } = await gridOf(page, terminalOf("ship"));
        const terminal = await boxOf(page.locator(TERMINAL), "terminal");
        const letters = await boxOf(page.locator(".xterm-screen"), "terminal's screen");
        return { columns: Math.floor((width - 2 * (letters[0] - terminal[0])) / (letters[2] / cols)), lineHeight: letters[3] / rows };
      }));
    }
    return grids.get(width)!;
  };

  /** The newest lines of an agent's program that fill the box; `hasPrompt` keeps the line a person writes in. */
  return async ({ shop, screen }: { shop: ShopMoment; screen: AgentScreen }, [x, y, width, height]: Box, { hasPrompt = false } = {}): Promise<PhoneTerminal> => {
    const { columns, lineHeight } = await gridFor(width);
    const all = agentLines(screen, columns, words);
    const whole = hasPrompt || screen.stage === "asks" ? all : all.slice(0, -PROMPT_LINES - 1);
    const lines = whole.slice(-Math.floor((height - 26) / lineHeight));
    // A picture begins with something the agent does, not with the rest of what it did before.
    while (lines.length > 1 && /^\s*$|^ {2,}⎿/.test(lines[0]!)) lines.shift();
    const begins = lines.findIndex((line) => line.includes("●"));
    if (begins <= MOST_LEFT_OUT) lines.splice(0, Math.max(0, begins));
    return from(openTaskQuietly(shooting, TALL_PLAIN, shop, screen.task, lines), async (page) => {
      const part = await cutLonePart(page, words, TERMINAL, width);
      const screenBox = await part.boxOf(".xterm-screen");
      return {
        piece: pieceOf(part, x, y, { at: [x, y, width, height] }),
        prompt: roundBox([x + AIR, y + screenBox[1] + (lines.length - PROMPT_LINES + 0.6) * lineHeight, width - 2 * AIR, lineHeight * 1.8]),
      };
    });
  };
}
