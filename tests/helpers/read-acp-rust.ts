import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

export function readAcpRust(root: string): string {
  const [setup, hosting] = ['agent-setup', 'agent-hosting'].map((name) => join(root, 'src-tauri', 'crates', name, 'src'));
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return walk(path);
      const production =
        entry.name.endsWith('.rs') && entry.name !== 'tests.rs' && entry.name !== 'test_support.rs';
      return production ? [path] : [];
    });
  const ofSetup = walk(setup).filter((file) => !relative(setup, file).startsWith('connectors'));
  const files = [...ofSetup, join(hosting, 'acp.rs'), ...walk(join(hosting, 'acp'))].sort();
  return files.map((file) => readFileSync(file, 'utf8')).join('\n');
}
