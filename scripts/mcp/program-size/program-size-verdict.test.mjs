import assert from 'node:assert/strict';
import test from 'node:test';

import { CEILING_MIB, programSizeVerdict, sumSizeOutput } from './program-size-verdict.mjs';

const MIB = 1024 * 1024;

test('a Rust program one byte over the ceiling fails; one at the ceiling passes', () => {
  const over = programSizeVerdict({ rustBytes: CEILING_MIB * MIB + 1, grammarBytes: null });
  const at = programSizeVerdict({ rustBytes: CEILING_MIB * MIB, grammarBytes: null });
  assert.equal(over.passes, false);
  assert.equal(at.passes, true);
});

test('the goal without grammars is reported, never gated, and unknown when the grammars are not measured', () => {
  const met = programSizeVerdict({ rustBytes: 13 * MIB, grammarBytes: 8 * MIB });
  assert.equal(met.withoutGrammarsMib, 5);
  assert.equal(met.withoutGrammarsGoalMet, true);
  const missed = programSizeVerdict({ rustBytes: 18 * MIB, grammarBytes: 2 * MIB });
  assert.equal(missed.passes, true, 'a missed goal never fails the gate');
  assert.equal(missed.withoutGrammarsGoalMet, false);
  const unknown = programSizeVerdict({ rustBytes: 13 * MIB, grammarBytes: null });
  assert.equal(unknown.withoutGrammarsGoalMet, null);
});

test('size output of an archive sums the total column of every member', () => {
  const output = [
    '__TEXT\t__DATA\t__OBJC\tothers\tdec\thex',
    '2853679\t7608\t0\t0\t2861287\t2ba667\tlibx.a(parser.o)',
    '1000\t10\t0\t0\t1010\t3f2\tlibx.a(scanner.o)',
    '',
  ].join('\n');
  assert.equal(sumSizeOutput(output), 2862297);
});
