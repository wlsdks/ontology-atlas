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

/** Whether the file is an MCP config that names other servers, or none, and not this folder's. */
export function lacksAtlasEntry(raw: string | null): boolean {
  if (raw === null) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed)) return false;
    const servers = parsed[SERVERS_KEY];
    return servers === undefined || (isObject(servers) && !Object.hasOwn(servers, ATLAS_KEY));
  } catch {
    return false;
  }
}

/**
 * The text of a `.mcp.json` without the entry Atlas wrote and every other byte as it was, or `null`
 * when the file held nothing else, so nobody is left an empty config. A file that does not name the
 * entry exactly once is refused. O(length).
 */
export function withoutAtlasEntry(raw: string): string | null {
  // Proves the text is JSON, so the scan below meets only well-formed members.
  JSON.parse(raw);
  const file = membersOf(raw, skipSpace(raw, 0));
  const servers = file.filter(({ key }) => key === SERVERS_KEY);
  const entries = servers.length === 1 ? membersOf(raw, servers[0].valueStart) : [];
  const at = entries.findIndex(({ key }) => key === ATLAS_KEY);
  if (at === -1 || entries.some(({ key }, index) => key === ATLAS_KEY && index !== at)) throw new CodedFailure('target-missing', '.mcp.json');
  if (entries.length === 1) {
    if (file.length === 1) return null;
    const [open, close] = [servers[0].valueStart + 1, servers[0].end - 1];
    return raw.slice(0, open) + raw.slice(close);
  }
  // With the comma that joined it: the one after, or for the last entry the one before.
  return at < entries.length - 1
    ? raw.slice(0, entries[at].start) + raw.slice(entries[at + 1].start)
    : raw.slice(0, entries[at - 1].end) + raw.slice(entries[at].end);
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
