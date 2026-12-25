import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A send that cannot write its ledger line reaches the screen as the audit code, never as a
 * network failure. The agent turn (`src-tauri/crates/vault-agent/src/llm/agent_turn/`) names that failure as the
 * typed `SendFailure::AuditBlocked`; every other send, all in `src-tauri/crates/model-calls`,
 * still tags its error string with `AUDIT_BLOCKED_PREFIX`, which its screen reads.
 *
 * What this reads: the production Rust text right after each `llm_audit::reserve(` call. What it
 * cannot see: whether the typed failure then becomes `audit-blocked`. That is proved in Rust, by
 * `a_line_that_could_not_be_reserved_reads_as_audit_blocked` in `agent_turn/notice.rs` (an
 * exhaustive match with no catch-all arm) and by `an_audit_file_that_cannot_be_written_sends_nothing`
 * in `agent_turn/tests.rs`, which fails the reserve at both of the turn's sites.
 */

const repoRoot = join(import.meta.dirname, '..', '..', '..');
const TURN_DIR = 'src-tauri/crates/vault-agent/src/llm/agent_turn/';
const AGENT_DIR = 'src-tauri/crates/vault-agent/src';
const CALLS_DIR = 'src-tauri/crates/model-calls/src';

function productionFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'tests' ? [] : productionFiles(path);
    return entry.name.endsWith('.rs') && !/(^|_)tests\.rs$/.test(entry.name) ? [path] : [];
  });
}

const llmFiles = [
  ...['src-tauri/src', AGENT_DIR].flatMap((dir) => [join(repoRoot, dir, 'llm.rs'), ...productionFiles(join(repoRoot, dir, 'llm'))]),
  ...productionFiles(join(repoRoot, CALLS_DIR)),
];

/** Every `llm_audit::reserve(` call as `file:line` with the text that follows it. */
const reserveSites = llmFiles.flatMap((path) => {
  const source = readFileSync(path, 'utf8');
  const file = relative(repoRoot, path);
  const sites: { site: string; turn: boolean; tail: string }[] = [];
  for (let at = source.indexOf('llm_audit::reserve('); at !== -1; at = source.indexOf('llm_audit::reserve(', at + 1)) {
    const line = source.slice(0, at).split('\n').length;
    sites.push({ site: `${file}:${line}`, turn: file.startsWith(TURN_DIR), tail: source.slice(at, at + 200) });
  }
  return sites;
});

describe('every failed send carries the code its notice is chosen by', () => {
  it('puts the audit code on every path that can refuse to write the ledger', () => {
    expect(reserveSites.length).toBeGreaterThan(0);
    expect(reserveSites.some((site) => site.turn), 'the agent turn reserves its lines').toBe(true);
    expect(reserveSites.some((site) => site.site.startsWith(CALLS_DIR)), 'the other sends reserve theirs').toBe(true);
    const untagged = reserveSites
      .filter(({ turn, tail }) =>
        turn ? !tail.includes('SendFailure::AuditBlocked') : !tail.includes('format!("{AUDIT_BLOCKED_PREFIX}'),
      )
      .map(({ site, turn }) => `${site} maps its failure to no ${turn ? 'SendFailure::AuditBlocked' : 'AUDIT_BLOCKED_PREFIX'}`);
    expect(untagged).toEqual([]);
  });

  it('tags both timeout answers of the HTTP client with its code', () => {
    // The client's own limit and the caller's deadline both carry the code.
    const llmSource = llmFiles.map((path) => readFileSync(path, 'utf8')).join('\n');
    expect(llmSource).toMatch(/Failure::TimedOut => format!\("\{TIMED_OUT_PREFIX\}/);
    expect(llmSource).toMatch(/Failure::Deadline => format!\("\{TIMED_OUT_PREFIX\}/);
  });
});
