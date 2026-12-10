/**
 * The Flat layout's reply to a wire request (`src/shared/lib/open-vault/flat-layout-wire.ts`), made
 * by the Rust layout the app runs, through the `site-data` program. Synchronous, so a test that
 * builds a world in one call can use it. A program older than its sources is refused, because it
 * would prove a picture the checkout no longer draws.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { siteDataProgramPath, siteDataRefusal } from '../../scripts/packaging/build-site-data.mjs';

const CHECKOUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A reply holds 12 bytes a concept; this is far above the largest golden's. */
const MAX_REPLY_BYTES = 256 * 1024 * 1024;

const checkedCheckouts = new Set<string>();

/** Throws the refusal of the program in `checkout`; asks once per checkout and process. */
function assertCurrentProgram(checkout: string): void {
  if (checkedCheckouts.has(checkout)) return;
  const refusal = siteDataRefusal(checkout);
  if (refusal !== null) throw new Error(`The Flat layout program cannot answer: ${refusal}`);
  checkedCheckouts.add(checkout);
}

export type NativeFlatLayoutOptions = {
  /** Answer with the seeded placement, the reply a failed layout gets. */
  seeded?: boolean;
  /** The checkout whose program answers; this checkout by default. */
  checkout?: string;
};

export function nativeFlatLayout(request: Uint8Array, options: NativeFlatLayoutOptions = {}): Uint8Array {
  const checkout = options.checkout ?? CHECKOUT;
  assertCurrentProgram(checkout);
  const answered = spawnSync(siteDataProgramPath(checkout), options.seeded ? ['layout', '--seeded'] : ['layout'], {
    input: request,
    maxBuffer: MAX_REPLY_BYTES,
  });
  if (answered.error) throw answered.error;
  if (answered.status !== 0) {
    throw new Error(`The Flat layout program refused the request: ${answered.stderr.toString('utf8').trim()}`);
  }
  return new Uint8Array(answered.stdout.buffer, answered.stdout.byteOffset, answered.stdout.byteLength);
}
