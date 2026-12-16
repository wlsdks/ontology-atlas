// Lightweight parser for a `---\n...\n---\n` block, with no gray-matter dependency: scalars, inline
// lists and objects, block lists and objects. Same rules as `./frontmatter-codec.mjs`, the reader the
// plain `node` scripts use, but typed.

import { createUniqueSlugger, headingAnchorSlug } from './heading-anchor';

export interface ParsedFrontmatter {
  frontmatter: Record<string, unknown>;
  body: string;
  diagnostics?: FrontmatterDiagnostic[];
}

interface FrontmatterDiagnostic {
  code: "malformed-frontmatter-line" | "malformed-quoted-scalar";
  line: number;
  message: string;
}

type ParsedScalar = string | number | boolean;

const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Graph edge keys, same set as `GRAPH_ARRAY_KEYS` in `src-tauri/crates/vault-document/src/schema.rs`: a scalar here parses but silently draws no
// edge.
const GRAPH_ARRAY_KEYS = new Set([
  'domains',
  'capabilities',
  'elements',
  'dependencies',
  'depends_on',
  'relates',
  'contains',
  'describes',
  'broader',
]);

function pushGraphArrayDiagnostic(
  diagnostics: FrontmatterDiagnostic[],
  key: string,
  line: number,
  value: unknown,
): void {
  if (!GRAPH_ARRAY_KEYS.has(key) || Array.isArray(value)) return;
  diagnostics.push({
    code: 'malformed-frontmatter-line',
    line,
    message: `Frontmatter line ${line} graph relation \`${key}:\` must be an array.`,
  });
}

function assignParsedKey(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
  diagnostics: FrontmatterDiagnostic[],
  line: number,
): boolean {
  if (UNSAFE_OBJECT_KEYS.has(key)) {
    diagnostics.push({
      code: 'malformed-frontmatter-line',
      line,
      message: `Frontmatter line ${line} uses unsafe object key \`${key}\`.`,
    });
    return false;
  }
  target[key] = value;
  return true;
}

export function readFrontmatterEntry(input: string): { key: string; value: string } | null {
  const text = input.trim();
  let key: string;
  let end: number;
  if (text.startsWith('"') || text.startsWith("'")) {
    const match = text.startsWith('"')
      ? /^"((?:[^"\\]|\\["\\nt])*)"\s*:/.exec(text)
      : /^'((?:[^']|'')*)'\s*:/.exec(text);
    if (!match) return null;
    key = text[0] === "'" ? match[1].replace(/''/g, "'") : decodeDoubleQuoted(match[1]);
    end = match[0].length;
  } else {
    const colon = text.indexOf(':');
    if (colon < 0 || text.startsWith('#')) return null;
    key = text.slice(0, colon).trim();
    end = colon + 1;
  }
  return key ? { key, value: text.slice(end).trim() } : null;
}

function readMappingMember(input: string, diagnostics: FrontmatterDiagnostic[], line: number): { key: string; value: string } | null {
  const entry = readFrontmatterEntry(input);
  if (!entry && input.trim() && !input.trim().startsWith('#')) {
    diagnostics.push({
      code: 'malformed-frontmatter-line', line,
      message: `Frontmatter line ${line} must use key: value syntax.`,
    });
  }
  return entry;
}

