import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { blankComments } from '../../../scripts/quality/source-language/inventory.mjs';

/**
 * The page writes some records of the vault's `.ontology-atlas/` itself, through a Rust command that
 * saves whatever path it names, so `app_files_inventory.rs` cannot see which. This holds the page's
 * half of `src-tauri/app-files.toml` (R-PERS-1): each page file that opens the folder to write owns a
 * line or shares one, names no other data file, and each line's owner still writes it. A function
 * that writes the path it is given has its callers listed here, since a path built on an earlier
 * line, or in another file, is no text beside the call.
 */
const LIST = 'src-tauri/app-files.toml';
const UNLISTED =
  '[R-PERS-1] this path is not in app-files.toml: add its line with an owner and a kind: record, derived, log or scratch';
/** Where the functions below are defined, for callers that name the file. */
const DEFINES_THEM = ['src/shared/lib/vault-folder/checked-save.ts', 'src/shared/lib/vault-folder/sidecar-file.ts'];
/** Each opens or writes a file of `.ontology-atlas/`. A mention counts, so an alias is seen too. */
const OPENS_THE_FOLDER = /\b(?:openAppRecordFile|openSharedSidecarFile|openVaultSidecar|writeAppRecord)\b/;
const NAMES_THE_FOLDER = /['"`/]\.ontology-atlas\b|\bVAULT_SIDECAR_DIR\b/;
/** Each saves a file where its caller says. */
const SAVES = /\b(?:createFile|createFileUnlessThere|openToChange|replaceFile|keepCopy|createTauriVaultTextFile)\b/;
const DATA_FILE = /['"`/]([\w.-]+\.jsonl?)['"`]/g;

/**
 * The functions that write whatever path of the vault their caller builds: every file that names
 * one, how many calls it holds, and what they write. A file under `.ontology-atlas/` has its line too.
 */
const WRITES_A_GIVEN_PATH = {
  keepCopy: {
    'src/features/library/index.ts': [0, 'passes the function on'],
    'src/views/library/lib/rounds/use-rounds-runner.ts': [1, '.ontology-atlas/undone/<round>/<path>, its line'],
  },
  createTauriVaultTextFile: {
    'src/features/library/lib/wiki/write-wiki-file.ts': [1, 'a page of wiki/: any other path is refused before the call'],
    'src/views/organization-today/model/use-keep-note.ts': [1, 'a note of sources/notes/'],
    'src/widgets/organization-claim/ui/sources/use-add-sources.tsx': [1, 'a note of sources/notes/'],
  },
} as const satisfies Record<string, Record<string, readonly [calls: number, writes: string]>>;
type GivenPathWriter = keyof typeof WRITES_A_GIVEN_PATH;
const DEFINED_IN: Record<GivenPathWriter, string> = {
  keepCopy: 'src/features/library/lib/wiki/write-wiki-file.ts',
  createTauriVaultTextFile: 'src/shared/lib/vault-folder/native-vault/tauri-vault-files.ts',
};

interface Line {
  path: string;
  owner: string;
}

/** A line for each page file that writes it: its owner, or one beside the Rust owner. */
function pageLines(list: string): Line[] {
  return list
    .split(/^\[\[file\]\]$/m)
    .slice(1)
    .flatMap((block) => {
      const file = /^path = "([^"]*)"$/m.exec(block)?.[1] ?? '';
      const writers = [/^owner = "[^"]*"$/m, /^also_written_by = \[[^\]]*\]$/m].map((key) => key.exec(block)?.[0] ?? '').join();
      return [...writers.matchAll(/"(src\/[^"]*)"/g)].map(([, owner]) => ({ path: file, owner }));
    });
}

function pageSource(): Map<string, string> {
  return new Map(
    readdirSync(path.join(process.cwd(), 'src'), { recursive: true, encoding: 'utf8' })
      .map((file) => `src/${file.split(path.sep).join('/')}`)
      .filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|spec)\.tsx?$/.test(file))
      .map((file) => [file, readFileSync(path.join(process.cwd(), file), 'utf8')] as const),
  );
}

/** Whether the code of `file`, its comments blanked, matches every pattern. */
function says(file: string, source: string, ...patterns: RegExp[]): boolean {
  const all = (text: string) => patterns.every((pattern) => pattern.test(text));
  return all(source) && all(blankComments(file, source));
}

