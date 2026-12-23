import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

import { buildJevPayload } from './tauri-jev';

it('builds the request the Rust bridge accepts, byte for byte the shared fixture', () => {
  const fixture = readFileSync(join(process.cwd(), 'tests/fixtures/jev-request.sample.json'), 'utf8').trim();
  expect(
    buildJevPayload(
      'A refund request immediately restores inventory.',
      'After refund approval, a stock-restoration job is queued.',
    ),
  ).toBe(fixture);
});
