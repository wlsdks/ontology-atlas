import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { shippedRust, withoutComments } from '@/tests/helpers/shipped-rust';

/**
 * The compiler holds every reason of the check itself to a sentence. The reasons a connected folder is
 * refused for come from `granted-vault` as text, so the check gives each a word: one it has none for
 * is said as unknown.
 */
const MINTED = /(?:Err\(|ok_or\(|=>\s*)"([a-z]+(?:[-_][a-z]+)+)"/g;
const minted = (code: string) => new Set([...withoutComments(code).split('#[cfg(test)]\nmod tests')[0]!.matchAll(MINTED)].map(([, word]) => word!));

describe('why a connected folder was refused', () => {
  it('has a word in the check for each reason', () => {
    const binding = [...shippedRust()].find(([file]) => file === 'crates/granted-vault/src/project_binding.rs')![1];
    const reasons = minted(binding);
    expect(reasons.size, 'the scan found no reason').toBeGreaterThan(8);
    const words = new Set([...readFileSync('src-tauri/crates/gray-area/src/stop.rs', 'utf8').matchAll(/^\s*"([\w-]+)" => Self::/gm)].map(([, word]) => word!));
    expect([...reasons].filter((reason) => !words.has(reason)), 'give the reason a variant in `gray-area/src/stop.rs`').toEqual([]);
  });

  it('sees a reason minted in each form the Rust writes one', () => {
    expect([...minted('return Err("a_new_one".into()); x.ok_or("two_new")?; match z { A => "three_new", }')]).toEqual(['a_new_one', 'two_new', 'three_new']);
  });
});
