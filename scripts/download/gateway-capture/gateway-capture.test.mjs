import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { judgeEvidence, movedEvidencePairs, unchangedEvidencePairs } from '../../../src/shared/lib/git/evidence-verdict.mjs';
import { FAKE_ORGANIZATION_ROOT, FAKE_SOURCE_ROOT, FAKE_STORE_ROOT, FAKE_VAULT_ROOT, MTIME, REPO, VAULT_DIR, sha256, shownRepository } from './capture-context.mjs';
import { listDirectory, readText, realPath } from './fake-filesystem.mjs';
import { organizationAnswers, organizationFolder } from './organization-folder.mjs';
import { makeBridge, vaultTextFrames } from './native-bridge.mjs';
import wireCases from '../../../tests/fixtures/map-wire-cases.json' with { type: 'json' };
import { changeEntry, evidenceTextPairs, gitHistory, lastChange, relativeTime } from './repo-history.mjs';
import { PAGES, wikiPage } from './sample-library.mjs';
import { STORE_CODE_FIRST } from './store-code.mjs';
import { STORE_COMMIT_FILES, STORE_CONCEPTS, STORE_FIRST_COMMIT_AT, STORE_MARKED, STORE_SECOND_COMMIT_AT, commitLines, makeStoreRepository } from './store-repository.mjs';

describe('fake roots', () => {
  it('maps the fake vault root to docs/ontology and the fake source root to the repository', () => {
    assert.equal(realPath(FAKE_VAULT_ROOT, '/capabilities/').full, path.join(VAULT_DIR, 'capabilities'));
    assert.equal(realPath(FAKE_SOURCE_ROOT, 'AGENTS.md').full, path.join(REPO, 'AGENTS.md'));
  });

  it('refuses an unknown root and a path that climbs out of the repository', () => {
    assert.throws(() => realPath('/home/someone', 'x'), /unknown root/);
    assert.throws(() => realPath(FAKE_SOURCE_ROOT, '../../outside'), /outside the repository/);
    assert.throws(() => realPath(FAKE_SOURCE_ROOT, `../${path.basename(REPO)}-sibling/x`), /outside the repository/);
  });

  it('lists overlay files as entries of the vault root, with their folder as a directory', () => {
    const overlay = new Map([['wiki/page.md', 'text'], ['loose.md', 'text']]);
    const entries = new Map(listDirectory(FAKE_VAULT_ROOT, '', overlay).map(({ name, kind }) => [name, kind]));
    assert.equal(entries.get('wiki'), 'directory');
    assert.equal(entries.get('loose.md'), 'file');
    assert.deepEqual(listDirectory(FAKE_VAULT_ROOT, 'wiki', overlay), [{ name: 'page.md', kind: 'file' }]);
  });

  it('hides build and dependency folders of the checkout, and fails on a missing directory', () => {
    const names = listDirectory(FAKE_SOURCE_ROOT, '', new Map()).map(({ name }) => name);
    assert.equal(names.includes('node_modules'), false);
    assert.equal(names.includes('.git'), false);
    assert.equal(names.includes('package.json'), true);
    assert.throws(() => listDirectory(FAKE_SOURCE_ROOT, 'no-such-folder', new Map()), /missing directory/);
  });
});

describe('git history shaping', () => {
  it('maps git status codes and derives kind and slug from the vault path', () => {
    assert.deepEqual(changeEntry('docs/ontology/domains/a.md', 'A', null), {
      path: 'domains/a.md',
      status: 'added',
      kind: 'domain',
      slug: 'domains/a',
      renamedFrom: null,
    });
    assert.equal(changeEntry('docs/ontology/ontology-atlas.md', 'M', null).kind, 'project');
    assert.equal(changeEntry('docs/ontology/loose.md', 'D', null).kind, null);
    assert.equal(changeEntry('docs/ontology/x/y.md', 'T', null).status, 'modified');
  });

  it('keeps the old vault path of a rename', () => {
    const entry = changeEntry('docs/ontology/domains/b.md', 'R100', 'docs/ontology/capabilities/b.md');
    assert.equal(entry.status, 'renamed');
    assert.equal(entry.renamedFrom, 'capabilities/b.md');
  });

  it('words ages against the fixed picture day, in days then weeks', () => {
    assert.equal(relativeTime('2026-09-24T08:00:00Z'), 'today');
    assert.equal(relativeTime('2026-09-23T09:00:00Z'), 'yesterday');
    assert.equal(relativeTime('2026-09-21T09:00:00Z'), '3 days ago');
    assert.equal(relativeTime('2026-09-17T09:00:00Z'), '1 week ago');
    assert.equal(relativeTime('2026-09-03T09:00:00Z'), '3 weeks ago');
  });
});