function offences(files: ReadonlyMap<string, string>, lines: readonly Line[]): string[] {
  const found: string[] = [];
  const listed = new Set(lines.map((line) => line.path));
  const writers = [...files].filter(
    ([file, source]) => !DEFINES_THEM.includes(file) && (says(file, source, OPENS_THE_FOLDER) || says(file, source, NAMES_THE_FOLDER, SAVES)),
  );
  for (const [file, source] of writers) {
    if (!lines.some((line) => line.owner === file)) {
      found.push(`${UNLISTED}: ${file}`);
      continue;
    }
    for (const [, name] of source.matchAll(DATA_FILE)) {
      if (!listed.has(name)) found.push(`${UNLISTED}: ${file} names ${name}`);
    }
  }
  for (const line of lines) {
    const source = writers.find(([file]) => file === line.owner)?.[1];
    const [first] = line.path.split('/');
    if (!source || !new RegExp(`['"\`/]${first.replaceAll('.', '\\.')}['"\`/]`).test(source)) {
      found.push(`[R-PERS-1] ${line.owner} does not write .ontology-atlas/${line.path}: remove its line from ${LIST}, or name its owner`);
    }
  }
  return found;
}

/** Every file that names `writer` outside its own module, and how many calls it holds. */
function callers(files: ReadonlyMap<string, string>, writer: GivenPathWriter): Record<string, number> {
  const named = [...files].filter(([file, source]) => file !== DEFINED_IN[writer] && says(file, source, new RegExp(`\\b${writer}\\b`)));
  return Object.fromEntries(named.map(([file, source]) => [file, blankComments(file, source).split(`${writer}(`).length - 1]));
}

describe('the records the page writes', () => {
  const files = pageSource();
  const lines = pageLines(readFileSync(path.join(process.cwd(), LIST), 'utf8'));

  it('each have a line in app-files.toml that names their writer', () => {
    expect(files.size, 'no page file read').toBeGreaterThan(1_000);
    expect(lines.length, 'no line of the page read').toBeGreaterThan(0);
    expect(offences(files, lines)).toEqual([]);
  });

  const listedCallers = (writer: GivenPathWriter) =>
    Object.fromEntries(Object.entries(WRITES_A_GIVEN_PATH[writer]).map(([file, [calls]]) => [file, calls]));

  it.each(Object.keys(WRITES_A_GIVEN_PATH) as GivenPathWriter[])('are the paths each caller of %s gives', (writer) => {
    expect(
      callers(files, writer),
      `${UNLISTED}, where a caller of ${writer} writes under .ontology-atlas/; then, or where it writes elsewhere, say what it writes in WRITES_A_GIVEN_PATH`,
    ).toEqual(listedCallers(writer));
  });

  const planted = 'src/features/library/lib/planted.ts';

  it.each([
    ['a shared record', "openSharedSidecarFile(vault, 'marks.json')"],
    ['an opener by another name', "const open = openSharedSidecarFile; open(vault, 'marks.json')"],
    ['a folder of copies', 'keepCopy(vault, `.ontology-atlas/kept/${id}`, text)'],
    ['a folder it opens itself', "const dir = await vault.getDirectoryHandle('.ontology-atlas'); await createFile(dir, 'marks.json', text)"],
    ['the command under them', "createTauriVaultTextFile(rootPath, '.ontology-atlas/marks.json', text)"],
  ])('refuses %s with no line', (_, source) => {
    expect(offences(new Map([...files, [planted, source]]), lines)).toEqual([`${UNLISTED}: ${planted}`]);
  });

  it('refuses a new record beside the functions that open them', () => {
    const beside = 'src/shared/lib/vault-folder/new-record.ts';
    expect(offences(new Map([...files, [beside, "openSharedSidecarFile(vault, 'marks.json')"]]), lines)).toEqual([`${UNLISTED}: ${beside}`]);
  });

  it.each([
    ['keepCopy', 'const to = copyPath(id); keepCopy(vault, to, text)'],
    ['createTauriVaultTextFile', 'const write = createTauriVaultTextFile;'],
  ] as const)('sees a new caller of %s whose path stands elsewhere', (writer, source) => {
    expect(callers(new Map([...files, [planted, source]]), writer)).not.toEqual(listedCallers(writer));
    const [known] = Object.keys(WRITES_A_GIVEN_PATH[writer]).slice(-1);
    expect(callers(new Map([...files, [known, `${files.get(known)}\n${writer}(a, b, c);`]]), writer)).not.toEqual(listedCallers(writer));
    expect(callers(new Map([...files, [planted, `// ${source}`]]), writer)).toEqual(listedCallers(writer));
  });

  it('refuses a second file of an owner, and a line whose owner does not write it', () => {
    const [{ owner }] = lines.filter((line) => line.path.endsWith('.json'));
    const second = `${files.get(owner)}\nopenSharedSidecarFile(vault, 'marks.json');`;
    expect(offences(new Map([...files, [owner, second]]), lines)).toEqual([`${UNLISTED}: ${owner} names marks.json`]);
    expect(offences(files, [...lines, { path: 'gone.json', owner }])).toEqual([
      `[R-PERS-1] ${owner} does not write .ontology-atlas/gone.json: remove its line from ${LIST}, or name its owner`,
    ]);
  });
});
