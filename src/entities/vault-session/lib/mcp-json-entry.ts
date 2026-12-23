import { CodedFailure } from '@/shared/lib/failures/failure-code';

const SERVERS_KEY = 'mcpServers';
const ATLAS_KEY = 'ontology-atlas';

interface Member {
  key: string;
  /** From the key's opening quote to the end of its value. */
  start: number;
  valueStart: number;
  end: number;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Why Atlas takes nothing out of the file: also the code of the sentence that says it. */
export type McpEntryBlock = 'mcp-entry-twice' | 'mcp-file-linked';

/** What the folder's `.mcp.json` says of this folder. */
export interface McpJsonReading {
  /** Nothing stands in it, so Connect loses nobody's setting by writing it. */
  empty: boolean;
  /** A readable config that names other servers or settings, and not this folder. */
  lacksEntry: boolean;
  entry: McpEntryOnDisk | null;
}

export interface McpEntryOnDisk {
  /** The entry as `shownEntryOf` draws it: no value of `env` leaves the reader. */
  shown: string;
  /** The file holds nothing else, so taking the entry out takes the file away. */
  alone: boolean;
  blocked: McpEntryBlock | null;
}

const NOTHING: McpJsonReading = { empty: false, lacksEntry: false, entry: null };
const HIDDEN = '\u2026';
const BYTE_ORDER_MARK = '\uFEFF';

/** The text without a byte order mark, which `JSON.parse` refuses and the agents' readers skip. */
const jsonTextOf = (raw: string): string => (raw.startsWith(BYTE_ORDER_MARK) ? raw.slice(1) : raw);

/** Reads the file once for every fact the page shows of it. O(length). */
export function readMcpJson(raw: string | null): McpJsonReading {
  if (raw === null) return NOTHING;
  const text = jsonTextOf(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return NOTHING;
  }
  if (!isObject(parsed)) return NOTHING;
  const servers = parsed[SERVERS_KEY];
  if (servers !== undefined && !isObject(servers)) return NOTHING;
  if (servers && Object.hasOwn(servers, ATLAS_KEY)) {
    const { file, entries } = namesIn(text);
    const twice = file.filter(isServers).length > 1 || entries.filter(isAtlas).length > 1;
    return {
      ...NOTHING,
      entry: { shown: shownEntryOf(servers[ATLAS_KEY]), alone: file.length === 1 && entries.length === 1, blocked: twice ? 'mcp-entry-twice' : null },
    };
  }
  const empty = Object.keys(servers ?? {}).length === 0 && Object.keys(parsed).every((key) => key === SERVERS_KEY);
  return { ...NOTHING, empty, lacksEntry: !empty };
}

/**
 * An entry as a person reads it: the command, its arguments and each other setting by name. Of `env`
 * and of any setting Atlas does not write only the names stand, since a value there can be a secret.
 */
export function shownEntryOf(entry: unknown): string {
  return `"${ATLAS_KEY}": ${JSON.stringify(isObject(entry) ? maskedEntry(entry) : HIDDEN, null, 2)}`;
}

function maskedEntry({ command, args, env, ...others }: Record<string, unknown>): Record<string, unknown> {
  const plain = (value: unknown) => (typeof value === 'number' || typeof value === 'boolean' ? value : HIDDEN);
  const names = (values: Record<string, unknown>) => Object.fromEntries(Object.keys(values).map((name) => [name, HIDDEN]));
  return {
    command,
    args,
    ...(env === undefined ? {} : { env: isObject(env) ? names(env) : HIDDEN }),
    ...Object.fromEntries(Object.entries(others).map(([name, value]) => [name, plain(value)])),
  };
}

/**
 * The text of a `.mcp.json` without the entry Atlas wrote and every other byte as it was, or `null`
 * when the file held nothing else, so nobody is left an empty config. A file that does not name the
 * entry exactly once is refused. O(length).
 */
export function withoutAtlasEntry(raw: string): string | null {
  const text = jsonTextOf(raw);
  // Proves the text is JSON, so the scan below meets only well-formed members.
  JSON.parse(text);
  const { file, entries } = namesIn(text);
  if (file.filter(isServers).length > 1 || entries.filter(isAtlas).length > 1) throw new CodedFailure('mcp-entry-twice', '.mcp.json');
  const at = entries.findIndex(isAtlas);
  if (at === -1) throw new CodedFailure('mcp-entry-changed', '.mcp.json');
  const mark = raw.slice(0, raw.length - text.length);
  if (entries.length === 1) {
    if (file.length === 1) return null;
    const servers = file.find(isServers)!;
    return mark + text.slice(0, servers.valueStart + 1) + text.slice(servers.end - 1);
  }
  // With the comma that joined it: the one after, or for the last entry the one before.
  return mark + (at < entries.length - 1
    ? text.slice(0, entries[at].start) + text.slice(entries[at + 1].start)
    : text.slice(0, entries[at - 1].end) + text.slice(entries[at].end));
}

const isServers = ({ key }: Member) => key === SERVERS_KEY;
const isAtlas = ({ key }: Member) => key === ATLAS_KEY;

/** The file's own members, and those of every `mcpServers` in it, as text places. */
function namesIn(text: string): { file: Member[]; entries: Member[] } {
  const file = membersOf(text, skipSpace(text, 0));
  return { file, entries: file.filter(isServers).flatMap(({ valueStart }) => membersOf(text, valueStart)) };
}

/** The members of the object that opens at `open`; none when no object does. */
function membersOf(raw: string, open: number): Member[] {
  if (raw[open] !== '{') return [];
  const members: Member[] = [];
  let at = skipSpace(raw, open + 1);
  while (raw[at] !== '}') {
    const start = at;
    const keyEnd = endOfString(raw, at);
    const valueStart = skipSpace(raw, skipSpace(raw, keyEnd) + 1);
    const end = endOfValue(raw, valueStart);
    members.push({ key: JSON.parse(raw.slice(start, keyEnd)) as string, start, valueStart, end });
    at = skipSpace(raw, end);
    if (raw[at] === ',') at = skipSpace(raw, at + 1);
  }
  return members;
}

function skipSpace(raw: string, from: number): number {
  let at = from;
  while (at < raw.length && ' \t\n\r'.includes(raw[at])) at += 1;
  return at;
}

function endOfString(raw: string, from: number): number {
  let at = from + 1;
  while (raw[at] !== '"') at += raw[at] === '\\' ? 2 : 1;
  return at + 1;
}

function endOfValue(raw: string, from: number): number {
  if (raw[from] === '"') return endOfString(raw, from);
  let depth = 0;
  let at = from;
  while (at < raw.length) {
    const char = raw[at];
    if (char === '"') {
      at = endOfString(raw, at);
      continue;
    }
    if (char === '{' || char === '[') depth += 1;
    else if (depth === 0 && ',}] \t\n\r'.includes(char)) return at;
    else if (char === '}' || char === ']') {
      depth -= 1;
      if (depth === 0) return at + 1;
    }
    at += 1;
  }
  return at;
}
