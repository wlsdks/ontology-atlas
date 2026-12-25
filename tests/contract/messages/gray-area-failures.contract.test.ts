import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { shippedRust, withoutComments } from '../../helpers/shipped-rust';

/**
 * Every code the native check can stop with has its own sentence, and no sentence outlives its code.
 * The codes are read out of the Rust that mints them: a literal given to `Err(…)`, `ok_or(…)`, a
 * closure or a match arm, one turned into an owned text, or one compared with `code ==` and passed
 * on. A failure no code names is said as unknown, so what another module passes on is renamed at the
 * door of these files.
 */
const MINTED_IN = (file: string) => /^(?:src\/gray_area(?:\.rs$|\/)|crates\/granted-vault\/src\/project_binding\.rs$)/.test(file);
const CODE = '([a-z]+(?:[-_][a-z]+)+)';
const AS_FAILURE = new RegExp(`(?:Err\\((?:json!\\(|format!\\()*|ok_or\\(|\\|[\\w: ]*\\|\\s*|=>\\s*|code ==\\s*)"${CODE}[":]|"${CODE}"\\s*\\.into\\(\\)`, 'g');
const TESTS = /#\[cfg\((?:all\()?test\b[^\]]*\]\s*(?:#\[[\s\S]*?\]\s*)*mod\b/;
/** Said by the panel beside the picker that caused it, and never kept as the check's failure. */
const SAID_BY_THE_PICKER = 'src/features/gray-area/model/check/use-gray-area-check.ts';

/** The codes `check-failure.ts` has a sentence for: the keys of its `FAILURE_OF`. */
function saidCodes(): string[] {
  const source = readFileSync(path.join(process.cwd(), 'src/features/gray-area/model/check-failure.ts'), 'utf8');
  const table = /const FAILURE_OF = \{([\s\S]*?)\} as const/.exec(source)?.[1] ?? '';
  return [...table.matchAll(/^\s*'?([\w-]+)'?:/gm)].map(([, code]) => code!);
}

function mintedCodes(): Set<string> {
  const shipped = [...shippedRust()].filter(([file]) => MINTED_IN(file)).map(([, code]) => withoutComments(code).split(TESTS)[0]!);
  return new Set(shipped.flatMap((code) => [...code.matchAll(AS_FAILURE)].map(([, first, second]) => first ?? second!)));
}

describe('why a gray area check stopped', () => {
  const picker = readFileSync(path.join(process.cwd(), SAID_BY_THE_PICKER), 'utf8');
  const minted = [...mintedCodes()].filter((code) => !picker.includes(`'${code}'`)).sort();

  it('has a sentence for every code the Rust mints, and none for a code it does not', () => {
    expect(minted.length, 'the scan found no code').toBeGreaterThan(20);
    expect(saidCodes().sort(), 'name the code in `check-failure.ts` with a sentence that is true for it').toEqual(minted);
  });

  it('sees a code minted in each form the Rust writes one', () => {
    const planted = 'return Err("a_new_one".into()); x.ok_or("two_new")?; y.map_err(|_| "three_new")?; match z { A => "four_new", }; if q { r } else { "five_new".into() }; Err(json!(format!("six-new:{reason}")))';
    expect([...planted.matchAll(AS_FAILURE)].map(([, first, second]) => first ?? second)).toEqual(['a_new_one', 'two_new', 'three_new', 'four_new', 'five_new', 'six-new']);
  });
});