function decodeDoubleQuoted(value: string): string {
  return value.replace(/\\(["\\nt])/g, (_, escaped: string) =>
    escaped === 'n' ? '\n' : escaped === 't' ? '\t' : escaped);
}

/** How many whitespace characters `text` starts with. */
function indentationOf(text: string): number {
  return text.length - text.replace(/^\s+/, '').length;
}

/** Whether a line counts for the frontmatter's shape: it is neither blank nor a comment. */
function isStructural(text: string): boolean {
  const trimmed = text.trim();
  return trimmed !== '' && !trimmed.startsWith('#');
}

/**
 * The frontmatter's margin, found one line at a time, the rule of `margin.rs` in the vault-document
 * crate: a line starts a top-level entry when no structural line above it is indented less. Each
 * call takes the next line and returns it without its indentation when it starts one, else null.
 */
export function frontmatterMargin(): (line: string) => string | null {
  let least: number | null = null;
  return (line) => {
    if (!isStructural(line)) return null;
    const depth = indentationOf(line);
    if (least !== null && depth > least) return null;
    least = depth;
    return line.replace(/^\s+/, '');
  };
}

/**
 * Where the frontmatter sits in a text whose BOM and CRLF are gone: `start` is its first line, `end`
 * the line break before its closing fence, `bodyStart` the first character after that fence.
 */
export interface FrontmatterFences {
  start: number;
  end: number;
  bodyStart: number;
}

/** A fence line at the sticky index: `---`, then spaces or tabs, then a line break or a final `\r`. */
const FENCE_LINE = /---[ \t]*(?:\n|\r?$)/y;

/** The index after the fence line starting at `at`, or -1. */
function fenceLineEnd(raw: string, at: number): number {
  FENCE_LINE.lastIndex = at;
  return FENCE_LINE.test(raw) ? FENCE_LINE.lastIndex : -1;
}

/**
 * The fences of `raw` (BOM and CRLF already gone) by the rule of `document.rs` in the
 * vault-document crate: the first line and the next line that hold `---` and nothing but spaces or
 * tabs, a `\r` at the end of the file read as a line ending. `null` when no such pair opens the text.
 * One pass over the text, no copy of it.
 */
export function frontmatterFences(raw: string): FrontmatterFences | null {
  const start = fenceLineEnd(raw, 0);
  if (start === -1) return null;
  for (let newline = raw.indexOf('\n---', start - 1); newline !== -1; newline = raw.indexOf('\n---', newline + 1)) {
    const bodyStart = fenceLineEnd(raw, newline + 1);
    if (bodyStart !== -1) return { start, end: newline, bodyStart };
  }
  return null;
}

/** The lines between the fences, numbered as in the file, without the blank lines at the end. */
function frontmatterBlockLines(raw: string, fences: FrontmatterFences): string[] {
  const lines = raw.slice(fences.start, fences.end).split('\n');
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  return lines;
}

/**
 * The index of the first line from `start` that a line indented `indent` deep does not own: the next
 * structural line indented no deeper, except, with `itemsAtIndent`, a list item at `indent`.
 */
function blockEnd(lines: string[], start: number, indent: number, itemsAtIndent: boolean): number {
  for (let j = start; j < lines.length; j += 1) {
    if (!isStructural(lines[j])) continue;
    const depth = indentationOf(lines[j]);
    if (depth < indent || (depth === indent && !(itemsAtIndent && /^\s*-\s/.test(lines[j])))) return j;
  }
  return lines.length;
}

/**
 * The index after the last line in `start..end` that goes with a key indented `indent` deep: a
 * structural line, or a comment indented past the key; `start` when there is none.
 */
function ownedEnd(lines: string[], start: number, end: number, indent: number): number {
  for (let j = end - 1; j >= start; j -= 1) {
    if (isStructural(lines[j]) || (lines[j].trim() !== '' && indentationOf(lines[j]) > indent)) return j + 1;
  }
  return start;
}

function pushLineWithoutEntry(diagnostics: FrontmatterDiagnostic[], line: string, number: number): void {
  if (/^\s+-\s+/.test(line)) {
    diagnostics.push({
      code: 'malformed-frontmatter-line',
      line: number,
      message: `Frontmatter list item on line ${number} has no parent key.`,
    });
  } else if (isStructural(line)) {
    diagnostics.push({
      code: 'malformed-frontmatter-line',
      line: number,
      message: `Frontmatter line ${number} must use key: value syntax.`,
    });
  }
}

/** A line under a top-level line that is not part of its value, reported as `block.rs` reports it. */
function pushUnread(diagnostics: FrontmatterDiagnostic[], line: string, number: number, key: string | null): void {
  if (!isStructural(line) || line.trim().startsWith(':')) return;
  if (/^\s+-\s+/.test(line) || !readFrontmatterEntry(line)) {
    pushLineWithoutEntry(diagnostics, line, number);
  } else if (key !== null) {
    diagnostics.push({
      code: 'malformed-frontmatter-line',
      line: number,
      message: `Frontmatter line ${number} is indented under \`${key}:\` but is not part of its value, so it is not read. To make it a key, start it where \`${key}:\` starts.`,
    });
  }
}

/**
 * The items of a block list in `lines[start..end]`, and the lines it does not read. A line indented past
 * the first item continues the item above it, and so does a deeper `- ` line once one has.
 */
function readBlockList(lines: string[], start: number, end: number): { items: string[]; unread: number[] } {
  const items: string[] = [];
  const unread: number[] = [];
  let firstIndent: number | null = null;
  let continuing = false;
  for (let j = start; j < end; j += 1) {
    if (!isStructural(lines[j])) continue;
    const nested = firstIndent !== null && indentationOf(lines[j]) > firstIndent;
    const item = continuing && nested ? null : lines[j].match(/^\s*-\s+(.+)$/);
    if (item) {
      firstIndent ??= indentationOf(lines[j]);
      items.push(unquote(item[1].trim()));
      continuing = false;
    } else {
      if (!nested) unread.push(j);
      continuing = true;
    }
  }
  return { items, unread };
}

/** The first structural line under a key indented `indent` deep, when it says a block follows. */
function peekIndentedKind(lines: string[], start: number, indent: number): 'list' | 'object' | null {
  for (let j = start; j < lines.length; j += 1) {
    if (!isStructural(lines[j])) continue;
    const depth = indentationOf(lines[j]);
    if (/^\s*-\s+/.test(lines[j]) && depth >= indent) return 'list';
    return depth > indent ? 'object' : null;
  }
  return null;
}

export function parseFrontmatter(input: string): ParsedFrontmatter {
  // Normalise BOM and CRLF on the read path only. CRLF leaves `\r` that breaks the block-list match
  // and empties lists; a BOM hides the opening fence so `kind:` vanishes.
  const raw = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const fences = frontmatterFences(raw);
  if (!fences) return { frontmatter: {}, body: raw };
  const body = raw.slice(fences.bodyStart);
  const frontmatter: Record<string, unknown> = {};
  const diagnostics: FrontmatterDiagnostic[] = [];
  const lines = frontmatterBlockLines(raw, fences);
  // A top-level line owns every line indented under it (`frontmatterMargin`); the loop visits the next.
  let i = 0;
  while (i < lines.length) {
    i = readEntryAt(lines, i, frontmatter, diagnostics);
  }
  const result: ParsedFrontmatter = { frontmatter, body };
  if (diagnostics.length > 0) result.diagnostics = diagnostics;
  return result;
}

/** Reads the top-level line `lines[i]` and the lines under it; returns the index after them. */
function readEntryAt(
  lines: string[],
  i: number,
  frontmatter: Record<string, unknown>,
  diagnostics: FrontmatterDiagnostic[],
): number {
  const line = lines[i];
  if (!isStructural(line)) return i + 1;
  const indent = indentationOf(line);
  const stray = line.trim().startsWith(':');
  const entry = stray ? null : readFrontmatterEntry(line);
  if (!entry) {
    if (!stray) pushLineWithoutEntry(diagnostics, line, i + 2);
    const end = blockEnd(lines, i + 1, indent, false);
    for (let j = i + 1; j < end; j += 1) pushUnread(diagnostics, lines[j], j + 2, null);
    return ownedEnd(lines, i + 1, end, indent);
  }
  const { key, value } = entry;

  // **Check for a block scalar before classifying the value.** The value of
  // `definition: |` is `"|"`, not an empty string, so putting this inside the
  // empty-value branch would make it unreachable.
  const scalarIndicator = /^[|>](?:[1-9][-+]?|[-+][1-9]?)?$/.exec(value);
  if (scalarIndicator) {
    const end = blockEnd(lines, i + 1, indent, false);
    const read = readBlockScalar(lines, i + 1, end, indent, scalarIndicator[0]);
    assignParsedKey(frontmatter, key, read.value, diagnostics, i + 2);
    pushGraphArrayDiagnostic(diagnostics, key, i + 2, read.value);
    for (let j = read.next; j < end; j += 1) pushUnread(diagnostics, lines[j], j + 2, key);
    return ownedEnd(lines, read.next, end, indent);
  }
  if (value === '') {
    // Block mode — a following `  -` means a list, `  childKey:` an object.
    const lookahead = peekIndentedKind(lines, i + 1, indent);
    if (lookahead === 'list') {
      const end = blockEnd(lines, i + 1, indent, true);
      const { items, unread } = readBlockList(lines, i + 1, end);
      assignParsedKey(frontmatter, key, items, diagnostics, i + 2);
      for (const j of unread) pushUnread(diagnostics, lines[j], j + 2, key);
      return ownedEnd(lines, i + 1, end, indent);
    }
    if (lookahead === 'object') {
      const end = blockEnd(lines, i + 1, indent, false);
      const mapping: Record<string, ParsedScalar> = {};
      for (let j = i + 1; j < end; j += 1) {
        if (!isStructural(lines[j])) continue;
        const child = readMappingMember(lines[j], diagnostics, j + 2);
        if (child) {
          pushQuotedScalarDiagnostic(diagnostics, child.key, j + 2, child.value);
          assignParsedKey(mapping, child.key, parseScalar(child.value), diagnostics, j + 2);
        }
      }
      assignParsedKey(frontmatter, key, mapping, diagnostics, i + 2);
      pushGraphArrayDiagnostic(diagnostics, key, i + 2, mapping);
      return ownedEnd(lines, i + 1, end, indent);
    }
    assignParsedKey(frontmatter, key, '', diagnostics, i + 2);
    pushGraphArrayDiagnostic(diagnostics, key, i + 2, '');
    return ownedEnd(lines, i + 1, blockEnd(lines, i + 1, indent, false), indent);
  }

  if (value.startsWith('[') && value.endsWith(']')) {
    assignParsedKey(frontmatter, key, parseInlineList(value), diagnostics, i + 2);
  } else if (value.startsWith('{') && value.endsWith('}')) {
    const inlineObject = parseInlineObject(value, diagnostics, i + 2);
    assignParsedKey(frontmatter, key, inlineObject, diagnostics, i + 2);
    pushGraphArrayDiagnostic(diagnostics, key, i + 2, inlineObject);
  } else {
    pushQuotedScalarDiagnostic(diagnostics, key, i + 2, value);
    const topLevelScalar = parseScalar(value);
    assignParsedKey(frontmatter, key, topLevelScalar, diagnostics, i + 2);
    pushGraphArrayDiagnostic(diagnostics, key, i + 2, topLevelScalar);
  }
  const end = blockEnd(lines, i + 1, indent, false);
  for (let j = i + 1; j < end; j += 1) pushUnread(diagnostics, lines[j], j + 2, key);
  return ownedEnd(lines, i + 1, end, indent);
}

/**
 * Reports a scalar that opens a quote it never closes: `unquote` then strips only the opening
 * quote and every reader renders the stray quote. Top-level scalars only.
 */
function quotedScalarFault(value: string): 'trailing' | 'unterminated' | null {
  const trimmed = value.trim();
  const quote = trimmed[0];
  if (quote !== '"' && quote !== "'") return null;
  // Match the renderer, not YAML: `unquote` strips a wrapping pair, so only a value that never
  // closes is a fault.
  if (closesWithQuote(trimmed, quote)) return null;
  for (let i = 1; i < trimmed.length; i += 1) {
    // The same escape rule `unquote` reverses, so a `\\"` is not a closer.
    if (trimmed[i] === '\\' && i + 1 < trimmed.length) {
      i += 1;
      continue;
    }
    // `''` is one quote inside single quotes, not a closer.
    if (quote === "'" && trimmed[i] === quote && trimmed[i + 1] === quote) {
      i += 1;
      continue;
    }
    if (trimmed[i] === quote) return 'trailing';
  }
  return 'unterminated';
}

function closesWithQuote(trimmed: string, quote: string): boolean {
  if (trimmed.length < 2 || trimmed[trimmed.length - 1] !== quote) return false;
  let backslashes = 0;
  for (let i = trimmed.length - 2; i >= 0 && trimmed[i] === '\\'; i -= 1) backslashes += 1;
  return backslashes % 2 === 0;
}

/** The value without its quote marks; `''` inside single quotes was a letter of the text and stays one. */
function withoutQuotes(trimmed: string): string {
  const quote = trimmed[0];
  if (quote !== "'") return trimmed.split(quote).join('');
  return trimmed.slice(1).split("''").map((part) => part.split(quote).join('')).join(quote);
}

function pushQuotedScalarDiagnostic(
  diagnostics: FrontmatterDiagnostic[],
  key: string,
  line: number,
  value: string,
): void {
  const fault = quotedScalarFault(value);
  if (!fault) return;
  const trimmed = value.trim();
  const suggestion = withoutQuotes(trimmed).replace(/\s+/g, ' ').trim();
  const fix = suggestion ? `: \`${key}: ${suggestion}\`` : '';
  diagnostics.push({
    code: 'malformed-quoted-scalar',
    line,
    message:
      `Frontmatter line ${line} \`${key}:\` ` +
      (fault === 'trailing'
        ? 'closes its quote before the end of the value, so the rest is read as literal text'
        : 'opens a quote the value never closes, so the quote is read as literal text') +
      `. Close the quote or remove it${fix}`,
  });
}

function parseInlineList(raw: string): string[] {
  return splitTopLevel(raw.slice(1, -1), ',')
    .map((s) => unquote(s.trim()))
    .filter(Boolean);
}

function parseInlineObject(
  raw: string,
  diagnostics: FrontmatterDiagnostic[],
  line: number,
): Record<string, ParsedScalar> {
  const inner = raw.slice(1, -1).trim();
  if (!inner) return {};
  const out: Record<string, ParsedScalar> = {};
  for (const part of splitTopLevel(inner, ',', true)) {
    const member = readMappingMember(part, diagnostics, line);
    if (!member) continue;
    pushQuotedScalarDiagnostic(diagnostics, member.key, line, member.value);
    assignParsedKey(out, member.key, parseScalar(member.value), diagnostics, line);
  }
  return out;
}

function parseScalar(value: string): ParsedScalar {
  const trimmed = value.trim();
  if ((trimmed[0] === '"' || trimmed[0] === "'") && trimmed.length >= 2 && trimmed[trimmed.length - 1] === trimmed[0]) return unquote(value);
  const v = unquote(value);
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v !== '' && !Number.isNaN(Number(v))) return Number(v);
  return v;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  // Unescape only when stripping surrounding quotes: the serializer escapes `"`, so skipping this
  // adds a backslash layer per save. An unquoted value is literal text.
  const quote = trimmed.length >= 2 ? trimmed[0] : '';
  if ((quote === '"' || quote === "'") && trimmed[trimmed.length - 1] === quote) {
    const inner = trimmed.slice(1, -1);
    return quote === '"' ? decodeDoubleQuoted(inner) : inner.replace(/''|\\(['\\])/g, (_, escaped?: string) => escaped ?? "'");
  }
  return value.replace(/^["']|["']$/g, '');
}

/** Quote-aware splitting: a separator inside quotes is data, not a separator. */
function splitTopLevel(input: string, separator: string, mapping = false): string[] {
  const parts: string[] = [];
  let start = 0;
  let quote: string | null = null;
  let key = mapping;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      if (ch === '\\' && !(key && quote === "'") && i + 1 < input.length) {
        i += 1;
        continue;
      }
      if (ch === quote) {
        if (key && quote === "'" && input[i + 1] === "'") i += 1;
        else quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ':' && mapping) key = false;
    else if (ch === separator) {
      parts.push(input.slice(start, i));
      start = i + 1;
      key = mapping;
    }
  }
  parts.push(input.slice(start));
  return parts;
}

function* bodyLines(body: string, stripCr = false): Generator<string> {
  let start = 0;
  while (start <= body.length) {
    const newline = body.indexOf('\n', start);
    if (newline < 0) {
      yield body.slice(start);
      return;
    }
    const end = stripCr && newline > start && body.charCodeAt(newline - 1) === 13 ? newline - 1 : newline;
    yield body.slice(start, end);
    start = newline + 1;
  }
}

export function firstHeading(body: string): string | null {
  // Fence-aware like `extractHeadings`: a `# comment` inside a fenced block is not a title.
  let inCode = false;
  for (const line of body.split('\n')) {
    if (line.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const m = line.match(/^#\s+(.+)$/);
    if (m) return m[1].trim();
  }
  return null;
}

export interface HeadingInfo {
  depth: number;
  text: string;
  slug: string;
}

export function extractHeadings(body: string): HeadingInfo[] {
  const lines = body.split('\n');
  const out: HeadingInfo[] = [];
  const anchorOf = createUniqueSlugger(headingAnchorSlug);
  let inCode = false;
  for (const line of lines) {
    if (line.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const m = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (!m) continue;
    const depth = m[1].length;
    const text = m[2].trim();
    out.push({ depth, text, slug: anchorOf(text) });
  }
  return out;
}

/** Every recorded name of a document: a first heading that spells one is its title, not content. */
export function recordedTitles(frontmatter: Record<string, unknown>): string[] {
  return Object.entries(frontmatter).flatMap(([key, value]) =>
    (key === 'title' || key.startsWith('display_')) && typeof value === 'string' ? [value.trim()] : [],
  );
}

export interface LeadParagraph {
  /** The paragraph as one line, whole; `''` when there is none or it cannot be read safely. */
  text: string;
  /** A block this reader cannot join into a sentence sits where the paragraph would be. */
  unsafe: boolean;
  /** Its lines in the body, `end` exclusive; equal when a new paragraph would go in at `start`. */
  start: number;
  end: number;
}

/**
 * The body's first paragraph after the title heading and an optional `## Definition`. The panel
 * shows this text and its editor replaces these lines, so an edit never touches words it did not show.
 */
export function readLeadParagraph(body: string, titles: readonly string[]): LeadParagraph {
  const lines = bodyLines(body, true);
  let at = 0;
  let current = lines.next();
  const step = () => {
    current = lines.next();
    at += 1;
  };
  const skipBlank = () => {
    while (!current.done && !current.value.trim()) step();
  };
  skipBlank();
  const heading = current.value?.match(/^ {0,3}#\s+(.+?)(?:\s+#+)?\s*$/);
  if (heading && titles.includes(heading[1].trim())) {
    step();
    skipBlank();
  }
  if (current.value && /^ {0,3}##[ \t]+Definition(?:[ \t]+#+)?[ \t]*$/.test(current.value)) {
    step();
    skipBlank();
  }
  const start = at;
  const unsafe: LeadParagraph = { text: '', unsafe: true, start, end: start };
  const paragraph: string[] = [];
  for (; !current.done; step()) {
    const line = current.value;
    const trimmed = line.trim();
    if (!trimmed) break;
    if (/^(?:=+|-+)\s*$/.test(trimmed) || /^\|?\s*:?-{3,}/.test(trimmed)) return unsafe;
    if (/^(?: {4}|\t)/.test(line)) {
      if (!paragraph.length) return unsafe;
      paragraph.push(trimmed);
      continue;
    }
    if (/^(?:\||<|!\[|\[[^\]]+\]:)/.test(trimmed)) return unsafe;
    if (/^(?:#{1,6}(?:\s|$)|>|`{3,}|~{3,}|[-+*]\s|\d+[.)]\s|(?:\*\s*){3,}$|(?:_\s*){3,}$)/.test(trimmed)) break;
    paragraph.push(trimmed);
  }
  const text = paragraph.join(' ').replace(/\s+/g, ' ').trim();
  return { text, unsafe: false, start, end: start + paragraph.length };
}

/** The whole first paragraph, however long; a surface that needs less shortens it itself. */
export function buildDefinitionPreview(
  body: string,
  frontmatter: Record<string, unknown>,
): string | undefined {
  return readLeadParagraph(body, recordedTitles(frontmatter)).text || undefined;
}

const UNDERSCORE_EMPHASIS = /(?<![\p{L}\p{N}_])(_{1,2})(?=[^\s_])([^_\n]{0,400}[^\s_])\1(?![\p{L}\p{N}_])/gu;

/**
 * Drops `_…_` and `__…__` around words, never an underscore that belongs to a name: `validate_vault`,
 * `_private` and `__init__` (one word between double underscores) stay whole.
 */
export function dropUnderscoreEmphasis(text: string): string {
  return text.replace(UNDERSCORE_EMPHASIS, (whole, mark: string, inner: string) =>
    mark === '__' && !/\s/.test(inner) ? whole : inner,
  );
}

/** A code span keeps its inside as written; outside one, emphasis and quote marks go. */
function dropInlineMarks(text: string): string {
  return text
    .split(/(`[^`\n]*`)/)
    .map((piece, index) =>
      index % 2 === 1 ? piece.slice(1, -1) : dropUnderscoreEmphasis(piece.replace(/[*`>]/g, '')),
    )
    .join('');
}

/** `cut` without the first half of a character, such as an emoji, that the cut went through. */
function wholeCharacters(cut: string): string {
  return cut.replace(/[\uD800-\uDBFF]$/, '');
}

export function buildExcerpt(body: string, max = 320): string {
  // A raw table excerpt renders as a wall of pipes, so separator rows go and cell pipes become middots.
  const stripped = dropInlineMarks(body
    .replace(/```[\s\S]*?```/g, '') // fenced code blocks
    .replace(/^#+\s.*$/gm, '') // headings
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // images
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // links → link text
    .replace(/^[\s|:-]*-{2,}[\s|:-]*$/gm, '')
    .replace(/\s*\|\s*/g, ' · ')
    .replace(/^\s*[-•]\s+/gm, '') // `#` is deliberately not in this class: `path.tsx#Symbol` is content and must keep its separator.
  )
    .replace(/\s+/g, ' ') // collapse whitespace
    .replace(/(?:·\s*){2,}/g, '· ')
    .replace(/^[\s·]+|[\s·]+$/g, '')
    .trim();
  if (stripped.length <= max) return stripped;
  // Cut at the last space within max so the text never breaks mid-word.
  const cut = wholeCharacters(stripped.slice(0, max));
  const lastSpace = cut.lastIndexOf(' ');
  const safe = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${safe.replace(/[\s·,.:;]+$/g, '')}…`;
}

/** Here, not in `wiki-page-schema.ts`, which imports this module: the dependency runs one way. */
export const WIKI_DIR = 'wiki';

/** Where an organization folder keeps its documents; they never carry `kind:` and no code reader reads them. */
export const ORGANIZATION_DIR = 'organization';

/**
 * Normalises a wikilink target. Slugs inside the nested `docs/ontology/` vault get an `ontology/`
 * prefix to match the merged tree; a bare slug inside `wiki/` names a page in `wiki/`. Keep in
 * step with `normalizeWikiLinkTarget` in `wiki-page-schema.ts`.
 */
export function resolveWikilinkTargetSlug(targetSlug: string, fromSlug: string): string {
  if (fromSlug.startsWith('ontology/') && !targetSlug.startsWith('ontology/')) {
    return `ontology/${targetSlug}`;
  }
  if (fromSlug.startsWith(`${WIKI_DIR}/`) && !targetSlug.includes('/')) {
    return `${WIKI_DIR}/${targetSlug}`;
  }
  return targetSlug;
}

/** A relative `.md` link target as a slug from `fromDir`, or null for a web, anchor or non-Markdown target. */
function markdownLinkSlug(target: string, fromDir: string): string | null {
  if (!target || target.startsWith('#') || /^https?:\/\//i.test(target)) return null;
  if (!target.endsWith('.md') && !target.includes('.md#')) return null;
  const rel = target.split('#')[0].replace(/^\.\//, '');
  const stack: string[] = [];
  for (const part of (fromDir ? `${fromDir}/${rel}` : rel).split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/').replace(/\.md$/, '') || null;
}

/**
 * The slugs a body links to, by relative `.md` link and by wikilink, each once in first-link
 * order, never `fromSlug` itself. O(body): one scan per link syntax.
 */
export function extractOutLinkTargets(body: string, fromSlug: string): string[] {
  const targets = new Set<string>();
  const fromDir = fromSlug.includes('/') ? fromSlug.slice(0, fromSlug.lastIndexOf('/')) : '';
  for (const match of body.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) {
    const target = markdownLinkSlug(match[2], fromDir);
    if (target && target !== fromSlug) targets.add(target);
  }
  for (const match of body.matchAll(/\[\[([^\]|]+?)(?:\|([^\]]+?))?\]\]/g)) {
    const spec = match[1].trim();
    // `[[src:sources/<path>#<anchor>]]` cites a source (`docs/ONTOLOGY-ATLAS-SPEC.md` §11.3).
    if (spec.startsWith('src:')) continue;
    const [bare] = spec.split('#');
    const target = bare ? resolveWikilinkTargetSlug(bare, fromSlug) : '';
    if (target && target !== fromSlug) targets.add(target);
  }
  return [...targets];
}

/** Restored on write: saving the normalised form would rewrite the line endings of the whole file. */
export interface VaultSourceShape {
  bom: string;
  eol: "\n" | "\r\n";
}

export function readVaultSourceShape(raw: string): VaultSourceShape {
  return {
    bom: raw.startsWith("\uFEFF") ? "\uFEFF" : "",
    // One CRLF makes it a CRLF file — for mixed endings the test is presence,
    // not majority, because a Windows editor appends CRLF from there on.
    eol: raw.includes("\r\n") ? "\r\n" : "\n",
  };
}

/** Read-side normalisation — drop the BOM, unify on LF. Same as the parser's entry. */
export function normalizeVaultSource(raw: string): string {
  return raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
}

export function restoreVaultSourceShape(text: string, shape: VaultSourceShape): string {
  const withEol = shape.eol === "\r\n" ? text.replace(/\n/g, "\r\n") : text;
  return `${shape.bom}${withEol}`;
}

/**
 * Consumes a block scalar (`|`, `>` and chomping variants); otherwise indented lines such as
 * `kind: element` fall through to the top-level loop and overwrite the node's kind.
 */
function readBlockScalar(
  lines: string[],
  start: number,
  end: number,
  keyIndent: number,
  indicator: string,
): { value: string; next: number } {
  const fold = indicator.startsWith('>');
  const chomp = indicator.includes('-') ? 'strip' : indicator.includes('+') ? 'keep' : 'clip';
  const collected: string[] = [];
  let j = start;
  // An explicit indicator (`|2-`) fixes the base indent, counted from the key's column; otherwise
  // the first non-blank line decides. The writer emits the digit when that line starts with whitespace.
  const explicitIndent = /[1-9]/.exec(indicator);
  let baseIndent: number | null = explicitIndent ? keyIndent + Number(explicitIndent[0]) : null;
  while (j < end) {
    const line = lines[j];
    if (line.trim() === '') {
      collected.push('');
      j += 1;
      continue;
    }
    const indent = indentationOf(line);
    if (indent <= keyIndent) break;
    if (baseIndent === null) baseIndent = indent;
    if (indent < baseIndent) break;
    collected.push(line.slice(baseIndent));
    j += 1;
  }
  while (collected.length > 0 && collected[collected.length - 1] === '') collected.pop();
  let text: string;
  if (fold) {
    // Folded scalar: a blank line is a newline, consecutive lines join with one space.
    text = collected
      .reduce<string[]>((acc, current) => {
        if (current === '') return acc.concat('');
        const last = acc[acc.length - 1];
        if (acc.length === 0 || last === '') return acc.concat(current);
        acc[acc.length - 1] = `${last} ${current}`;
        return acc;
      }, [])
      .join('\n');
  } else {
    text = collected.join('\n');
  }
  if (chomp === 'keep') text += '\n';
  return { value: text, next: j };
}
