import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { SITE_DATA_BUILD_COMMAND } from '../../scripts/packaging/build-site-data.mjs';
import { nativeFlatLayout } from './native-flat-layout';

type WireCase = { name: string; hex: string; reply: { hex: string }; seededReply: { hex: string } };

const TABLE = JSON.parse(
  readFileSync(path.join(import.meta.dirname, '..', 'fixtures', 'flat-layout-wire-cases.json'), 'utf8'),
) as { requests: WireCase[] };

/** Bytes 6 to 9 of a reply: the layout's own duration, the one field that differs run to run. */
function hexWithoutDuration(reply: Uint8Array): string {
  const copy = Uint8Array.from(reply);
  copy.fill(0, 6, 10);
  return Buffer.from(copy).toString('hex');
}

describe('nativeFlatLayout', () => {
  it.each(TABLE.requests.map((wireCase) => [wireCase.name, wireCase] as const))(
    'answers the table case "%s" with its reply, and seeded with its seeded reply',
    (_name, wireCase) => {
      const request = Buffer.from(wireCase.hex, 'hex');
      expect(hexWithoutDuration(nativeFlatLayout(request))).toBe(wireCase.reply.hex);
      expect(hexWithoutDuration(nativeFlatLayout(request, { seeded: true }))).toBe(wireCase.seededReply.hex);
    },
  );

  describe('in a checkout whose program is missing or older than its sources', () => {
    let checkout = '';

    function plant(relative: string, seconds: number): void {
      const file = path.join(checkout, relative);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, '');
      utimesSync(file, seconds, seconds);
    }

    function plantCheckout(): void {
      checkout = mkdtempSync(path.join(tmpdir(), 'native-flat-layout-'));
      plant('src-tauri/Cargo.toml', 1_000);
      plant('src-tauri/Cargo.lock', 1_000);
      plant('src-tauri/crates/site-data/Cargo.toml', 1_000);
      plant('src-tauri/crates/site-data/src/main.rs', 1_000);
    }

    afterEach(() => rmSync(checkout, { recursive: true, force: true }));

    it('refuses to answer and names the build command when the program is not built', () => {
      plantCheckout();
      expect(() => nativeFlatLayout(new Uint8Array([1]), { checkout })).toThrow(SITE_DATA_BUILD_COMMAND);
    });

    it('refuses to answer and names the build command when a source is newer than the program', () => {
      plantCheckout();
      plant(`src-tauri/target/release/site-data${process.platform === 'win32' ? '.exe' : ''}`, 2_000);
      plant('src-tauri/crates/site-data/src/main.rs', 3_000);
      expect(() => nativeFlatLayout(new Uint8Array([1]), { checkout })).toThrow(
        new RegExp(`older than .*main\\.rs; run \`${SITE_DATA_BUILD_COMMAND}\``),
      );
    });
  });
});
