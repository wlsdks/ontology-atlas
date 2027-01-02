const RULE = /^\s*[─━]{10,}\s*$/;
const FIRST_CHOICE = /^\s*[❯›>]?\s*1\.\s/;
const SAID_ROWS = 9;

export interface AskedOnScreen {
  /** The rows above what is asked, the last ones, without the empty ones between. */
  said: string[];
  /** What the agent wants to do, as the program drew it. */
  asked: string[];
}

const isDrawn = (row: string) => row.trim() !== '';

function withoutIndent(rows: readonly string[]): string[] {
  const indent = Math.min(...rows.filter(isDrawn).map((row) => row.search(/\S/)));
  return rows.map((row) => row.slice(indent).trimEnd());
}

/**
 * The question on an agent's screen: it stands under a rule, headed by what it is about, and its choices are
 * numbered. A screen drawn another way is given as it stands. O(rows).
 */
export function askedOnScreen(rows: readonly string[]): AskedOnScreen {
  const choice = rows.findLastIndex((row) => FIRST_CHOICE.test(row));
  const rule = choice < 0 ? -1 : rows.slice(0, choice).findLastIndex((row) => RULE.test(row));
  const lastOf = (said: readonly string[]) => said.filter((row) => isDrawn(row) && !RULE.test(row)).slice(-SAID_ROWS).map((row) => row.trimEnd());
  if (rule < 0) return { said: lastOf(rows), asked: [] };
  const box = rows.slice(rule + 1, choice).filter(isDrawn);
  const [question, about] = [box.at(-1), box.slice(1, -1)];
  return { said: lastOf(rows.slice(0, rule)), asked: withoutIndent(about.length > 0 ? about : question === undefined ? [] : [question]) };
}
