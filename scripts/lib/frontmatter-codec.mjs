// The frontmatter reader and writer of the plain `node` scripts, which run
// before any Rust is built. The product reads with `vault-document`; the fixture
// matrix tests/fixtures/frontmatter-cases.json holds the two to one reading.
// Nothing under src/ imports this file. Pure JS, no imports.
//
// Supported shapes:
//   key: value                          (scalar — string/number/boolean)
//   key: [a, b]                         (inline list)
//   key: { x: 1, y: 2 }                 (inline object)
//   key:\n  - item1\n  - item2          (block list)
//   key:\n  child: 1\n  other: 2        (block object)

// Graph-edge keys: a scalar or object here would vanish from the compiler,
// since collectNeighborRefs consumes arrays only.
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
const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function assignParsedKey(target, key, value, diagnostics, line) {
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

function readFrontmatterEntry(input) {
  const text = input.trim();
  let key;
  let end;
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

function readMappingMember(input, diagnostics, line) {
  const entry = readFrontmatterEntry(input);
  if (!entry && input.trim() && !input.trim().startsWith('#')) {
    diagnostics.push({
      code: 'malformed-frontmatter-line', line,
      message: `Frontmatter line ${line} must use key: value syntax.`,
    });
  }
  return entry;
}

function decodeDoubleQuoted(value) {
  return value.replace(/\\(["\\nt])/g, (_, escaped) =>
    escaped === 'n' ? '\n' : escaped === 't' ? '\t' : escaped);
}

/** How many whitespace characters `text` starts with. */
function indentationOf(text) {
  return text.length - text.replace(/^\s+/, '').length;
}

/** Whether a line counts for the frontmatter's shape: it is neither blank nor a comment. */
function isStructural(text) {
  const trimmed = text.trim();
  return trimmed !== '' && !trimmed.startsWith('#');
}

/**
 * The frontmatter's margin, found one line at a time, the rule of `margin.rs` in the vault-document
 * crate: a line starts a top-level entry when no structural line above it is indented less.
 * @returns {(line: string) => string | null}
 */
function frontmatterMargin() {
  let least = null;
  return (line) => {
    if (!isStructural(line)) return null;
    const depth = indentationOf(line);
    if (least !== null && depth > least) return null;
    least = depth;
    return line.replace(/^\s+/, '');
  };
}

/** A fence line at the sticky index: `---`, then spaces or tabs, then a line break or a final `\r`. */
const FENCE_LINE = /---[ \t]*(?:\n|\r?$)/y;

/** The index after the fence line starting at `at`, or -1. */
function fenceLineEnd(raw, at) {
  FENCE_LINE.lastIndex = at;
  return FENCE_LINE.test(raw) ? FENCE_LINE.lastIndex : -1;
}

/**
 * The fences of `raw` (BOM and CRLF already gone), the rule of
 * `src-tauri/crates/vault-document/src/frontmatter/`: `start` is the frontmatter's first line, `end` the line break before its
 * closing fence, `bodyStart` the first character after that fence; `null` when no pair opens the text.
 * @returns {{ start: number, end: number, bodyStart: number } | null}
 */
function frontmatterFences(raw) {
  const start = fenceLineEnd(raw, 0);
  if (start === -1) return null;
  for (let newline = raw.indexOf('\n---', start - 1); newline !== -1; newline = raw.indexOf('\n---', newline + 1)) {
    const bodyStart = fenceLineEnd(raw, newline + 1);
    if (bodyStart !== -1) return { start, end: newline, bodyStart };
  }
  return null;
}

/** The lines between the fences, numbered as in the file, without the blank lines at the end. */
function frontmatterBlockLines(raw, fences) {
  const lines = raw.slice(fences.start, fences.end).split('\n');
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  return lines;
}

/** The first line from `start` a line indented `indent` deep does not own. */
function blockEnd(lines, start, indent, itemsAtIndent) {
  for (let j = start; j < lines.length; j += 1) {
    if (!isStructural(lines[j])) continue;
    const depth = indentationOf(lines[j]);
    if (depth < indent || (depth === indent && !(itemsAtIndent && /^\s*-\s/.test(lines[j])))) return j;
  }
  return lines.length;
}

/** The index after the last line in `start..end` that goes with a key indented `indent` deep. */
function ownedEnd(lines, start, end, indent) {
  for (let j = end - 1; j >= start; j -= 1) {
    if (isStructural(lines[j]) || (lines[j].trim() !== '' && indentationOf(lines[j]) > indent)) return j + 1;
  }
  return start;
}

function pushLineWithoutEntry(diagnostics, line, number) {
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

/** A line under a top-level line that is not part of its value. */
function pushUnread(diagnostics, line, number, key) {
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

/** The items of a block list in `lines[start..end]`, and the lines it does not read. */
function readBlockList(lines, start, end) {
  const items = [];
  const unread = [];
  let firstIndent = null;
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
function peekIndentedKind(lines, start, indent) {
  for (let j = start; j < lines.length; j += 1) {
    if (!isStructural(lines[j])) continue;
    const depth = indentationOf(lines[j]);
    if (/^\s*-\s+/.test(lines[j]) && depth >= indent) return 'list';
    return depth > indent ? 'object' : null;
  }
  return null;
}

/**
 * @param {string} input
 * @returns {{ frontmatter: Record<string, unknown>; body: string; diagnostics?: Array<{ code: string; line: number; message: string }> }}
 */
export function parseFrontmatter(input) {
  // Normalized on the read path only. CRLF: splitting on `\n` leaves a `\r` the
  // block-list regex cannot match (`.` does not consume `\r`), so lists parse
  // empty and relations vanish. BOM: `\uFEFF---` hides the opening fence and the
  // node vanishes. Windows editors produce both (`.claude/rules/surfaces.md`).
  const raw = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const fences = frontmatterFences(raw);
  if (!fences) return { frontmatter: {}, body: raw };
  // A slice stays a view of the file text, where `.replace` copied every body (half the text a
  // cached 50,000-file vault holds).
  const body = raw.slice(fences.bodyStart);
  const frontmatter = {};
  const diagnostics = [];
  const lines = frontmatterBlockLines(raw, fences);
  // A top-level line owns every line indented under it (`frontmatterMargin`); the loop visits the next.
  let i = 0;
  while (i < lines.length) {
    i = readEntryAt(lines, i, frontmatter, diagnostics);
  }
  const result = { frontmatter, body };
  if (diagnostics.length > 0) result.diagnostics = diagnostics;
  return result;
}

/** Reads the top-level line `lines[i]` and the lines under it; returns the index after them. */
function readEntryAt(lines, i, frontmatter, diagnostics) {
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
  // Before classifying the value: `definition: |` has the value "|", so this
  // check would be unreachable inside the empty-value branch.
  const scalarIndicator = /^[|>](?:[1-9][-+]?|[-+][1-9]?)?$/.exec(value);
  if (scalarIndicator) {
    const end = blockEnd(lines, i + 1, indent, false);
    const read = readBlockScalar(lines, i + 1, end, indent, scalarIndicator[0]);
    if (assignParsedKey(frontmatter, key, read.value, diagnostics, i + 2)) {
      pushGraphArrayDiagnostic(diagnostics, key, i + 2, read.value);
    }
    for (let j = read.next; j < end; j += 1) pushUnread(diagnostics, lines[j], j + 2, key);
    return ownedEnd(lines, read.next, end, indent);
  }
  if (value === '') {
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
      const mapping = {};
      for (let j = i + 1; j < end; j += 1) {
        if (!isStructural(lines[j])) continue;
        const child = readMappingMember(lines[j], diagnostics, j + 2);
        if (child) {
          pushQuotedScalarDiagnostic(diagnostics, child.key, j + 2, child.value);
          assignParsedKey(mapping, child.key, parseScalar(child.value), diagnostics, j + 2);
        }
      }
      if (assignParsedKey(frontmatter, key, mapping, diagnostics, i + 2)) {
        pushGraphArrayDiagnostic(diagnostics, key, i + 2, mapping);
      }
      return ownedEnd(lines, i + 1, end, indent);
    }
    if (assignParsedKey(frontmatter, key, '', diagnostics, i + 2)) {
      pushGraphArrayDiagnostic(diagnostics, key, i + 2, '');
    }
    return ownedEnd(lines, i + 1, blockEnd(lines, i + 1, indent, false), indent);
  }
  if (value.startsWith('[') && value.endsWith(']')) {
    const items = splitTopLevel(value.slice(1, -1), ',')
      .map((s) => unquote(s.trim()))
      .filter(Boolean);
    if (assignParsedKey(frontmatter, key, items, diagnostics, i + 2)) {
      pushGraphArrayDiagnostic(diagnostics, key, i + 2, items);
    }
  } else if (value.startsWith('{') && value.endsWith('}')) {
    const inner = value.slice(1, -1).trim();
    const mapping = {};
    if (inner) {
      for (const part of splitTopLevel(inner, ',', true)) {
        const member = readMappingMember(part, diagnostics, i + 2);
        if (!member) continue;
        pushQuotedScalarDiagnostic(diagnostics, member.key, i + 2, member.value);
        assignParsedKey(mapping, member.key, parseScalar(member.value), diagnostics, i + 2);
      }
    }
    if (assignParsedKey(frontmatter, key, mapping, diagnostics, i + 2)) {
      pushGraphArrayDiagnostic(diagnostics, key, i + 2, mapping);
    }
  } else {
    pushQuotedScalarDiagnostic(diagnostics, key, i + 2, value);
    pushUnclosedMarkDiagnostic(diagnostics, key, i + 2, value);
    const scalar = parseScalar(value);
    if (assignParsedKey(frontmatter, key, scalar, diagnostics, i + 2)) {
      pushGraphArrayDiagnostic(diagnostics, key, i + 2, scalar);
    }
  }
  const end = blockEnd(lines, i + 1, indent, false);
  for (let j = i + 1; j < end; j += 1) pushUnread(diagnostics, lines[j], j + 2, key);
  return ownedEnd(lines, i + 1, end, indent);
}

function pushGraphArrayDiagnostic(diagnostics, key, line, value) {
  if (!GRAPH_ARRAY_KEYS.has(key) || Array.isArray(value)) return;
  diagnostics.push({
    code: 'malformed-frontmatter-line',
    line,
    message: `Frontmatter line ${line} graph relation \`${key}:\` must be an array.`,
  });
}

/**
 * A top-level scalar that opens a quote it never closes as its last character
 * (`display_ko: "Agents" destination`). `unquote` then strips only the opening
 * quote and every reader renders the rest, while the node loads cleanly. Inline
 * members go through the quote-aware `splitTopLevel`; block scalars carry no quoting.
 *
 * @param {string} value raw text after `key:`
 * @returns {'trailing' | 'unterminated' | null}
 */
function quotedScalarFault(value) {
  const trimmed = value.trim();
  const quote = trimmed[0];
  if (quote !== '"' && quote !== "'") return null;
  // Match the renderer, not YAML: `unquote` strips a wrapping pair when the last character is the
  // same quote, so `'Ann's guide'` renders as typed. Only a value that never closes is a fault.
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

/** Whether the last character closes the opening quote rather than being escaped. */
function closesWithQuote(trimmed, quote) {
  if (trimmed.length < 2 || trimmed[trimmed.length - 1] !== quote) return false;
  let backslashes = 0;
  for (let i = trimmed.length - 2; i >= 0 && trimmed[i] === '\\'; i -= 1) backslashes += 1;
  return backslashes % 2 === 0;
}

/** The value without its quote marks; `''` inside single quotes was a letter of the text and stays one. */
function withoutQuotes(trimmed) {
  const quote = trimmed[0];
  if (quote !== "'") return trimmed.split(quote).join('');
  return trimmed.slice(1).split("''").map((part) => part.split(quote).join('')).join(quote);
}

function pushQuotedScalarDiagnostic(diagnostics, key, line, value) {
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

/** `title: [unclosed` is read as literal text; a relation key is reported for holding no list instead. */
function pushUnclosedMarkDiagnostic(diagnostics, key, line, value) {
  if (GRAPH_ARRAY_KEYS.has(key)) return;
  const mark = value.trim()[0];
  if (!(mark === '[' && !value.includes(']')) && !(mark === '{' && !value.includes('}'))) return;
  diagnostics.push({
    code: 'malformed-frontmatter-line',
    line,
    message: `Frontmatter line ${line} \`${key}:\` opens \`${mark}\` and never closes it, so it is read as literal text. Close it, or put the value in quotes.`,
  });
}

function parseScalar(value) {
  const trimmed = value.trim();
  if ((trimmed[0] === '"' || trimmed[0] === "'") && trimmed.length >= 2 && trimmed[trimmed.length - 1] === trimmed[0]) return unquote(value);
  const v = unquote(value);
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v !== '' && !Number.isNaN(Number(v))) return Number(v);
  return v;
}

function unquote(value) {
  const trimmed = value.trim();
  // Unescape **only** while stripping the wrapping quotes: the serializer writes
  // `"` as `\\"`, so skipping it adds a backslash layer on every save. An
  // unquoted value is literal text rather than escape syntax, so it is left alone.
  const quote = trimmed.length >= 2 ? trimmed[0] : '';
  if ((quote === '"' || quote === "'") && trimmed[trimmed.length - 1] === quote) {
    const inner = trimmed.slice(1, -1);
    return quote === '"' ? decodeDoubleQuoted(inner) : inner.replace(/''|\\(['\\])/g, (_, escaped) => escaped ?? "'");
  }
  return value.replace(/^["']|["']$/g, '');
}

// A separator inside quotes is data: `labels: { ko: "map, search" }` is one value.
// O(n) in the input: one pass, and each part is one slice of it.
function splitTopLevel(input, separator, mapping = false) {
  const parts = [];
  let start = 0;
  let quote = null;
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


// Serializes frontmatter back to raw markdown. `null` deletes the key,
// `undefined` skips it.
export function serializeFrontmatter(fm) {
  const lines = [];
  for (const [key, value] of Object.entries(fm)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "string" && value.includes("\n")) {
      lines.push(serializeMultiline(serializeKey(key), value));
      continue;
    }
    lines.push(`${serializeKey(key)}: ${serializeValue(value)}`);
  }
  return lines.join('\n');
}

function serializeKey(key) {
  return /[:,#\[\]"'{}&|*!%@`\n\t]|^\s|\s$/.test(key) ? `"${escapeQuoted(key)}"` : key;
}

function serializeValue(v) {
  if (Array.isArray(v)) {
    return `[${v.map((s) => (typeof s === 'string' && needsQuote(s) ? `"${escapeQuoted(s)}"` : String(s))).join(', ')}]`;
  }
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'object') {
    const entries = Object.entries(v).map(
      ([k, value]) => `${serializeKey(k)}: ${serializeValue(value)}`,
    );
    return `{ ${entries.join(', ')} }`;
  }
  return needsQuote(v) ? `"${escapeQuoted(v)}"` : v;
}

/*
 * Which values need quoting; this must agree with `unquote`. A newline is escaped as `\n` and
 * reversed on read, since a raw one can change `kind` or end the frontmatter. Single quotes are
 * quoted too: `unquote` strips unmatched quotes from both ends.
 */
function needsQuote(s) {
  if (/[:,#\[\]"'{}&|*!%@`\n\t]|^\s|\s$/.test(s)) return true;
  // A string the reader would re-type ('true', 'false', '2026') is quoted, or it
  // returns as a boolean or number and typeof-string consumers drop it.
  return s === 'true' || s === 'false' || (s !== '' && !Number.isNaN(Number(s)));
}

/**
 * Makes a value safe to sit inside quotes — a newline folds to `\n`. The exact
 * counterpart of `unquote`.
 *
 * Backslashes are escaped **first**. Otherwise a `\\` inside the value loses a
 * layer on read and the round trip never closes.
 */
function escapeQuoted(s) {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

// Leading newlines in `body` are stripped. When importing an outside `.md`,
// `parseFrontmatter` strips only the first newline after the closing `---\n`, so
// ordinary markdown that leaves one blank line between frontmatter and body
// (`---\n\n# Title`) arrives here as `\n# Title` and would produce two blank
// lines once joined to `---\n\n`. Stripping here keeps it at exactly one.
/** @param {{ frontmatter: Record<string, unknown>, body?: string, source?: string, repairedKeys?: string[] }} input */
export function buildMarkdown({ frontmatter, body = '', source, repairedKeys = [] }) {
  if (source !== undefined) assertFrontmatterRewrite(source, repairedKeys);
  const fmBlock = serializeFrontmatter(frontmatter);
  const cleanBody = body ? body.replace(/^\n+/, '') : '';
  return `---\n${fmBlock}\n---\n\n${cleanBody}`;
}

function assertFrontmatterRewrite(source, repairedKeys) {
  const diagnostics = parseFrontmatter(source).diagnostics ?? [];
  if (diagnostics.length === 0) return;
  const repair = new Set(repairedKeys);
  const rejectedLines = new Set(diagnostics.map(({ line }) => line));
  const raw = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const fences = frontmatterFences(raw);
  const lines = fences ? frontmatterBlockLines(raw, fences) : [];
  const topLevel = frontmatterMargin();
  let owner = null;
  let ownsBlock = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (isStructural(line)) {
      const top = topLevel(line);
      if (top !== null) {
        const entry = readFrontmatterEntry(top);
        owner = entry?.key ?? null;
        ownsBlock = entry?.value === '' || /^[|>](?:[1-9][-+]?|[-+][1-9]?)?$/.test(entry?.value ?? '');
      } else if (!ownsBlock) owner = null;
    }
    if (rejectedLines.has(i + 2) && (owner === null || !repair.has(owner))) {
      throw new Error(`Cannot rewrite malformed frontmatter on line ${i + 2}; correct the original text or explicitly replace its complete field.`);
    }
  }
}

/**
 * Consumes a block scalar (`|`, `>` and chomping variants) as the value.
 * Otherwise its indented lines spill into the top-level loop, which trims keys,
 * and a `kind: element` line inside prose overwrites the node's kind.
 */
function readBlockScalar(lines, start, end, keyIndent, indicator) {
  const fold = indicator.startsWith('>');
  const chomp = indicator.includes('-') ? 'strip' : indicator.includes('+') ? 'keep' : 'clip';
  const collected = [];
  let j = start;
  // An explicit indentation indicator (`|2-`) fixes the base indent, counted from
  // the key's column; otherwise the first non-blank line decides, which is why the
  // writer emits the digit when that line starts with whitespace.
  const explicitIndent = /[1-9]/.exec(indicator);
  let baseIndent = explicitIndent ? keyIndent + Number(explicitIndent[0]) : null;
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
  let text;
  if (fold) {
    // Folded scalar: a blank line becomes a newline, consecutive lines join with one space.
    text = collected
      .reduce((acc, current) => {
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

/**
 * Writes a multi-line string as a block scalar: raw newlines inside quotes would
 * turn every later line into a top-level key, and `import` would lose it permanently.
 */
function serializeMultiline(key, text) {
  const lines = text.split('\n');
  const body = lines.map((line) => (line === '' ? '' : `  ${line}`)).join('\n');
  // A first line with its own leading whitespace would mislead the reader's
  // base-indent heuristic, so the explicit indicator pins the base at 2.
  const firstContent = lines.find((line) => line !== '');
  const indent = firstContent !== undefined && /^\s/.test(firstContent) ? '2' : '';
  // `-` (strip) pairs with the parser's default clip, so a round trip never grows the value.
  return `${key}: |${indent}-\n${body}`;
}

/** The Markdown after the frontmatter, from its first line with text. */
export function markdownBody(raw) {
  return raw.startsWith('---') ? parseFrontmatter(raw).body.replace(/^(\r?\n)+/, '') : raw;
}
