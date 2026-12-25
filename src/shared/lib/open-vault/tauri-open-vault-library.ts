import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';

import type { LibraryQuestion, LibraryReader, LibraryReply, ZoneOffset } from './library-protocol';
import type { OpenVaultIdentity } from './open-vault-protocol';

/** What each question is answered with; `rows` may find its base forgotten. */
export type LibraryAnswer<Asks extends LibraryQuestion['asks']> = Extract<
  LibraryReply,
  { answers: Asks extends 'rows' ? 'rows' | 'base-forgotten' : Asks }
>;

/**
 * Asks Rust about the Library of the folder held at `at`: the only caller of `open_vault_library`
 * (`src-tauri/crates/vault-screens/src/open_vault/library.rs`). Rejects with an `OpenVaultError` code, or `no-runtime`
 * outside the app.
 */
export function askOpenVaultLibrary<Question extends LibraryQuestion>(
  at: OpenVaultIdentity,
  language: string,
  question: Question,
): Promise<LibraryAnswer<Question['asks']>> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke('open_vault_library', { at, reader: libraryReader(language), question });
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** No page date before 2000 is believed, so no older offset is needed. */
const ZONE_FROM_MS = Date.UTC(1999, 11, 1);

const minutesEast = (ms: number) => -new Date(ms).getTimezoneOffset();

/**
 * The offsets this computer's zone has had, each from its first minute, up to `untilMs`. Rust has no
 * zone rules of its own. A week apart, two looks straddle at most one change of any zone's clock.
 */
function zoneOffsets(untilMs: number): ZoneOffset[] {
  const offsets: ZoneOffset[] = [{ fromMs: ZONE_FROM_MS, minutes: minutesEast(ZONE_FROM_MS) }];
  for (let from = ZONE_FROM_MS; from < untilMs; from += WEEK_MS) {
    const after = minutesEast(from + WEEK_MS);
    if (minutesEast(from) === after) continue;
    let before = from;
    let since = from + WEEK_MS;
    while (since - before > MINUTE_MS) {
      const middle = before + Math.floor((since - before) / MINUTE_MS / 2) * MINUTE_MS;
      if (minutesEast(middle) === after) since = middle;
      else before = middle;
    }
    offsets.push({ fromMs: since, minutes: after });
  }
  return offsets;
}

let keptZone: { name: string; untilMs: number; offsets: ZoneOffset[] } | null = null;

/** When, where and in which language the Library is read now. */
function libraryReader(language: string): LibraryReader {
  const nowMs = Date.now();
  const name = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (keptZone?.name !== name || keptZone.untilMs < nowMs + DAY_MS) {
    const untilMs = nowMs + 5 * WEEK_MS;
    keptZone = { name, untilMs, offsets: zoneOffsets(untilMs) };
  }
  return { nowMs, zone: keptZone.offsets, language };
}
