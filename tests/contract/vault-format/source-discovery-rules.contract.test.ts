import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  DISCOVERY_BUILD_FILE_NAMES,
  DISCOVERY_DENIED_NAME_FRAGMENTS,
  DISCOVERY_DOCUMENT_EXTENSIONS,
  DISCOVERY_GUIDE_STEMS,
  DISCOVERY_MARKDOWN_EXTENSIONS,
  DISCOVERY_VAULT_OWNED_DIRS,
  discoveryVaultOwns,
  DISCOVERY_MAX_CANDIDATES,
  DISCOVERY_MAX_DEPTH,
  DISCOVERY_MIN_FILE_BYTES,
  DISCOVERY_NOTICE_STEMS,
  DISCOVERY_NOTICE_SUFFIXES,
  DISCOVERY_PRUNE_DIR_NAMES,
  DISCOVERY_PRUNE_DIR_PATHS,
  discoveryAcceptsFile,
  SECRET_WORDS_ELSEWHERE,
} from '../../e2e/source-discovery-rules';

/**
 * **Two walks, one rule.**
 *
 * "Find documents" proposes candidates from roots the person granted. Rust walks the open
 * folder *and* the project roots only an absolute path can reach. The faked app runtime that
 * the browser specs run on answers the same call in TypeScript, and cannot call Rust, so the
 * judgement about a file name lives twice — and if the two copies drift, a spec passes on a
 * rule the app does not hold, with nothing on screen to explain it.
 *
 * What is actually at stake is narrower than "consistency". The allow-list is the lock
 * that keeps `.env`, `id_rsa` and `server.pem` out of a proposal
 * (`.claude/rules/local-first.md`: *never scan password, credential, or key files*), and
 * the deny-list is the second lock for `credentials.csv`, which the first cannot see. A
 * silent widening on either side is the failure this gate exists to catch, so the
 * constants are compared as sets rather than as prose.
 *
 * The gate compares the **rules**, not the walks. Both walks run one table,
 * `tests/fixtures/source-discovery-cases.json`, through `source-discovery-cases.contract.test.ts`
 * (TypeScript) and the `tests.rs` files under `src-tauri/src/library/` (Rust), planting each row as
 * a file.
 */
const repoRoot = resolve(__dirname, '../../..');
const rustSource = readFileSync(
  resolve(repoRoot, 'src-tauri/src/library/discovery_rules.rs'),
  'utf8',
);
const walkSource = readFileSync(
  resolve(repoRoot, 'src-tauri/src/library/source_discovery.rs'),
  'utf8',
);

const secretWordsSource = readFileSync(
  resolve(repoRoot, 'src-tauri/crates/name-match/src/secret_words.rs'),
  'utf8',
);

function rustList(name: string): string[] {
  const match = new RegExp(`const ${name}: &\\[&str\\] = &\\[([\\s\\S]*?)\\];`).exec(rustSource);
  expect(match, `could not read Rust ${name} — has its shape changed?`).toBeTruthy();
  return match![1]!
    .split(',')
    .map((token) => token.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);
}

