import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

const ROOT = join(__dirname, '../../..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

it('names the size limit Rust holds a source to, in every language', () => {
  const rust = read('src-tauri/crates/raw-source-text/src/source_reply.rs');
  const limit = /const SOURCE_MAX_BYTES: u64 = (\d+) \* 1024 \* 1024;/.exec(rust)?.[1];
  expect(limit).toBeDefined();
  for (const locale of ['en', 'ko', 'ja', 'zh']) {
    const sentence = JSON.parse(read(`messages/${locale}/nativeErrors.json`))['source-file-too-large'];
    expect([...sentence.matchAll(/(\d+) ?MB/g)].map((figure) => figure[1]), locale).toEqual([limit]);
  }
});
