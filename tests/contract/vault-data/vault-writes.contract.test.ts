import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { blankComments } from '../../../scripts/quality/source-language/inventory.mjs';

/**
 * A page that writes or removes a file of the open folder says what it replaces: the text somebody
 * read, the time of bytes that are no text, or nothing. `checked-save.ts` is where it says so and the
 * only file that may reach the writers underneath, so a new caller cannot overwrite an agent's or a
 * person's newer text by forgetting.
 */
const THE_DOOR = 'src/shared/lib/vault-folder/checked-save.ts';
/** The example folder's handles refuse every write. */
const REFUSES = 'src/entities/vault-session/model/local-vault/example-vault.ts';

/** Records in `.ontology-atlas/` that hold no word of a person, so each is replaced unread. */
const UNREAD_RECORDS: Record<string, string> = {
  'src/shared/lib/vault-folder/sidecar-file.ts': 'the last finished map check, replaced whole by the copy that finishes later',
  'src/views/home/lib/agent/acp-agent-heartbeat.ts': 'the line that says an agent is at work now',
};

const AROUND_THE_DOOR = /\.(?:createWritable|removeEntry)\(|\bcreateWritable\s*:|\bgetFileHandle\([^;]*\bcreate\s*:|['"`](?:write_vault_text_file|remove_vault_entry)['"`]/;
const UNREAD = /\b(?:writeAppRecord|removeAppRecord)\(|['"`]uncheckedAppRecord['"`]/;

const code = (file: string) => blankComments(file, readFileSync(file, 'utf8'));
const sources = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|spec|fixture)\.tsx?$/.test(file));
const matching = (pattern: RegExp) => sources.filter((file) => pattern.test(code(file))).sort();

describe('writes to the open folder', () => {
  it('go through the checked save and nowhere around it', () => {
    expect(sources.length, 'the scan reads the page source').toBeGreaterThan(500);
    expect(matching(AROUND_THE_DOOR)).toEqual([REFUSES, THE_DOOR].sort());
  });

  it('replace a file unread only for the records named here', () => {
    const generated = 'src/shared/lib/vault-folder/native-vault/vault-edit-protocol.ts';
    expect(matching(UNREAD).filter((file) => file !== THE_DOOR && file !== generated)).toEqual(Object.keys(UNREAD_RECORDS).sort());
  });

  it.each([
    ['a writable stream', 'const stream = await file.createWritable();'],
    ['a removal', 'await folder.removeEntry(name);'],
    ['a file made by opening it', 'await folder.getFileHandle(name, { create: true });'],
    ['the command itself', "await invoke('write_vault_text_file', { content });"],
  ])('counts %s as going around it', (_name, line) => {
    expect(AROUND_THE_DOOR.test(line)).toBe(true);
  });
});
