import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';

import { PATH_ARGUMENT_KEYS, type TalkPermissionRequest } from './permission-request';

export { spelledOut, spelledOutInProse } from '@/shared/lib/agent-chat/spelled-out';

type RequestInput = Pick<TalkPermissionRequest, 'rawInput'>;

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
const BLANK_LINE = /^[\t\v\f\r\p{Zs}]*$/u;
/** Longer than an indented script line needs. */
const LONG_BLANK = /[\t\v\f\r\p{Zs}]{24,}/gu;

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

function argumentShown([name, value]: [string, unknown]): ShownArgument {
  // A line break would let one value pass for another argument's line, so it is written as JSON.
  const plain = typeof value === 'string' && !value.includes('\n');
  return { name: spelledOut(name.replaceAll('\n', String.raw`\n`)), value: shownParts(() => (plain ? value : jsonOf(value))) };
}

/** What a request sends beside its command: any of it can change what runs. */
export function otherArgumentsOf({ rawInput }: RequestInput): readonly ShownArgument[] {
  return Object.entries(rawInput).flatMap(([name, value]) => {
    if (name === 'command') return [];
    if (name === 'description' && typeof value === 'string') return [];
    if (name === 'timeout' && typeof value === 'number') return [];
    return [argumentShown([name, value])];
  });
}

/** What the card says of a request in other words: its path, and the change of an edit it draws. */
function isDrawnElsewhere(name: string, value: unknown, { rawInput, filePath }: UndrawnInput, isEditDrawn: boolean): boolean {
  const path = PATH_ARGUMENT_KEYS.find((key) => typeof rawInput[key] === 'string' && rawInput[key].trim() !== '');
  if (name === path) return filePath !== null && filePath.endsWith((value as string).trim());
  if (!isEditDrawn) return false;
  if (name === 'replace_all') return typeof value === 'boolean';
  if (name === 'edits' || name === 'changes') return typeof value === 'object';
  return typeof value === 'string' && ['content', 'old_string', 'new_string'].includes(name);
}

type UndrawnInput = Pick<TalkPermissionRequest, 'rawInput' | 'filePath'>;

/** What a request without a command sends and its card does not say in other words. */
export function undrawnArgumentsOf(request: UndrawnInput, isEditDrawn: boolean): readonly ShownArgument[] {
  return Object.entries(request.rawInput)
    .filter(([name, value]) => value !== undefined && !isDrawnElsewhere(name, value, request, isEditDrawn))
    .map(argumentShown);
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