describe('the map model and layouts', () => {
  /** Bytes 6 to 9 of a reply hold its duration on this computer (`map-wire.ts`). */
  const withoutDuration = (bytes) => {
    const copy = Buffer.from(bytes);
    copy.fill(0, 6, 10);
    return copy.toString('hex');
  };

  it('answers open_vault_layout with the reply the app gives, laid out by the app\'s Rust code', async () => {
    const bridge = makeBridge(new Map(), new Set());
    // A request about a folder held needs one open; these carry their graph.
    for (const wire of wireCases.requests.filter(({ request }) => request.held === null)) {
      const answer = await bridge('open_vault_layout', { base64: Buffer.from(wire.hex, 'hex').toString('base64') });
      assert.equal(withoutDuration(answer.binary), withoutDuration(Buffer.from(wire.reply.hex, 'hex')), wire.name);
    }
  });
});

describe('a question about the folder held', () => {
  it('is answered by the app\'s Rust code from the folder the bridge opened, and refused by its code', async () => {
    const unstubbed = new Set();
    const bridge = makeBridge(new Map(), unstubbed);
    const { openId, messages } = await bridge('open_vault_start', { rootPath: FAKE_VAULT_ROOT });
    const { revision } = messages.at(-1);
    const { status, checks } = await bridge('open_vault_health', { at: { openId, revision } });
    assert.ok(['healthy', 'needs_attention'].includes(status) && checks.length > 0);
    await assert.rejects(bridge('open_vault_health', { at: { openId, revision: revision + 1 } }), (code) => code === 'stale-revision');
    assert.deepEqual([...unstubbed], []);
  });
});

describe('vault text frames', () => {
  const readU32 = (buffer, offset) => buffer.readUInt32LE(offset);

  it('lays out a count, then per file a flag, its path and either a stamped text or an error', () => {
    const frames = vaultTextFrames([
      { relativePath: 'a.md', text: 'hi', error: null },
      { relativePath: 'b.md', text: null, error: 'boom' },
    ]);
    assert.equal(readU32(frames, 0), 2);
    let offset = 4;
    assert.equal(frames[offset], 0);
    offset += 1;
    assert.equal(readU32(frames, offset), 4);
    assert.equal(frames.subarray(offset + 4, offset + 8).toString('utf8'), 'a.md');
    offset += 8;
    assert.equal(frames.readDoubleLE(offset), MTIME);
    offset += 8;
    assert.equal(readU32(frames, offset), 2);
    assert.equal(frames.subarray(offset + 4, offset + 6).toString('utf8'), 'hi');
    offset += 6;
    assert.equal(frames[offset], 1);
    offset += 1;
    assert.equal(frames.subarray(offset + 4, offset + 8).toString('utf8'), 'b.md');
    offset += 8;
    assert.equal(frames.subarray(offset + 4, offset + 8).toString('utf8'), 'boom');
    assert.equal(offset + 8, frames.length);
  });
});

