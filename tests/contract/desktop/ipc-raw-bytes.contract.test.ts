import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { areaCrates } from '../../../scripts/lib/area-crates.mjs';
import { repositoryFiles } from '../../helpers/repository-files';

const ROOT = join(import.meta.dirname, '..', '..', '..');
/** The app's sources and those of each crate cut from it. */
const RUST_SOURCES = ['src-tauri/src', ...areaCrates(ROOT).map((name) => `src-tauri/crates/${name}/src`)];
const BYTE_BUFFER = /Vec<u8>|\[u8\b/;
const WHY =
  'serde sends bytes as a JSON array with one number per byte (3.5x the file on the wire, ' +
  '25-35x in WebKit); return tauri::ipc::Response and read an ArrayBuffer instead';

function rustFiles(): { file: string; text: string }[] {
  return repositoryFiles(RUST_SOURCES)
    .filter((name) => name.endsWith('.rs'))
    .map((file) => ({ file, text: readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n') }));
}

describe('file bytes never cross IPC as JSON numbers', () => {
  it('no Tauri command takes or returns a serde byte buffer', () => {
    const command = /^#\[tauri::command(?:\(async\))?\]\n(?:#\[[^\n]*\]\n)*(?:pub(?:\(crate\))? )?(?:async )?fn (\w+)([^{]*)\{/gm;
    const offenders: string[] = [];
    const commands = new Set<string>();
    for (const { file, text } of rustFiles()) {
      for (const [, name, signature] of text.matchAll(command)) {
        commands.add(name!);
        if (BYTE_BUFFER.test(signature ?? '')) offenders.push(`${file}::${name}`);
      }
    }
    const handlers = /generate_handler!\[([\s\S]*?)\]\)/.exec(readFileSync(join(ROOT, 'src-tauri/src/lib.rs'), 'utf8'))?.[1] ?? '';
    const registered = [...handlers.replace(/\/\/.*|#\[[^\]]*\]/g, '').matchAll(/(\w+)\s*(?:,|$)/gm)].map((match) => match[1]!);
    expect(registered.length, 'found almost no registered command, so this gate proves nothing').toBeGreaterThan(50);
    expect(
      registered.filter((name) => !commands.has(name)),
      'the command pattern does not read these: put `#[tauri::command]` below every attribute of more than one line',
    ).toEqual([]);
    expect(offenders, WHY).toEqual([]);
  });

  it('no serialized payload type holds a byte buffer', () => {
    const payload =
      /^#\[derive\([^)]*\bSerialize\b[^)]*\)\]\n(?:#\[[^\n]*\]\n)*(?:pub(?:\(crate\))? )?(?:struct|enum) (\w+)[^{;]*\{([\s\S]*?)^\}/gm;
    const offenders: string[] = [];
    let payloads = 0;
    for (const { file, text } of rustFiles()) {
      for (const [, name, body] of text.matchAll(payload)) {
        payloads += 1;
        if (BYTE_BUFFER.test(body ?? '')) offenders.push(`${file}::${name}`);
      }
    }
    expect(payloads, 'the payload pattern matched nothing, so this gate proves nothing').toBeGreaterThan(20);
    expect(offenders, WHY).toEqual([]);
  });
});