describe('the discovery rule is the same in both walks', () => {
  it('offers the same document formats', () => {
    expect(rustList('DISCOVERY_DOCUMENT_EXTENSIONS').sort()).toEqual(
      [...DISCOVERY_DOCUMENT_EXTENSIONS].sort(),
    );
  });

  it('refuses the same name fragments', () => {
    expect(rustList('DISCOVERY_DENIED_NAME_FRAGMENTS').sort()).toEqual(
      [...DISCOVERY_DENIED_NAME_FRAGMENTS].sort(),
    );
  });

  it('refuses the same password and key words in other languages, composed or not', () => {
    const list = secretWordsSource.slice(secretWordsSource.indexOf('const SECRET_WORDS_ELSEWHERE')).split('];', 1)[0]!;
    const rust = [...list.matchAll(/\("([^"]+)", "([^"]*)"\)/gu)].map(([, word, unless]) => [word, unless]);
    expect(rust).toEqual(SECRET_WORDS_ELSEWHERE);
    expect(discoveryAcceptsFile('비밀번호.txt'.normalize('NFD'))).toBe(false);
    for (const ordinary of ['암호화폐 보고서.pdf', '설비번호 목록.xlsx', '장비번호.csv', '密码学讲义.pdf']) {
      expect(discoveryAcceptsFile(ordinary), ordinary).toBe(true);
    }
  });

  it('prunes the same directories', () => {
    expect(rustList('DISCOVERY_PRUNE_DIR_NAMES').sort()).toEqual(
      [...DISCOVERY_PRUNE_DIR_NAMES].sort(),
    );
  });

  it('prunes the same folder paths', () => {
    expect(rustList('DISCOVERY_PRUNE_DIR_PATHS').sort()).toEqual(
      [...DISCOVERY_PRUNE_DIR_PATHS].sort(),
    );
  });

  it('refuses the same notice names and build files', () => {
    expect(rustList('DISCOVERY_NOTICE_STEMS').sort()).toEqual([...DISCOVERY_NOTICE_STEMS].sort());
    expect(rustList('DISCOVERY_NOTICE_SUFFIXES').sort()).toEqual(
      [...DISCOVERY_NOTICE_SUFFIXES].sort(),
    );
    expect(rustList('DISCOVERY_BUILD_FILE_NAMES').sort()).toEqual(
      [...DISCOVERY_BUILD_FILE_NAMES].sort(),
    );
  });

  it('stops at the same depth, candidate count and size floor', () => {
    expect(rustSource).toMatch(
      new RegExp(`const DISCOVERY_MIN_FILE_BYTES: u64 = ${DISCOVERY_MIN_FILE_BYTES};`),
    );
    expect(rustSource).toMatch(
      new RegExp(`const DISCOVERY_MAX_DEPTH: usize = ${DISCOVERY_MAX_DEPTH};`),
    );
    expect(rustSource).toMatch(
      new RegExp(`const DISCOVERY_MAX_CANDIDATES: usize = ${DISCOVERY_MAX_CANDIDATES};`),
    );
  });

  it('refuses dotfiles on both sides', () => {
    expect(discoveryAcceptsFile('.env.local')).toBe(false);
    expect(rustSource).toMatch(/if name\.starts_with\('\.'\) \{\s*return false;/);
  });

  /**
   * Markdown is offered only when the vault does not own it: from the open folder, outside
   * Atlas's own folders, never a repository guide, and never a node. Both walks must hold the same lists.
   */
  it('offers Markdown under the same limits', () => {
    expect(rustList('DISCOVERY_MARKDOWN_EXTENSIONS').sort()).toEqual(
      [...DISCOVERY_MARKDOWN_EXTENSIONS].sort(),
    );
    expect(rustList('DISCOVERY_GUIDE_STEMS').sort()).toEqual([...DISCOVERY_GUIDE_STEMS].sort());
    expect(rustList('DISCOVERY_VAULT_OWNED_DIRS').sort()).toEqual(
      [...DISCOVERY_VAULT_OWNED_DIRS].sort(),
    );
    expect(walkSource).toMatch(/root\.open_folder\s*\|\| !\(offered_only_from_open_folder\(&name\) \|\| is_a_programs_data\(&relative\)\)/);
  });

  it("never offers the open folder's own organization documents, wiki pages or sources", () => {
    for (const owned of ['organization/roles/claims-lead.md', 'Organization/units/claims.md', 'wiki/plan.md', 'sources/notes.md']) {
      expect(discoveryVaultOwns(owned), owned).toBe(true);
    }
    for (const offered of ['meetings/weekly.md', 'notes/organization/plan.md', 'organization.md']) {
      expect(discoveryVaultOwns(offered), offered).toBe(false);
    }
  });

  /**
   * `key` reads as Keynote and as a private key, and the second meaning is the one that
   * matters. Neither side may add it back without a decision record.
   */
  it('never offers an extension that also names a private key', () => {
    for (const extension of ['key', 'pem', 'p12', 'pfx', 'env']) {
      expect([...DISCOVERY_DOCUMENT_EXTENSIONS]).not.toContain(extension);
      expect(rustList('DISCOVERY_DOCUMENT_EXTENSIONS')).not.toContain(extension);
    }
  });

  /** Discovery proposes; only an approved copy writes. Rust must hold no writer. */
  it('the discovery walk writes nothing', () => {
    const walk = /fn walk_candidates\([\s\S]*?\n\}/.exec(walkSource)?.[0] ?? '';
    expect(walk).toBeTruthy();
    expect(walk).not.toMatch(/fs::(write|copy|remove_file|create_dir|rename)/);
    // It also opens nothing: `read_dir` and `metadata` are listings, `fs::read` is a read.
    expect(walk).not.toMatch(/fs::read\b|fs::read_to_string/);
  });
});