describe('compiled sample pages', () => {
  it('records each cited source hash, and zeros for the page the shelf shows as drifted', () => {
    const fresh = wikiPage(PAGES.find((page) => !page.stale), 'en');
    const stale = wikiPage(PAGES.find((page) => page.stale), 'en');
    assert.match(fresh, /\.md: [0-9a-f]{64}|\.txt: [0-9a-f]{64}|\.csv: [0-9a-f]{64}/);
    assert.doesNotMatch(fresh, /: 0{64}/);
    assert.match(stale, /: 0{64}/);
    assert.equal(sha256('x').length, 64);
  });

  it('puts a line that cites no source in the summary, not in the facts', () => {
    const page = wikiPage(PAGES.find((candidate) => candidate.slug === 'release-overview'), 'en');
    const [, summary, facts] = page.split(/^## (?:Summary|Facts)$/m);
    assert.match(summary, /\[\[capabilities\/ontology-map\]\]/);
    assert.doesNotMatch(facts, /capabilities\/ontology-map/);
  });

  it('titles the Korean set from its fixture', () => {
    assert.match(wikiPage(PAGES[0], 'ko'), /^title: 릴리스 개요$/m);
    assert.match(wikiPage(PAGES[0], 'en'), /^title: Release overview$/m);
  });
});

describe('the organization pictures', () => {
  it('opens an organization folder held only in memory, never a path on disk', () => {
    const folder = organizationFolder();
    assert.deepEqual(listDirectory(FAKE_ORGANIZATION_ROOT, '', folder), [{ name: 'organization', kind: 'directory' }]);
    assert.match(readText(FAKE_ORGANIZATION_ROOT, 'organization/roles/claims-team-lead.md', folder), /^type: role$/m);
    assert.throws(() => readText(FAKE_ORGANIZATION_ROOT, 'AGENTS.md', folder), /missing/);
  });

  it('draws the crate fixture that holds Refund threshold, its accounts differing on who decides', () => {
    const answers = organizationAnswers();
    const map = answers.organization_map({ held: [] });
    assert.ok(map.documents.some((document) => document.slug === 'organization/decisions/refund-threshold'));
    const differs = answers.organization_overview().accountsDiffer;
    assert.ok(differs.some((row) => row.slug === 'organization/decisions/refund-threshold'));
  });
});

for (const locale of ['en', 'ko']) {
  describe(`the example store (${locale})`, () => {
    const CODED = Object.entries(STORE_CONCEPTS).filter(([, code]) => code);
    let store;
    let shown;

    /** The slugs the app would mark: its own rule over the answers the bridge gives it. */
    const marked = () => {
      const concepts = CODED.map(([slug, code]) => ({ slug, docPath: `docs/ontology/${slug}.md`, evidencePaths: [code] }));
      const rows = lastChange([...concepts.map(({ docPath }) => docPath), ...CODED.map(([, code]) => code)], [], { repository: shown });
      const changes = new Map(rows.map((row) => [row.path, row]));
      const unchangedPairs = unchangedEvidencePairs(evidenceTextPairs(movedEvidencePairs(concepts, changes), shown));
      return concepts
        .filter(({ docPath, evidencePaths }) => {
          const document = changes.get(docPath);
          const entries = evidencePaths.map((file) => ({ path: file, change: changes.get(file) }));
          const { verdict } = judgeEvidence({ docChangedAt: document.lastChangedAt, docCommit: document.lastCommit, unchangedPairs, entries });
          assert.ok(verdict === 'current' || verdict === 'stale', `${docPath} is ${verdict}`);
          return verdict === 'stale';
        })
        .map(({ slug }) => slug);
    };

    before(() => {
      store = makeStoreRepository(locale);
      shown = shownRepository(store.dir, FAKE_STORE_ROOT);
    });
    after(() => store.remove());

    it('holds twelve valid documents, each capability with a code file that exists', () => {
      assert.equal(Object.keys(STORE_CONCEPTS).length, 12);
      for (const [slug, code] of CODED) assert.ok(Object.hasOwn(STORE_CODE_FIRST, code), `${slug} names ${code}`);
      const out = execFileSync('node', ['scripts/vault/validate-vault.mjs', path.join(store.dir, 'docs/ontology')], { cwd: REPO, encoding: 'utf8' });
      assert.match(out, /12 files/);
    });

    it('marks nothing at the first commit and exactly the three concepts after the second', () => {
      assert.deepEqual(marked(), []);
      store.commitPartialRefund();
      assert.deepEqual(marked().sort(), [...STORE_MARKED].sort());
    });

    it('changes the listed 14 files in the second commit, no document among them', () => {
      const lines = commitLines(store.dir);
      assert.equal(lines.size, 14);
      assert.deepEqual([...lines.keys()].sort(), [...STORE_COMMIT_FILES].sort());
      assert.ok([...lines.values()].every((count) => count > 0));
      assert.ok([...lines.keys()].every((file) => !file.startsWith('docs/')));
      assert.deepEqual(STORE_COMMIT_FILES.slice(0, 3), STORE_MARKED.map((slug) => STORE_CONCEPTS[slug]));
    });

    it('commits at fixed times, so a second store has the same history', () => {
      const log = (dir) => execFileSync('git', ['-C', dir, 'log', '--format=%H %cI %s'], { encoding: 'utf8' });
      const again = makeStoreRepository(locale);
      try {
        again.commitPartialRefund();
        assert.equal(log(again.dir), log(store.dir));
      } finally {
        again.remove();
      }
      const times = log(store.dir).trim().split('\n').map((line) => Date.parse(line.split(' ')[1]));
      assert.deepEqual(times, [STORE_SECOND_COMMIT_AT, STORE_FIRST_COMMIT_AT].map((at) => Date.parse(at)));
    });

    it('is read under its fake root, never its temporary path', () => {
      const overlay = new Map();
      assert.equal(readText(FAKE_STORE_ROOT, STORE_CONCEPTS[STORE_MARKED[0]], overlay, shown).includes('refundPayment'), true);
      assert.throws(() => readText(FAKE_SOURCE_ROOT, 'AGENTS.md', overlay, shown), /unknown root/);
      assert.equal(JSON.stringify(gitHistory(10, null, shown)).includes(store.dir), false);
    });
  });
}
