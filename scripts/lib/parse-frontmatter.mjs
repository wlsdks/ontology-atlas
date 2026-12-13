// Lightweight frontmatter parser — supports only the `---\n...\n---\n` block.
// Recognises all of the following without a gray-matter dependency:
//   key: value                          (scalar)
//   key: [a, b]                         (inline list)
//   key: { x: 1, y: 2 }                 (inline object)
//   key:\n  - item1\n  - item2          (block list)
//   key:\n  child: 1\n  other: 2        (block object)
//
// Behaves identically to src/shared/lib/vault-document/parse-frontmatter.ts. Unified as an ESM
// module so the build script and the runtime cannot drift apart.

const UNSAFE_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);
// Graph-edge keys must be arrays: same set and diagnostic as the MCP server's parser
// (`src-tauri/crates/vault-document`), so the parsers do not diverge.
const GRAPH_ARRAY_KEYS = new Set([
  "domains",
  "capabilities",
  "elements",
  "dependencies",
  "depends_on",
  "relates",
  "contains",
  "describes",
  "broader",
]);

function pushGraphArrayDiagnostic(diagnostics, key, line, value) {
  if (!GRAPH_ARRAY_KEYS.has(key) || Array.isArray(value)) return;
  diagnostics.push({
    code: "malformed-frontmatter-line",
    line,
    message: `Frontmatter line ${line} graph relation \`${key}:\` must be an array.`,
  });
}

function assignParsedKey(target, key, value, diagnostics, line) {
  if (UNSAFE_OBJECT_KEYS.has(key)) {
    diagnostics.push({
      code: "malformed-frontmatter-line",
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

export function parseFrontmatter(input) {
  // Newline and encoding normalisation, on the read path only. CRLF leaves a `\r` that the
  // block-list regex does not match, so lists come back empty; a BOM makes `raw.startsWith('---')`
  // false, so the frontmatter falls into the body and the node vanishes.
  const raw = input.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!raw.startsWith("---")) return { frontmatter: {}, body: raw };
  const end = raw.indexOf("\n---", 3);
  if (end === -1) return { frontmatter: {}, body: raw };
  const block = raw.slice(4, end).trim();
  const body = raw.slice(end + 4).replace(/^\r?\n/, "");
  const frontmatter = {};
  const diagnostics = [];
  const lines = block.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim().startsWith(':')) continue;
    const entry = readFrontmatterEntry(line);
    if (!entry) {
      const trimmed = line.trim();
      if (/^\s+-\s+/.test(line)) {
        diagnostics.push({
          code: "malformed-frontmatter-line",
          line: i + 2,
          message: `Frontmatter list item on line ${i + 2} has no parent key.`,
        });
      } else if (trimmed && !trimmed.startsWith("#")) {
        diagnostics.push({
          code: "malformed-frontmatter-line",
          line: i + 2,
          message: `Frontmatter line ${i + 2} must use key: value syntax.`,
        });
      }
      continue;
    }
    const { key, value } = entry;
    // **Check for a block scalar before judging the value.** The value of
    // `definition: |` is `"|"`, not an empty string, so putting this inside the
    // empty-value branch would make it unreachable.
    const scalarIndicator = /^[|>](?:[1-9][-+]?|[-+][1-9]?)?$/.exec(value);
    if (scalarIndicator) {
      const read = readBlockScalar(lines, i + 1, scalarIndicator[0]);
      assignParsedKey(frontmatter, key, read.value, diagnostics, i + 2);
      pushGraphArrayDiagnostic(diagnostics, key, i + 2, read.value);
      i = read.next - 1;
      continue;
    }
    if (value === "") {

      const lookahead = peekIndentedKind(lines, i + 1);
      if (lookahead === "list") {
        const items = [];
        let j = i + 1;
        while (j < lines.length) {
          const dashMatch = lines[j].match(/^\s*-\s+(.+)$/);
          if (!dashMatch) break;
          items.push(unquote(dashMatch[1].trim()));
          j += 1;
        }
        assignParsedKey(frontmatter, key, items, diagnostics, i + 2);
        i = j - 1;
        continue;
      }
      if (lookahead === "object") {
        const mapping = {};
        let j = i + 1;
        while (j < lines.length) {
          if (!/^\s+/.test(lines[j]) || !lines[j].trim()) break;
          const child = readMappingMember(lines[j], diagnostics, j + 2);
          if (child) {
            pushQuotedScalarDiagnostic(diagnostics, child.key, j + 2, child.value);
            assignParsedKey(mapping, child.key, parseScalar(child.value), diagnostics, j + 2);
          }
          j += 1;
        }
        assignParsedKey(frontmatter, key, mapping, diagnostics, i + 2);
        pushGraphArrayDiagnostic(diagnostics, key, i + 2, mapping);
        i = j - 1;
        continue;
      }
      assignParsedKey(frontmatter, key, "", diagnostics, i + 2);
      pushGraphArrayDiagnostic(diagnostics, key, i + 2, "");
      continue;
    }
    if (value.startsWith("[") && value.endsWith("]")) {
      const items = splitTopLevel(value.slice(1, -1), ",")
        .map((s) => unquote(s.trim()))
        .filter(Boolean);
      assignParsedKey(frontmatter, key, items, diagnostics, i + 2);
      continue;
    }
    if (value.startsWith("{") && value.endsWith("}")) {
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
      assignParsedKey(frontmatter, key, mapping, diagnostics, i + 2);
      pushGraphArrayDiagnostic(diagnostics, key, i + 2, mapping);
      continue;
    }
    pushQuotedScalarDiagnostic(diagnostics, key, i + 2, value);
    const topLevelScalar = parseScalar(value);
    assignParsedKey(frontmatter, key, topLevelScalar, diagnostics, i + 2);
    pushGraphArrayDiagnostic(diagnostics, key, i + 2, topLevelScalar);
  }
  const result = { frontmatter, body };
  if (diagnostics.length > 0) result.diagnostics = diagnostics;
  return result;
}

/**
 * Reports a scalar that opens a quote the value never closes as its last character
 * (`display_ko: "Agents" destination`). `unquote` strips a wrapping pair only when the first and last
 * characters match, so such a value falls through to a lenient tail that keeps `Agents" destination`:
 * the key parses and the node loads, yet `validate` would answer `0 issues` while every surface shows
 * the broken text. Top-level scalars only: inline list and object members reach `unquote` through the
 * quote-aware `splitTopLevel`, and a block scalar carries no quoting.
 *
 * @param {string} value raw text after `key:`
 * @returns {"trailing" | "unterminated" | null}
 */
function quotedScalarFault(value) {
  const trimmed = value.trim();
  const quote = trimmed[0];
  if (quote !== '"' && quote !== "'") return null;
  // Match the renderer, not YAML: `unquote` strips a wrapping pair whenever the last character is
  // the same quote, so `'Ann's guide'` renders as written. Only a value that never closes is a
  // fault.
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
    if (trimmed[i] === quote) return "trailing";
  }
  return "unterminated";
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
  const suggestion = withoutQuotes(trimmed).replace(/\s+/g, " ").trim();
  const fix = suggestion ? `: \`${key}: ${suggestion}\`` : "";
  diagnostics.push({
    code: "malformed-quoted-scalar",
    line,
    message:
      `Frontmatter line ${line} \`${key}:\` ` +
      (fault === "trailing"
        ? "closes its quote before the end of the value, so the rest is read as literal text"
        : "opens a quote the value never closes, so the quote is read as literal text") +
      `. Close the quote or remove it${fix}`,
  });
}

