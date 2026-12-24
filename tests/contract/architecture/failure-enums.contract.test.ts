import { describe, expect, it } from 'vitest';

import { shippedRust, withoutComments } from '../../helpers/shipped-rust';

/**
 * What an operation refuses with is an enum that implements `FailureCode`. A lower error reaches it
 * by a match someone wrote, so no conversion `?` would call may exist, but for `Defect`; and its
 * class is written for each variant, so a new variant does not take another's. Its codes are the
 * words the page finds a sentence by.
 */
const TRAIT_FILE = 'crates/atlas-contract/src/failure.rs';
const CONVERSION = /\bimpl(?:<[^{;]*?>)?\s+(?:\w+::)*From<\s*([^{;]+?)\s*>\s+for\s+(?:(?:\w+::)*Halt<\s*)?(?:\w+::)*(\w+)/g;
const CODE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;
/** The door's own word for a launch not ready yet (R-LIFE-7, R-VAL-6), told by the one enum that can meet it. */
const isDoorWord = (failure: string, word: string) => failure === 'VaultRefused' && word === 'starting';
const isDefect = (type: string) => /(?:^|::)Defect$/.test(type);

/** The text between the brace that opens at or after `from` and the one that closes it. */
function block(code: string, from: number): string {
  const open = code.indexOf('{', from);
  let depth = 0;
  for (let at = open; at < code.length; at += 1) {
    if (code[at] === '{') depth += 1;
    else if (code[at] === '}' && (depth -= 1) === 0) return code.slice(open + 1, at);
  }
  return code.slice(open + 1);
}

function offences(files: ReadonlyMap<string, string>): string[] {
  const code = new Map([...files].map(([file, source]) => [file, withoutComments(source)]));
  const failures = new Map<string, string>();
  const found: string[] = [];
  for (const [file, text] of code) {
    for (const match of text.matchAll(/\bimpl\s+(?:\w+::)*FailureCode\s+for\s+(?:\w+::)*(\w+)/g)) {
      failures.set(match[1]!, file);
      const says = block(text, match.index);
      for (const [, word] of says.matchAll(/"([^"]*)"/g)) {
        if (!CODE.test(word!) && !isDoorWord(match[1]!, word!)) found.push(`[R-NAME-7] ${match[1]} in ${file} has the code \`${word}\`: say what is wrong, as \`<thing>-<state>\``);
      }
      if (/(?:^|[\s,|])_\s*(?:if\b[^=]*)?=>/.test(says)) found.push(`[R-ERR-2] class() has no arm for this variant: say who must act: ${match[1]} matches \`_\` in ${file}`);
    }
  }
  const refuse = (failure: string, lower: string, file: string) => {
    if (failures.has(failure) && !isDefect(lower)) found.push(`[R-ERR-6] map this error to a code by hand, or declare it a defect: ${lower} becomes ${failure} in ${file}`);
  };
  for (const [file, text] of code) {
    for (const [, lower, failure] of text.matchAll(CONVERSION)) refuse(failure!, lower!, file);
    for (const match of text.matchAll(/\benum\s+(\w+)/g)) {
      for (const [, lower] of block(text, match.index).matchAll(/#\[from\]\s*(?:\w+\s*:(?!:)\s*)?([\w:]+)/g)) refuse(match[1]!, lower!, file);
    }
  }
  return found.sort();
}

describe('the enums operations refuse with', () => {
  const files = shippedRust();

  it('say who must act for each variant, and take no lower error by themselves', () => {
    expect(files.size, 'no Rust file read').toBeGreaterThan(500);
    expect(files.get(TRAIT_FILE), 'the trait moved').toMatch(/\btrait FailureCode\b/);
    expect(offences(files)).toEqual([]);
  });

  const FAILURE = 'crates/planted/src/failure.rs';
  const planted = (rest: string, classOf = 'match self { Self::GitFailed => FailureClass::Outside, Self::Defect(_) => FailureClass::Defect }') =>
    offences(new Map([...files, [FAILURE, `pub enum NoteFailure { GitFailed, Defect(Defect) }\nimpl FailureCode for NoteFailure { fn class(&self) -> FailureClass { ${classOf} } }\n${rest}`]]));

  it.each([
    ['a conversion', 'impl From<std::io::Error> for NoteFailure { }', 'std::io::Error'],
    ['a generic conversion', 'impl<T: Lower> From<T> for NoteFailure { }', 'T'],
    ['a conversion into what a fetch returns', 'impl From<GitError> for atlas_contract::Halt<NoteFailure> { }', 'GitError'],
  ])('refuses %s', (_, rest, lower) => {
    expect(planted(rest)).toEqual([`[R-ERR-6] map this error to a code by hand, or declare it a defect: ${lower} becomes NoteFailure in ${FAILURE}`]);
  });

  it('refuses a derived conversion and a class for whatever comes', () => {
    const derived = 'impl atlas_contract::FailureCode for AddFailure { }\n#[derive(thiserror::Error)] enum AddFailure { Read(#[from] std::io::Error), Defect(#[from] Defect) }';
    expect(planted(derived)).toEqual([`[R-ERR-6] map this error to a code by hand, or declare it a defect: std::io::Error becomes AddFailure in ${FAILURE}`]);
    expect(planted('', 'match self { Self::GitFailed => FailureClass::Outside, _ => FailureClass::Defect }')).toEqual([`[R-ERR-2] class() has no arm for this variant: say who must act: NoteFailure matches \`_\` in ${FAILURE}`]);
  });

  it('refuses a code that does not say what is wrong', () => {
    const code = (word: string) => planted('', `match self { Self::GitFailed => FailureClass::Outside, Self::Defect(_) => FailureClass::Defect } } fn code(&self) -> &'static str { match self { Self::GitFailed => "${word}", Self::Defect(defect) => defect.code() }`);
    for (const word of ['failed', 'gitFailed', 'git failed', '', 'starting']) {
      expect(code(word)).toEqual([`[R-NAME-7] NoteFailure in ${FAILURE} has the code \`${word}\`: say what is wrong, as \`<thing>-<state>\``]);
    }
    expect(code('git-failed')).toEqual([]);
  });

  it('lets a defect through, and an enum no operation refuses with', () => {
    expect(planted('impl From<Defect> for NoteFailure { }\nenum LowerError { Read(#[from] std::io::Error) }\nimpl From<std::io::Error> for LowerError { }')).toEqual([]);
  });
});
