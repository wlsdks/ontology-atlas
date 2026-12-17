import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** The bridges of the API-key agent's turn and tools, and of Compile's turn. */
const BRIDGES = [
  'src/features/vault-agent/model/compile/run-compile-turn.ts',
  'src/shared/lib/llm-connection/tauri-agent-turn.ts',
  'src/shared/lib/llm-connection/tauri-vault-agent-tools.ts',
];

it('registers every native command the agent and Compile turn bridges invoke', () => {
  const root = join(import.meta.dirname, '..', '..', '..');
  const native = readFileSync(join(root, 'src-tauri/src/lib.rs'), 'utf8');
  const handlers = native.split('generate_handler![')[1]?.split('])')[0] ?? '';
  for (const bridge of BRIDGES) {
    const source = readFileSync(join(root, bridge), 'utf8');
    const commands = [...source.matchAll(/invoke(?:<[^>]+>)?\('([a-z_]+)'/g)].map((match) => match[1]);
    expect(commands.length, bridge).toBeGreaterThan(0);
    for (const command of commands) expect(handlers, `${bridge}: ${command}`).toMatch(new RegExp(`\\b(?:\\w+::)*${command}\\s*,`));
  }
});
