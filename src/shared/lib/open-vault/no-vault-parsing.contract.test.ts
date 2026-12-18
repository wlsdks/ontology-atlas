import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Rust reads every note (`src-tauri/crates/vault-document`, `open-folder`): a screen takes a note's keys
 * from its row, and the parts of a text it holds from `read_note_texts`. So `src/` imports no
 * frontmatter reader and looks for no `---` fence, except in the files named below, none of which
 * reads a note's keys.
 */

const repoRoot = join(import.meta.dirname, '..', '..', '..', '..');

const PARSES_A_NOTE: ReadonlyArray<{ what: string; pattern: RegExp }> = [
  { what: "the scripts' frontmatter reader", pattern: /\b(?:from|import)\s*\(?\s*['"][^'"]*frontmatter-codec(?:\.mjs)?['"]/ },
  { what: 'a YAML or frontmatter library', pattern: /\b(?:from|import)\s*\(?\s*['"](?:yaml|js-yaml|gray-matter|front-matter|remark-frontmatter)['"]/ },
  {
    what: 'the fence of a frontmatter block',
    pattern: /\^(?:\\uFEFF\??)?---|(?:startsWith|indexOf|split)\(\s*['"`](?:\\n)?---|[!=]==?\s*['"`]---['"`]/,
  },
];

/** The files that still meet one of those, each with what it reads instead of a note's keys. */
const NOT_A_NOTE_READER: Readonly<Record<string, string>> = {
  'src/entities/analysis-record/model/analysis-record.mts': "Atlas's own analysis records, a format this file also writes",
  'src/entities/agent-files/model/agent-files.ts': "the MCP servers an agent's brief grants",
  'src/entities/vault-session/lib/ontology-starter.ts': 'where a starter template takes its uid before it is written',
  'src/features/ontology-blocks/model/merge-plan.ts': "where a picked block's note takes a uid or another slug; Rust read its keys",
  'src/views/change-briefing/ui/sources/BriefingPatch.tsx': 'the lines of a Git patch',
  'src/views/download/lib/release/release-note.ts': 'the release notes the website prints',
  'src/widgets/atlas-git-panel/ui/PendingDocumentPane.tsx': 'the lines of a Git diff, to fold the frontmatter ones',
  'src/widgets/docs-vault/lib/editor/editor-text-edit.ts': 'where the prose of the text being typed starts',
  'src/widgets/harness-setup/model/checks-path/read-yaml.ts': 'the workflow files of a CI',
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.m?tsx?$/.test(entry.name) && !/\.(?:test|fixture)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const parsesIn = (text: string) => PARSES_A_NOTE.filter(({ pattern }) => pattern.test(text)).map(({ what }) => what);

describe('notes are read in Rust', () => {
  const files = sourceFiles(join(repoRoot, 'src'));
  const found = new Map(
    files.flatMap((path) => {
      const parses = parsesIn(readFileSync(path, 'utf8'));
      return parses.length > 0 ? [[relative(repoRoot, path).split('\\').join('/'), parses] as const] : [];
    }),
  );

  it('lets no file of the page read a note itself', () => {
    expect(files.length, 'the walk found no source').toBeGreaterThan(1000);
    const readers = [...found].filter(([path]) => !(path in NOT_A_NOTE_READER)).map(([path, parses]) => `${path}: ${parses.join(', ')}`);
    expect(readers, 'ask Rust for the note: its row, or `readNoteTexts` for a text a screen holds').toEqual([]);
  });

  it('names no file that has stopped', () => {
    expect(Object.keys(NOT_A_NOTE_READER).filter((path) => !found.has(path))).toEqual([]);
  });

  it.each([
    "import { parseFrontmatter } from '../../../scripts/lib/frontmatter-codec.mjs';",
    "const { load } = await import('js-yaml');",
    'const FRONTMATTER = /^---\\n([\\s\\S]*?)\\n---/;',
    "const end = raw.indexOf('\\n---', 3);",
    "if (lines[0] === '---') return lines;",
  ])('recognises a reader: %s', (line) => {
    expect(parsesIn(line)).toHaveLength(1);
  });
});
