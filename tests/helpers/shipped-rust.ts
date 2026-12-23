import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const WORKSPACE = path.join(process.cwd(), 'src-tauri');

const isTestFile = (file: string) => /(?:^|\/)(?:tests?|[a-z_]*_tests|test_[a-z_]+)(?:\.rs$|\/)/.test(file);

export const withoutComments = (code: string) => code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');

/** Each Rust file the app and the tool server ship, by its path in `src-tauri`. */
export function shippedRust(): Map<string, string> {
  const crates = readdirSync(path.join(WORKSPACE, 'crates')).map((crate) => `crates/${crate}/src`);
  return new Map(
    ['src', ...crates].flatMap((folder) =>
      readdirSync(path.join(WORKSPACE, folder), { recursive: true, encoding: 'utf8' })
        .map((file) => `${folder}/${file.split(path.sep).join('/')}`)
        .filter((file) => file.endsWith('.rs') && !isTestFile(file))
        .map((file) => [file, readFileSync(path.join(WORKSPACE, file), 'utf8')] as const),
    ),
  );
}