function peekIndentedKind(lines, start) {
  if (start >= lines.length) return null;
  const next = lines[start];
  if (/^\s*-\s+/.test(next)) return "list";
  if (/^\s+\S/.test(next) && !next.trim().startsWith('#')) return 'object';
  return null;
}

function parseScalar(value) {
  const trimmed = value.trim();
  if ((trimmed[0] === '"' || trimmed[0] === "'") && trimmed.length >= 2 && trimmed[trimmed.length - 1] === trimmed[0]) return unquote(value);
  const v = unquote(value);
  if (v === "true") return true;
  if (v === "false") return false;
  if (v !== "" && !Number.isNaN(Number(v))) return Number(v);
  return v;
}

function unquote(value) {
  const trimmed = value.trim();
  // Unescape only when stripping wrapping quotes: the serializer writes `"` escaped, and reversing it
  // elsewhere adds a backslash layer on every save. An unquoted value is literal text, so it is left alone.
  const quote = trimmed.length >= 2 ? trimmed[0] : "";
  if ((quote === '"' || quote === "'") && trimmed[trimmed.length - 1] === quote) {
    const inner = trimmed.slice(1, -1);
    return quote === '"' ? decodeDoubleQuoted(inner) : inner.replace(/''|\\(['\\])/g, (_, escaped) => escaped ?? "'");
  }
  return value.replace(/^["']|["']$/g, "");
}

// Quote-aware separator splitting: a separator inside quotes is data, so a comma inside a value
// must not split it.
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

/**
 * Consumes a block scalar (`|`, `>` and chomping variants) as the value. Otherwise the indicator
 * is stored and the indented lines spill into the top-level loop, where a line such as `kind:
 * element` would overwrite the node's kind.
 */
function readBlockScalar(lines, start, indicator) {
  const fold = indicator.startsWith('>');
  const chomp = indicator.includes('-') ? 'strip' : indicator.includes('+') ? 'keep' : 'clip';
  const collected = [];
  let j = start;
  // An explicit indentation indicator (`|2-`) fixes the base indent. Without it
  // the first non-blank line decides — the writer emits the digit whenever the
  // value's own first line carries leading whitespace, because a first-line
  // base would swallow that whitespace and eject shallower lines back into the
  // top-level key loop.
  const explicitIndent = /[1-9]/.exec(indicator);
  let baseIndent = explicitIndent ? Number(explicitIndent[0]) : null;
  while (j < lines.length) {
    const line = lines[j];
    if (line.trim() === '') {
      collected.push('');
      j += 1;
      continue;
    }
    const indent = line.length - line.replace(/^\s+/, '').length;
    if (indent === 0) break;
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
