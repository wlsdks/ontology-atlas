import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildGolden, FIXTURE_PATH, goldenText, shapeSignature } from './write-editor-save-golden.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const golden = await buildGolden();

function markdownFiles(folder) {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return markdownFiles(path);
    return name.endsWith('.md') ? [path] : [];
  });
}

describe('editor save golden', () => {
  it('matches the committed fixture byte for byte', () => {
    assert.equal(
      readFileSync(FIXTURE_PATH, 'utf8'),
      goldenText(golden),
      'run node scripts/vault/write-editor-save-golden.mjs and commit the fixture',
    );
  });

  it('samples one input for every shape among the ontology notes and the templates', () => {
    const sampled = new Set(Object.values(golden.inputs).map(shapeSignature));
    const notes = ['docs/ontology', 'templates'].flatMap((folder) => markdownFiles(join(ROOT, folder)));
    assert.ok(notes.length > 0, 'the note folders hold Markdown files');
    for (const path of notes) {
      assert.ok(sampled.has(shapeSignature(readFileSync(path, 'utf8'))), `no input has the shape of ${path}`);
    }
  });

  it('covers every byte shape and every editor the comparison needs', () => {
    const inputs = Object.values(golden.inputs);
    const has = (test) => inputs.some(test);
    assert.ok(has((text) => text.startsWith('﻿')), 'a byte-order mark');
    assert.ok(has((text) => text.includes('\r\n')), 'CRLF line endings');
    assert.ok(has((text) => text !== '' && !text.startsWith('---')), 'no frontmatter');
    assert.ok(has((text) => text.startsWith('---') && !text.includes('\n---', 3)), 'unclosed frontmatter');
    assert.ok(has((text) => /:\s*[|>]-?\n/.test(text)), 'a multi-line value');
    assert.ok(has((text) => /\n---\n?$/.test(text)), 'an empty body');
    const plans = new Set(golden.cases.filter((entry) => entry.op === 'relation').map((entry) => entry.plan.kind));
    assert.deepEqual([...plans].sort(), ['edit', 'removal']);
    const ops = new Set(golden.cases.map((entry) => entry.op));
    assert.deepEqual([...ops].sort(), ['body', 'frontmatter', 'newNode', 'relation']);
  });

  it('names each case once and each case input exists', () => {
    const ids = golden.cases.map((entry) => entry.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const entry of golden.cases) {
      if (entry.op !== 'newNode') assert.ok(Object.hasOwn(golden.inputs, entry.input), entry.id);
    }
  });
});
