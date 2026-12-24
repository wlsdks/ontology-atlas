import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '../..');

/** Answers by question: a worker's files ask the same few, and no test adds a file to this repository. A watch run starts anew. */
const asked = new Map<string, readonly string[]>();

/**
 * The repository's files under `pathspecs` (all of them by default), as Git names them: relative to
 * the root, `/` between folders, sorted. Ask this instead of walking a folder: a walk of `src-tauri`,
 * `mcp` or the root also lists build output and installed packages, over 130,000 entries.
 *
 * A new file Git does not ignore is included, unless `tracked` asks for the committed set alone. A file
 * deleted in the working tree is left out, though the index holds it until the deletion is staged.
 */
export function repositoryFiles(pathspecs: string | readonly string[] = [], { tracked = false } = {}): string[] {
  const question = JSON.stringify([pathspecs, tracked]);
  const known = asked.get(question);
  if (known) return [...known];
  const listed = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', ...(tracked ? [] : ['--others', '--exclude-standard']), '--', ...[pathspecs].flat()],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  // A file in conflict is listed once per side.
  const files = [...new Set(listed.split('\0'))].filter((file) => file !== '' && existsSync(path.join(ROOT, file))).sort();
  asked.set(question, files);
  return [...files];
}
