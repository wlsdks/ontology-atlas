/**
 * What comparing a change with its base tells of single paths, for the choice of its tests
 * (`forChange` of `scripts/lib/import-graph/test-reach.mjs`). Whatever cannot be read is not told, and
 * a path nothing is told of starts every test it can concern.
 */
import { execFileSync } from 'node:child_process';

import { MESSAGE_PART } from '../import-graph/test-reach.mjs';

/** What puts the message parts together: with it changed, a part may reach any reader. */
const COMPOSES_MESSAGES = /^scripts\/i18n\//;

/**
 * `editedParts`: the changed message parts the base has too, so only their words changed.
 * It needs one listing of the base's trees.
 */
export function knownAgainst(base, paths, { root = process.cwd() } = {}) {
  const known = { editedParts: [] };
  if (!base) return known;
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const parts = paths.some((path) => COMPOSES_MESSAGES.test(path)) ? [] : paths.filter((path) => MESSAGE_PART.test(path));
  if (parts.length > 0) {
    try {
      const held = new Set(git('ls-tree', '-r', '-z', '--name-only', base, '--', ...parts).split('\0'));
      known.editedParts = parts.filter((path) => held.has(path));
    } catch { /* Unread, so every part counts as new. */ }
  }
  return known;
}
