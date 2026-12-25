/**
 * What comparing a change with its base tells of single paths, for the choice of its tests
 * (`forChange` of `scripts/lib/import-graph/test-reach.mjs`). Whatever cannot be read is not told, and
 * a path nothing is told of starts every test it can concern.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MESSAGE_PART } from '../import-graph/test-reach.mjs';
import { SITE_DATA_PROFILES } from '../../packaging/build-site-data.mjs';
import { programPart, SHARED_INPUTS } from '../packaging/program-inputs.mjs';

/** The crate of the program most map and folder tests ask (`scripts/packaging/build-site-data.mjs`). */
const PROGRAM_CRATE = 'site-data';
/** What puts the message parts together: with it changed, a part may reach any reader. */
const COMPOSES_MESSAGES = /^scripts\/i18n\//;

/**
 * `editedParts`: the changed message parts the base has too, so only their words changed.
 * `sameProgram`: the changed manifest or lock file whose part of the `site-data` program is the
 * base's, by the rule its digest is made of. `paths` exist in the checkout at `root`. The parts need
 * one listing of the base's trees; the program needs the base's text of at most two files, fetched
 * together where the clone has none (`filter: blob:none`), and nothing when neither changed.
 */
export function knownAgainst(base, paths, { root = process.cwd() } = {}) {
  const known = { editedParts: [], sameProgram: [] };
  if (!base) return known;
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const parts = paths.some((path) => COMPOSES_MESSAGES.test(path)) ? [] : paths.filter((path) => MESSAGE_PART.test(path));
  if (parts.length > 0) {
    try {
      const held = new Set(git('ls-tree', '-r', '-z', '--name-only', base, '--', ...parts).split('\0'));
      known.editedParts = parts.filter((path) => held.has(path));
    } catch { /* Unread, so every part counts as new. */ }
  }
  const shared = SHARED_INPUTS.filter((path) => paths.includes(path));
  if (shared.length > 0) {
    try {
      // Counting the lines fetches every text the clone lacks in one request; `show` would ask for each.
      git('diff', '--numstat', base, '--', ...shared);
      const part = (path, text) => programPart(path, text, PROGRAM_CRATE, SITE_DATA_PROFILES.usual);
      known.sameProgram = shared.filter((path) => part(path, git('show', `${base}:${path}`)) === part(path, readFileSync(join(root, path), 'utf8')));
    } catch { /* Unread, so the program may be another. */ }
  }
  return known;
}
