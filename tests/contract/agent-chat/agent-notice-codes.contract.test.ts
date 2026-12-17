import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The runner (`src-tauri/src/llm/agent_turn/notice.rs`) turns a failed send into the code a screen
 * chooses its sentence by; it knows the failure by the prefix the send put on it, never by prose.
 */

const repoRoot = join(import.meta.dirname, '..', '..', '..');

function productionSource(dir: string): string {
  const parts: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'tests') parts.push(productionSource(path));
    } else if (entry.name.endsWith('.rs') && !/(^|_)tests\.rs$/.test(entry.name)) {
      parts.push(readFileSync(path, 'utf8'));
    }
  }
  return parts.join('\n');
}

const llmSource = [
  readFileSync(join(repoRoot, 'src-tauri/src/llm.rs'), 'utf8'),
  productionSource(join(repoRoot, 'src-tauri/src/llm')),
].join('\n');

describe('every failed send carries the code its notice is chosen by', () => {
  it('puts the audit code on every path that can refuse to write the ledger', () => {
    // `reserve` is the log-before-send gate: if it fails, nothing is sent. Both call sites must
    // carry the code, or one of them silently becomes a "check your network" again.
    const reserveCalls = llmSource.match(/llm_audit::reserve\(/g) ?? [];
    expect(reserveCalls.length).toBeGreaterThan(0);

    // Split at each call and look at what immediately follows, rather than a dot-all regex: the
    // question is "does this call tag its own failure", and reading it per call site says so.
    const coded = llmSource
      .split('llm_audit::reserve(')
      .slice(1)
      .filter((tail) => tail.slice(0, 200).includes('format!("{AUDIT_BLOCKED_PREFIX}'));

    expect(
      coded.length,
      `every llm_audit::reserve call must tag its failure with AUDIT_BLOCKED_PREFIX — ` +
        `found ${reserveCalls.length} call(s) but ${coded.length} tagged`,
    ).toBe(reserveCalls.length);
  });

  it('tags both timeout answers of the HTTP client with its code', () => {
    // The client's own limit and the caller's deadline both carry the code.
    expect(llmSource).toMatch(/Failure::TimedOut => format!\("\{TIMED_OUT_PREFIX\}/);
    expect(llmSource).toMatch(/Failure::Deadline => format!\("\{TIMED_OUT_PREFIX\}/);
  });
});
