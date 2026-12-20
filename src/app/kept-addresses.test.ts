import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Agent setup left the code folder's rail for Harness › Setup, and Needs input (For you) and
 * Agents (work status) changed their names; a bookmark, a deep link or an older note still names
 * these addresses, so each keeps its route and lands somewhere real.
 */
const read = (file: string) => readFileSync(join(process.cwd(), 'src/app', file), 'utf8');

describe('addresses that left the rail', () => {
  it.each(['for-you', 'agents', 'work-status'])('/%s keeps its route in the app and the website', (path) => {
    for (const tree of ['app-route-tree.gen.ts', 'route-tree.gen.ts']) {
      expect(read(tree), `${tree} lost /${path}`).toContain(`'/$locale/${path}'`);
    }
    expect(read(`routes/$locale/_app/${path}.tsx`)).toContain(`createFileRoute('/$locale/_app/${path}')`);
  });
});
