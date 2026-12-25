import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The approval card calls a failed write "not written" only for a code on its list; every other
 * rejection is "may or may not be written". The host decides which codes a lost answer gets by
 * what was asked (`unanswered()` in `vault_agent_tools.rs`): a start sent no change, a change did.
 * So a code a `Start` arm answers must be on the list, and a code a `Change` arm answers must not.
 */

const ROOT = process.cwd();
const HOST = 'src-tauri/crates/vault-agent/src/vault_agent_tools.rs';
const PAGE = 'src/widgets/vault-agent-panel/model/approval-outcome.ts';

function unansweredArms(source: string): { asked: string; code: string }[] {
  const body = /fn unanswered\([^)]*\)[^{]*\{([\s\S]*?)\n\}/.exec(source)?.[1] ?? '';
  return [...body.matchAll(/\(Asked::(\w+),\s*Lost::[^)]*\)\)?\s*=>\s*coded\(\s*"([^"]+)"/g)].map(([, asked, code]) => ({
    asked: asked!,
    code: code!,
  }));
}

function notWrittenCodes(source: string): string[] {
  const list = /NOT_WRITTEN_CODES[^=]*=\s*new Set\(\[([\s\S]*?)\]\)/.exec(source)?.[1] ?? '';
  return [...list.matchAll(/'([^']+)'/g)].map(([, code]) => code!);
}

/** Each arm whose code the page would count wrongly. */
function misread(arms: { asked: string; code: string }[], notWritten: readonly string[]): string[] {
  return arms.flatMap(({ asked, code }) => {
    if (asked === 'Change' && notWritten.includes(code)) return [`${code}: a change went out, yet the page says not written`];
    if (asked === 'Start' && !notWritten.includes(code)) return [`${code}: no change went out, yet the page says maybe written`];
    return [];
  });
}

describe('approval card: "not written" only when no change went out', () => {
  const arms = unansweredArms(readFileSync(path.join(ROOT, HOST), 'utf8'));
  const notWritten = notWrittenCodes(readFileSync(path.join(ROOT, PAGE), 'utf8'));

  it('reads both sides', () => {
    expect(arms.filter((arm) => arm.asked === 'Start').length).toBeGreaterThan(0);
    expect(arms.filter((arm) => arm.asked === 'Change').length).toBeGreaterThan(0);
    expect(notWritten.length).toBeGreaterThan(0);
  });

  it('counts every arm of unanswered() the way the host meant it', () => {
    expect(misread(arms, notWritten)).toEqual([]);
  });
});
