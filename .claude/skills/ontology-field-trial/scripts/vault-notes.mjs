// What the field-trial scripts need from a vault, taken from the files and the Rust MCP program:
// the notes as plain records (read straight from the Markdown), and the program's own findings
// about them (`validate_vault`, every page).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

/** A survey of a large repository takes longer than call-tool's default 15 seconds. */
const VALIDATE_TIMEOUT_MS = 300_000;

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

function scalar(text) {
  const value = text.trim();
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    try { return JSON.parse(value); } catch { return value.slice(1, -1); }
  }
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) return value.slice(1, -1).replaceAll("''", "'");
  return value;
}

/** Top-level `key: value` lines of a frontmatter block; lists and nested keys stay unread. */
function topLevelScalars(block) {
  const fields = {};
  for (const line of block.split(/\r?\n/)) {
    const match = /^([A-Za-z_][\w-]*):[ \t]*(\S.*)$/.exec(line);
    if (match) fields[match[1]] = scalar(match[2]);
  }
  return fields;
}

function markdownFiles(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.')) return [];
    const child = join(folder, entry.name);
    if (entry.isDirectory()) return markdownFiles(child);
    return entry.isFile() && entry.name.endsWith('.md') ? [child] : [];
  });
}

/** Every Markdown file under `vault` (dot-folders left alone) as `{ slug, fields, body }`, `fields` being its top-level scalars. */
export function readVaultFiles(vault) {
  return markdownFiles(vault).map((file) => {
    const text = readFileSync(file, 'utf8');
    const match = FRONTMATTER.exec(text);
    return {
      slug: relative(vault, file).replaceAll('\\', '/').replace(/\.md$/, ''),
      fields: match ? topLevelScalars(match[1]) : {},
      body: match ? text.slice(match[0].length) : text,
    };
  });
}

/** The files that name a `kind`: the vault's concepts. */
export const readVaultNotes = (vault) => readVaultFiles(vault).filter((file) => file.fields.kind?.trim());

/** Every `{ slug, issues: [{ code, severity, message }] }` the program reports for the vault, across its pages. */
export async function validationProblems(checkout, vault, repoRoot) {
  process.env.OATLAS_MCP_CALL_TIMEOUT_MS ??= String(VALIDATE_TIMEOUT_MS);
  const { callMcpTool } = await import(pathToFileURL(join(checkout, 'mcp/scripts/call-tool.mjs')).href);
  const problems = [];
  let first = null;
  for (let offset = 0; offset !== null;) {
    const page = await callMcpTool(vault, 'validate_vault', { offset }, { repoRoot });
    first ??= page;
    problems.push(...(page.problems ?? []));
    offset = page.problemsPagination?.hasMore ? page.problemsPagination.nextOffset : null;
  }
  return { report: first, problems };
}
