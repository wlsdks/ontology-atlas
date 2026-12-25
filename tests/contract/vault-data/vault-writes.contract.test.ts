import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { blankComments } from '../../../scripts/quality/source-language/inventory.mjs';
import { repositoryFiles } from '../../helpers/repository-files';
import { APP_RECORDS } from '../../helpers/save-conflict';

/**
 * A page that writes or removes a file of the open folder says what it replaces: the text somebody
 * read, the time of bytes that are no text, or nothing. `checked-save.ts` is where it says so and the
 * only file that may reach the writers underneath, so a new caller cannot overwrite an agent's or a
 * person's newer text by forgetting.
 */
const THE_DOOR = 'src/shared/lib/vault-folder/checked-save.ts';
/** The example folder's handles refuse every write. */
const REFUSES = 'src/entities/vault-session/model/local-vault/example-vault.ts';

/** Opens a record for a caller that names it, so its callers are named here and not it. */
const OPENS_A_RECORD = 'src/shared/lib/vault-folder/sidecar-file.ts';
/** The two records in `.ontology-atlas/` that hold no word of a person, so each is replaced unread, and who does it. */
const UNREAD_RECORDS: Record<string, string> = {
  // The last finished map check, replaced whole by the copy of the app that finishes later.
  'src/entities/library-round/model/map-check-result.ts': 'map-check-result.json',
  // The line that says an agent is at work now.
  'src/views/home/lib/agent/acp-agent-heartbeat.ts': 'agent-activity.json',
};

const AROUND_THE_DOOR = /\.(?:createWritable|removeEntry)\(|\bcreateWritable\s*:|\bgetFileHandle\([^;]*\bcreate\s*:|['"`](?:write_vault_text_file|remove_vault_entry)['"`]/;
const UNREAD = /\b(?:writeAppRecord|removeAppRecord)\(|['"`]uncheckedAppRecord['"`]/;

/** Every match of the two holds one of these whole; a comment can stand only between them, so a text without one is not parsed. */
const NAMES_A_WRITE = /createWritable|removeEntry|getFileHandle|write_vault_text_file|remove_vault_entry|writeAppRecord|removeAppRecord|uncheckedAppRecord/;

const code = (file: string) => blankComments(file, readFileSync(file, 'utf8'));
const sources = repositoryFiles('src')
  .filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|spec|fixture)\.tsx?$/.test(file));
const writers = sources.flatMap((file) => {
  const text = readFileSync(file, 'utf8');
  return NAMES_A_WRITE.test(text) ? [{ file, code: blankComments(file, text) }] : [];
});
const matching = (pattern: RegExp) => writers.filter((writer) => pattern.test(writer.code)).map(({ file }) => file).sort();

describe('writes to the open folder', () => {
  it('go through the checked save and nowhere around it', () => {
    expect(sources.length, 'the scan reads the page source').toBeGreaterThan(500);
    expect(matching(AROUND_THE_DOOR)).toEqual([REFUSES, THE_DOOR].sort());
  });

  it('replace a file unread only for the records named here', () => {
    const generated = 'src/shared/lib/vault-folder/native-vault/vault-edit-protocol.ts';
    expect(matching(UNREAD).filter((file) => ![THE_DOOR, OPENS_A_RECORD, generated].includes(file))).toEqual(Object.keys(UNREAD_RECORDS).sort());
    for (const [caller, record] of Object.entries(UNREAD_RECORDS)) {
      const named = [...code(caller).matchAll(/['"`]([\w-]+\.json)['"`]/g)].map(([, name]) => name);
      expect(named, `${caller} names one record and no other file`).toEqual([record]);
    }
  });

  it('are refused unread by the app for any file but those records', () => {
    const list = /const APP_RECORDS: \[&str; \d+\] = \[([^\]]*)\];/.exec(readFileSync('src-tauri/crates/granted-vault/src/save_over.rs', 'utf8'));
    const allowed = [...(list?.[1] ?? '').matchAll(/"([^"]+)"/g)].map(([, path]) => path).sort();
    expect(allowed).toEqual(Object.values(UNREAD_RECORDS).map((name) => `.ontology-atlas/${name}`).sort());
    expect([...APP_RECORDS].sort(), 'the fake app of the tests refuses the same').toEqual(allowed);
  });

  it.each([
    ['a writable stream', 'const stream = await file.createWritable();'],
    ['a removal', 'await folder.removeEntry(name);'],
    ['a file made by opening it', 'await folder.getFileHandle(name, { create: true });'],
    ['the command itself', "await invoke('write_vault_text_file', { content });"],
  ])('counts %s as going around it', (_name, line) => {
    expect(AROUND_THE_DOOR.test(line)).toBe(true);
    expect(NAMES_A_WRITE.test(line), 'a file with this line is parsed').toBe(true);
  });
});
