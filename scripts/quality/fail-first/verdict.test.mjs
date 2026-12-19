import assert from 'node:assert/strict';
import { test } from 'node:test';

import { caseVerdict } from './verdict.mjs';

const CASE = { line: 10, endLine: 20 };
const failed = (message, name = 'AssertionError') => ({ line: 12, state: 'failed', errors: [{ name, code: '', message }] });
const passed = { line: 10, state: 'passed', errors: [] };
const verdict = (tests, errors = []) => caseVerdict(CASE, { tests, errors }).verdict;

test('a failed assertion or a crash of the old code shows the fix', () => {
  assert.equal(verdict([failed('expected 1 to be 2')]), 'fails');
  assert.equal(verdict([failed("Cannot read properties of null (reading 'x')", 'TypeError')]), 'fails');
});

test('one failing row or subtest is enough for the case that holds it', () => {
  assert.equal(verdict([passed, failed('expected 1 to be 2')]), 'fails');
  assert.equal(verdict([passed, passed]), 'passes');
});

test('a name the old code lacks is no failure of its behaviour', () => {
  assert.equal(verdict([failed('(0 , __vi_import_2__.askInParts) is not a function', 'TypeError')]), 'unloadable');
  assert.equal(verdict([], [{ message: "SyntaxError: The requested module './b.mjs' does not provide an export named 'zz'" }]), 'unloadable');
});

test('a case that never ran, or belongs to other lines, is not judged', () => {
  assert.equal(verdict([]), 'unjudged');
  assert.equal(verdict([{ ...passed, line: 30 }]), 'unjudged');
  assert.equal(verdict([{ ...passed, state: 'skipped' }]), 'unjudged');
});
