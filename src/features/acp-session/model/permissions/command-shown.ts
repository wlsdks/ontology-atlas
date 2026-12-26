import type { AcpPermissionRequest } from './permission-request';

type RequestInput = Pick<AcpPermissionRequest, 'rawInput'>;

/** A piece of what the card prints; blank stretches are counted, so padding cannot push the rest out of sight. */
export type ShownPart =
  | { kind: 'text'; text: string }
  | { kind: 'blankLines' | 'blanks'; count: number }
  | { kind: 'unreadable' };

export interface ShownArgument {
  name: string;
  value: readonly ShownPart[];
}

const PLAIN_ARGUMENT = /^[\w@%+=:,./-]+$/;
/** Line breaks and tabs stay: they are part of how a script reads. The listed letters draw as nothing. */
const HIDDEN_CHARACTER = /(?![\n\t])[\p{Cc}\p{Cf}\u2028\u2029\u034F\u115F\u1160\u2800\u3164\uFFA0]/gu;
const BLANK_LINE = /^[\t\v\f\r\p{Zs}]*$/u;
/** Longer than an indented script line needs. */
const LONG_BLANK = /[\t\v\f\r\p{Zs}]{24,}/gu;

/** Spells out a character that would hide or reorder what the person reads. */
export const spelledOut = (text: string): string =>
  text.replace(HIDDEN_CHARACTER, (character) => `\\u{${character.codePointAt(0)!.toString(16)}}`);

/** Joins the parts of one emoji, as of a family, and hides nothing. */
const EMOJI_JOINER = /(?<=\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]?)\u200D(?=\p{Extended_Pictographic})/gu;

/** As {@link spelledOut} for prose, where an emoji of several parts stays one. */
export const spelledOutInProse = (text: string): string => text.split(EMOJI_JOINER).map(spelledOut).join('\u200D');

const jsonOf = (value: unknown): string => JSON.stringify(value) ?? String(value);

function quoted(argument: unknown): string {
  const text = typeof argument === 'string' ? argument : jsonOf(argument);
  return PLAIN_ARGUMENT.test(text) ? text : `'${text.replaceAll("'", String.raw`'\''`)}'`;
}

function partsOf(text: string): ShownPart[] {
  const parts: ShownPart[] = [];
  let open = '';
  const count = (kind: 'blankLines' | 'blanks', amount: number) => {
    if (open) parts.push({ kind: 'text', text: spelledOut(open) });
    open = '';
    parts.push({ kind, count: amount });
  };
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    if (index > 0) open += '\n';
    let end = index;
    while (end < lines.length && BLANK_LINE.test(lines[end]!)) end += 1;
    if (end - index >= 2) {
      count('blankLines', end - index);
      index = end - 1;
      continue;
    }
    const line = lines[index]!;
    let from = 0;
    for (const blank of line.matchAll(LONG_BLANK)) {
      open += line.slice(from, blank.index);
      count('blanks', blank[0].length);
      from = blank.index + blank[0].length;
    }
    open += line.slice(from);
  }
  if (open) parts.push({ kind: 'text', text: spelledOut(open) });
  return parts;
}

/** The agent writes these values, so one that cannot be put in words must not take the card down. */
function shownParts(read: () => string): ShownPart[] {
  try {
    return partsOf(read());
  } catch {
    return [{ kind: 'unreadable' }];
  }
}

/**
 * The whole command a request carries, as the person reads it before allowing it; null without one.
 * An argument list is quoted, so where one argument ends stays visible.
 */
export function commandShownOf({ rawInput }: RequestInput): readonly ShownPart[] | null {
  const { command } = rawInput;
  if (command === undefined || command === null) return null;
  if (typeof command === 'string') return command.trim() ? shownParts(() => command) : null;
  if (!Array.isArray(command)) return shownParts(() => jsonOf(command));
  return command.length > 0 ? shownParts(() => command.map(quoted).join(' ')) : null;
}

/** What a request sends beside its command: any of it can change what runs. */
export function otherArgumentsOf({ rawInput }: RequestInput): readonly ShownArgument[] {
  return Object.entries(rawInput).flatMap(([name, value]) => {
    if (name === 'command') return [];
    if (name === 'description' && typeof value === 'string') return [];
    if (name === 'timeout' && typeof value === 'number') return [];
    // A line break would let one value pass for another argument's line, so it is written as JSON.
    const plain = typeof value === 'string' && !value.includes('\n');
    return [{
      name: spelledOut(name.replaceAll('\n', String.raw`\n`)),
      value: shownParts(() => (plain ? value : jsonOf(value))),
    }];
  });
}

/** `text` without the backticks some agents put around a command. */
function withoutBackticks(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === '`') start += 1;
  while (end > start && text[end - 1] === '`') end -= 1;
  return start > 0 && end < text.length ? text.slice(start, end) : text;
}

/** Whether a request's title is the command itself. */
export function titleIsCommand(title: string, { rawInput }: RequestInput): boolean {
  const { command } = rawInput;
  const spoken = withoutBackticks(title.trim()).trim();
  if (typeof command === 'string') return command.trim() === spoken;
  if (!Array.isArray(command) || !command.every((argument) => typeof argument === 'string')) return false;
  return [command.join(' '), command.map(quoted).join(' ')].some((form) => form.trim() === spoken);
}
