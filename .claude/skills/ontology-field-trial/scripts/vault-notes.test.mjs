import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { readVaultNotes } from './vault-notes.mjs';

/*
 * The ledger keys concepts by uid and compares titles; a note read wrong (a CRLF file on Windows, a
 * quoted title, a note in a folder, a dot-folder copy) would read as a deleted concept or a duplicate.
 */
test('notes are read from nested folders and CRLF files, and dot-folders are left alone', (t) => {
  const vault = mkdtempSync(join(tmpdir(), 'atlas-vault-notes-'));
  t.after(() => rmSync(vault, { recursive: true, force: true }));
  mkdirSync(join(vault, 'capabilities'));
  mkdirSync(join(vault, '.trash'));
  writeFileSync(join(vault, 'capabilities', 'refund.md'), '---\r\nkind: capability\r\nuid: "cap-1"\r\ntitle: \'Refund an order\'\r\ndepends_on:\r\n  - elements/ledger\r\n---\r\nRefunds. `src/refund.mjs:L1-L9`\r\n');
  writeFileSync(join(vault, '.trash', 'old.md'), '---\nkind: capability\n---\nGone.\n');
  writeFileSync(join(vault, 'README.md'), 'No frontmatter here.\n');
  const notes = readVaultNotes(vault);
  assert.deepEqual(notes.map((note) => note.slug), ['capabilities/refund']);
  assert.deepEqual(
    { kind: notes[0].fields.kind, uid: notes[0].fields.uid, title: notes[0].fields.title },
    { kind: 'capability', uid: 'cap-1', title: 'Refund an order' },
  );
  assert.match(notes[0].body, /^Refunds\./);
});
