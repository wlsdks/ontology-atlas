import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, readdirSync } from 'node:fs';
import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it, test } from 'node:test';
import { excerptMarkCases } from '../../tests/fixtures/excerpt-mark-cases.mjs';
import { definitionSectionCases } from '../../tests/fixtures/definition-section-cases.mjs';

/** This checkout's root — the source the bare-worktree probe below copies from. */
const SOURCE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

import {
  comparableDoc,
  comparableManifest,
  deterministicGeneratedAt,
  documentRevision,
  extractOutLinksWithContext,
  localDayStamp,
  movedSlugAliases,
  parseArgs,
  resolveWikilinkTargetSlug,
  scanVaultDir,
  usage,
} from './build-docs-vault.mjs';
import { addFrontmatterRelationBacklinks, groupBacklinksBySource } from './generator/backlinks.mjs';
import { jsonOutputIssue } from './generator/freshness-check.mjs';
import { buildLocaleOverlay, sampleOverlays, withCarriedReviews } from './generator/locale-overlay.mjs';
import { ROOT } from './generator/output-paths.mjs';
import { importTypeScriptModule } from '../lib/import-typescript-module.mjs';
import { parseFrontmatter } from '../../src/shared/lib/vault-document/frontmatter-codec.mjs';

describe('build-docs-vault script helpers', () => {
  it('parses check/help flags and rejects accidental writes from unknown args', () => {
    assert.deepEqual(parseArgs([]), { check: false });
    assert.deepEqual(parseArgs(['--check']), { check: true });
    assert.deepEqual(parseArgs(['--help']), { help: true });
    assert.deepEqual(parseArgs(['-h']), { help: true });
    assert.deepEqual(parseArgs(['--check', 'extra']), {
      error: 'Unexpected argument: extra',
    });
    assert.deepEqual(parseArgs(['--fix']), {
      error: 'Unknown option: --fix',
    });
  });

  it('keeps usage explicit about check mode being read-only', () => {
    assert.match(usage(), /Usage: node scripts\/docs-vault\/build-docs-vault\.mjs \[--check\]/);
    assert.match(usage(), /Verify generated outputs are current without writing/);
  });

  // `--check` still excludes the date stamp from the comparison. A baseline can be a
  // day stale — a PR merged across midnight, where the date of the new commit the
  // merge creates is unknowable at generation time — and turning main red for that is
  // noise rather than a gate. Determinism is proven directly by the "determinism
  // contract" suite below.
  it('ignores timestamp-only manifest churn while preserving content drift', () => {
    const baseDoc = {
      slug: 'README',
      title: 'Readme',
      wordCount: 10,
      updatedAt: '2026-05-18',
    };
    const nextDoc = {
      ...baseDoc,
      updatedAt: '2026-05-19',
    };
    assert.deepEqual(comparableDoc(baseDoc), comparableDoc(nextDoc));
    assert.notDeepEqual(
      comparableDoc(baseDoc),
      comparableDoc({ ...nextDoc, wordCount: 11 }),
    );

    const baseManifest = {
      version: '2026-04-23',
      generatedAt: '2026-05-18',
      docs: [baseDoc],
    };
    const nextManifest = {
      ...baseManifest,
      generatedAt: '2026-05-19',
      docs: [nextDoc],
    };
    assert.deepEqual(comparableManifest(baseManifest), comparableManifest(nextManifest));
    assert.notDeepEqual(
      comparableManifest(baseManifest),
      comparableManifest({
        ...nextManifest,
        docs: [{ ...nextDoc, title: 'Changed' }],
      }),
    );
  });
});

describe('resolveWikilinkTargetSlug / extractOutLinksWithContext — nested ontology/ vault', () => {
  // persona QA (fix/persona-findings ③) — mirror of the shared TS test in
  // src/shared/lib/vault-document/parse-frontmatter.test.ts. This .mjs copy is the one that
  // actually builds the static dogfood manifest (`docs-vault:build`), so it
  // needs its own regression guard against the same drift.
  it('normalizes wikilinks inside ontology/ documents by adding the ontology/ prefix', () => {
    assert.equal(
      resolveWikilinkTargetSlug('capabilities/topology-canvas-render', 'ontology/elements/sigma-graphology'),
      'ontology/capabilities/topology-canvas-render',
    );
    const { contexts } = extractOutLinksWithContext(
      '같은 캔버스 엔진 얘기는 [[capabilities/topology-canvas-render]] 참고.',
      'ontology/elements/sigma-graphology',
    );
    assert.equal(contexts.length, 1);
    assert.equal(contexts[0].target, 'ontology/capabilities/topology-canvas-render');
  });

  it('does not prefix a wikilink that already carries the ontology/ prefix', () => {
    assert.equal(
      resolveWikilinkTargetSlug('ontology/project', 'ontology/domains/views'),
      'ontology/project',
    );
  });

  it('keeps wikilinks in top-level documents outside ontology/ relative to the vault root', () => {
    assert.equal(resolveWikilinkTargetSlug('FEATURES', 'CHANGELOG'), 'FEATURES');
  });
});

/**
 * Determinism contract: generating twice from the same source yields identical bytes. Output
 * depending on the wall clock or commit time diverges once a squash-merge, rebase or amend
 * restamps the commit. So the tests restamp only the commit time and check byte identity.
 */
describe('build-docs-vault determinism contract', () => {
  let repo = null;

  const git = (args, env = {}) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });

  const scan = async () =>
    scanVaultDir(path.join(repo, 'docs'), {
      rootDir: repo,
      check: true,
      publicOutDir: null,
    });

  before(async () => {
    repo = await mkdtemp(path.join(os.tmpdir(), 'docs-vault-determinism-'));
    git(['init', '-q', '-b', 'main']);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'Determinism Probe']);
    git(['config', 'commit.gpgsign', 'false']);
    await mkdir(path.join(repo, 'docs'), { recursive: true });
    await writeFile(
      path.join(repo, 'docs', 'GUIDE.md'),
      '# Guide\n\n본문 한 줄.\n',
      'utf8',
    );
    git(['add', '-A']);
    git(['commit', '-q', '-m', 'docs: add guide'], {
      GIT_AUTHOR_DATE: '2026-03-04T01:02:03+09:00',
      GIT_COMMITTER_DATE: '2026-03-04T01:02:03+09:00',
    });
  });

  after(async () => {
    if (repo) await rm(repo, { recursive: true, force: true });
  });

  it('generating twice in a row is byte-identical', async () => {
    const first = await scan();
    const second = await scan();
    assert.equal(
      JSON.stringify(first.manifest),
      JSON.stringify(second.manifest),
    );
    assert.equal(JSON.stringify(first.content), JSON.stringify(second.content));
  });

  it('stays byte-identical when commit times are restamped within the same day (squash-merge, rebase)', async () => {
    const before = await scan();
    assert.equal(before.manifest.docs[0].updatedAt, '2026-03-04');

    // What a merge does: restamps the same content as a new commit, changing only the time.
    git(['commit', '-q', '--amend', '--no-edit'], {
      GIT_AUTHOR_DATE: '2026-03-04T23:58:59+09:00',
      GIT_COMMITTER_DATE: '2026-03-04T23:58:59+09:00',
    });

    const after = await scan();
    assert.equal(
      JSON.stringify(before.manifest),
      JSON.stringify(after.manifest),
      'if rewriting commit times alone shakes the output, rebase conflicts regress',
    );
  });

  it('changes the value when the date really changes, so accuracy is not sacrificed', async () => {
    git(['commit', '-q', '--amend', '--no-edit'], {
      GIT_AUTHOR_DATE: '2026-03-06T10:00:00+09:00',
      GIT_COMMITTER_DATE: '2026-03-06T10:00:00+09:00',
    });
    const { manifest } = await scan();
    assert.equal(manifest.docs[0].updatedAt, '2026-03-06');
    assert.equal(manifest.generatedAt, '2026-03-06');
  });

  it('records a document being edited in the working tree by mtime **date**, not time', async () => {
    const edited = path.join(repo, 'docs', 'GUIDE.md');
    await writeFile(edited, '# Guide\n\n본문 두 줄.\n추가.\n', 'utf8');
    /*
     * Derive the expected value from that file's mtime, not `new Date()`: the two can fall on
     * different days around midnight.
     */
    const { mtime } = await stat(edited);
    const { manifest } = await scan();
    assert.match(manifest.docs[0].updatedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(manifest.docs[0].updatedAt, localDayStamp(mtime));
  });

  it('localDayStamp keeps only the local date and drops the time', () => {
    const morning = new Date(2026, 2, 4, 1, 2, 3);
    const night = new Date(2026, 2, 4, 23, 58, 59);
    assert.equal(localDayStamp(morning), '2026-03-04');
    assert.equal(localDayStamp(night), '2026-03-04');
    assert.equal(localDayStamp(new Date(2026, 2, 5, 0, 0, 1)), '2026-03-05');
    assert.equal(localDayStamp('not a date'), null);
  });

  it('generatedAt is the maximum document date, not the wall clock', () => {
    assert.equal(
      deterministicGeneratedAt([
        { updatedAt: '2026-03-04' },
        { updatedAt: '2026-07-27' },
        { updatedAt: '2026-01-09' },
      ]),
      '2026-07-27',
    );
    // Values that are not date-shaped (an old ISO timestamp, say) are excluded as stamp
    // candidates, so wall-clock precision has no path back in.
    assert.equal(
      deterministicGeneratedAt([{ updatedAt: '2026-05-18T01:00:00.000Z' }]),
      '1970-01-01',
    );
    assert.equal(deterministicGeneratedAt([]), '1970-01-01');
  });
});

test('virtual ledger keeps its public slug, hides record fragments, and takes the newest input date', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'docs-vault-virtual-ledger-'));
  const git = (args, env = {}) => execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  try {
    await mkdir(path.join(root, 'docs', 'records', 'decisions'), { recursive: true });
    await writeFile(path.join(root, 'docs', 'DECISIONS.md'), '# Decisions\n\nLegacy.\n', 'utf8');
    await writeFile(path.join(root, 'docs', 'records', 'README.md'), '# Recording guide\n', 'utf8');
    await writeFile(path.join(root, 'docs', 'records', 'decisions', 'new.md'), 'new record\n', 'utf8');
    git(['init', '-q', '-b', 'main']);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'Virtual Ledger Probe']);
    git(['config', 'commit.gpgsign', 'false']);
    git(['add', '-A']);
    git(['commit', '-q', '-m', 'docs: seed virtual ledger'], {
      GIT_AUTHOR_DATE: '2026-03-04T01:02:03+09:00',
      GIT_COMMITTER_DATE: '2026-03-04T01:02:03+09:00',
    });
    await writeFile(path.join(root, 'docs', 'records', 'decisions', 'new.md'), 'newer record\n', 'utf8');
    git(['add', '-A']);
    git(['commit', '-q', '-m', 'docs: update record'], {
      GIT_AUTHOR_DATE: '2026-03-08T01:02:03+09:00',
      GIT_COMMITTER_DATE: '2026-03-08T01:02:03+09:00',
    });

    const result = await scanVaultDir(path.join(root, 'docs'), {
      rootDir: root,
      check: true,
      sourceReaders: [(relativePath) => relativePath === 'docs/DECISIONS.md' ? {
        content: '# Decisions\n\nComposed.\n',
        inputs: ['docs/DECISIONS.md', 'docs/records/decisions/new.md'],
      } : null],
    });
    assert.deepEqual(Object.keys(result.content), ['DECISIONS', 'records/README']);
    assert.equal(result.content.DECISIONS, '# Decisions\n\nComposed.\n');
    assert.equal(result.manifest.docs[0].updatedAt, '2026-03-08');
    assert.deepEqual(result.publicFiles.map((file) => file.relativePath), ['DECISIONS.md', 'records/README.md']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a revision counts commits on the path and on the path it had before a move, plus pending edits', () => {
  const history = {
    commits: new Map([['docs/area/new.md', 1], ['docs/OLD.md', 4]]),
    dirty: new Set(),
  };
  assert.equal(documentRevision('docs/area/new.md', history, { 'docs/area/new.md': 'docs/OLD.md' }), 5);
  assert.equal(documentRevision('docs/area/new.md', history), 1);
  history.dirty.add('docs/area/new.md');
  assert.equal(documentRevision('docs/area/new.md', history, { 'docs/area/new.md': 'docs/OLD.md' }), 6);
  assert.equal(documentRevision('docs/NEVER.md', { commits: new Map(), dirty: new Set() }), 0);
});

test('a moved document keeps its old slug as an alias, but only toward a slug that ships', () => {
  const aliases = movedSlugAliases(
    {
      'docs/LOGO.md': 'docs/design/logo.md',
      'docs/SHOOT.md': 'docs/launch/shoot.md',
    },
    new Set(['design/logo', 'FEATURES']),
  );
  assert.deepEqual(aliases, { LOGO: 'design/logo' });
});

test('dated evidence, drafts, plans and launch copy stay in the repository but leave the app', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'docs-vault-unshipped-'));
  try {
    const docs = path.join(root, 'docs');
    for (const directory of ['archive', 'audits', 'benchmark', 'plans', 'prototypes', 'launch', 'guide/plans']) {
      await mkdir(path.join(docs, directory), { recursive: true });
      await writeFile(path.join(docs, directory, 'NOTE.md'), `# ${directory}\n`, 'utf8');
    }
    await writeFile(path.join(docs, 'GUIDE.md'), '# Guide\n', 'utf8');

    const result = await scanVaultDir(docs, { rootDir: root, check: true, publicOutDir: null });
    // Only the top-level folder name is excluded; a nested folder that happens to
    // share the name still ships.
    assert.deepEqual(Object.keys(result.content).sort(), ['GUIDE', 'guide/plans/NOTE']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

describe('sample locale overlay', () => {
  const english = (frontmatter, body) => `---\n${frontmatter}\n---\n\n${body}\n`;
  const ORDER = 'uid: 1\nslug: domains/order\nkind: domain\ntitle: Orders\ndescription: "Owns the order."';

  async function sampleWith(overlayFiles) {
    const root = await mkdtemp(path.join(os.tmpdir(), 'docs-vault-overlay-'));
    const sample = path.join(root, 'sample');
    await mkdir(path.join(sample, 'domains'), { recursive: true });
    await writeFile(path.join(sample, 'domains/order.md'), english(ORDER, '# Orders\n\nSee [[domains/payment|payment]].'), 'utf8');
    await writeFile(path.join(sample, 'domains/payment.md'), english('uid: 2\nslug: domains/payment\nkind: domain\ntitle: Payments', '# Payments'), 'utf8');
    // Only a two-letter suffix names an overlay.
    await mkdir(path.join(root, 'sample.toolong'), { recursive: true });
    for (const [relative, text] of Object.entries(overlayFiles)) {
      await mkdir(path.dirname(path.join(root, 'sample.ko', relative)), { recursive: true });
      await writeFile(path.join(root, 'sample.ko', relative), text, 'utf8');
    }
    const overlays = sampleOverlays(sample);
    const locales = overlays.map((overlay) => overlay.locale);
    const base = await scanVaultDir(sample, { rootDir: root, check: true });
    const overlayScan = await scanVaultDir(overlays[0].directory, { rootDir: root, check: true });
    const build = () => buildLocaleOverlay({
      baseManifest: base.manifest,
      overlayManifest: overlayScan.manifest,
      overlayContent: overlayScan.content,
      locale: 'ko',
    });
    return { root, locales, base, build };
  }

  it('finds the overlay beside the sample and lays its translation over the same slug', async () => {
    const { root, locales, base, build } = await sampleWith({
      'domains/order.md': english(ORDER.replace('Owns the order.', '주문을 맡습니다.'), '# 주문\n\n[[domains/payment|결제]]를 봅니다.'),
    });
    try {
      assert.deepEqual(locales, ['ko']);
      assert.deepEqual(Object.keys(base.content).sort(), ['domains/order', 'domains/payment']);
      const overlay = build();
      assert.deepEqual(overlay.docs.map((doc) => doc.slug), ['domains/order']);
      const [order] = overlay.docs;
      const englishOrder = base.manifest.docs.find((doc) => doc.slug === 'domains/order');
      assert.equal(order.description, '주문을 맡습니다.');
      assert.equal(order.path, englishOrder.path);
      assert.equal(order.updatedAt, englishOrder.updatedAt);
      assert.match(overlay.content['domains/order'], /# 주문/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('refuses a translation that changes a relation, links elsewhere, or has no English file', async () => {
    const { root, build } = await sampleWith({
      'domains/order.md': english(`${ORDER}\nrelates: [domains/payment]`, '# 주문'),
      'domains/payment.md': english('uid: 2\nslug: domains/payment\nkind: domain\ntitle: Payments', '# 결제\n\n[[domains/order|주문]]'),
      'domains/extra.md': english('uid: 3\nslug: domains/extra\nkind: domain\ntitle: Extra', '# 추가'),
    });
    try {
      assert.throws(build, (error) => {
        assert.match(error.message, /domains\/order\.md changes frontmatter `relates`/);
        assert.match(error.message, /domains\/payment\.md links other documents/);
        assert.match(error.message, /domains\/extra\.md has no English file/);
        return true;
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('reviews on the storefront overlay', () => {
  it('reads every review on a translation as the English document reads it', async () => {
    const { reviewCurrentness } = await importTypeScriptModule(new URL('../../src/entities/docs-vault/lib/review.ts', import.meta.url));
    const read = async (raw) => {
      const { frontmatter, body } = parseFrontmatter(raw);
      return reviewCurrentness(frontmatter, body);
    };
    const sample = path.join(ROOT, 'samples/storefront');
    const base = await scanVaultDir(sample, { rootDir: ROOT, check: true });
    for (const { locale, directory } of sampleOverlays(sample)) {
      const scan = await scanVaultDir(directory, { rootDir: ROOT, check: true });
      const overlay = await withCarriedReviews(buildLocaleOverlay({
        baseManifest: base.manifest, overlayManifest: scan.manifest, overlayContent: scan.content, locale,
      }), base.content);
      const verdicts = {};
      for (const doc of overlay.docs.filter((candidate) => candidate.frontmatter.reviewed_digest)) {
        verdicts[doc.slug] = await read(overlay.content[doc.slug]);
        assert.equal(verdicts[doc.slug], await read(base.content[doc.slug]), `${locale} ${doc.slug}`);
        assert.ok(overlay.content[doc.slug].includes(`reviewed_digest: ${doc.frontmatter.reviewed_digest}`));
      }
      assert.deepEqual(verdicts, { 'capabilities/cart': 'current', 'capabilities/refund': 'changed-since-review' });
    }
  });

  it('carries every document of the sample in Korean', () => {
    const sample = path.join(ROOT, 'samples/storefront');
    const files = (root) => readdirSync(root, { recursive: true }).filter((file) => file.endsWith('.md')).sort();
    assert.deepEqual(files(`${sample}.ko`), files(sample));
  });
});

/**
 * **The manifest records what the validator hears about each body — or says it did not ask.**
 *
 * The five portable meaning findings come from the app's `meaningFindings`, which this script
 * imports rather than retypes, so the static manifest and the app's own builder answer
 * with one rule. That import is optional: a checkout without the app's rules must still build a
 * manifest — recording `null` (nobody asked) rather than `[]` (asked and clean), because a later
 * reader turning the second into "this file is fine" is the whole failure this field exists to
 * prevent.
 */
test('meaning findings ride the scan: codes for a node, no key for a plain document', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'docs-vault-meaning-findings-'));
  try {
    await mkdir(path.join(root, 'docs', 'ontology', 'capabilities'), { recursive: true });
    await writeFile(
      path.join(root, 'docs', 'ontology', 'capabilities', 'pay.md'),
      ['---', 'title: Pay', 'kind: capability', '---', '# Pay', ''].join('\n'),
      'utf8',
    );
    await writeFile(path.join(root, 'docs', 'GUIDE.md'), '# Guide\n\nPlain prose.\n', 'utf8');

    const result = await scanVaultDir(path.join(root, 'docs'), {
      rootDir: root,
      check: true,
      publicOutDir: null,
      vaultSlugPrefix: 'ontology/',
    });
    const bySlug = new Map(result.manifest.docs.map((doc) => [doc.slug, doc]));
    assert.deepEqual(bySlug.get('ontology/capabilities/pay').meaningFindings, [
      'definition-missing',
      'boundary-missing',
      'boundary-missing',
      'uncertainty-missing',
    ]);
    // The vault root is `docs/ontology`, so the node is inside its kind folder and the
    // position finding stays quiet — without the prefix subtraction every sample node
    // would be accused of sitting outside its own folder.
    assert.equal(
      bySlug.get('ontology/capabilities/pay').meaningFindings.includes('slug-outside-kind-folder'),
      false,
    );
    assert.equal('meaningFindings' in bySlug.get('GUIDE'), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a checkout without the app\'s meaning rules records null, not an empty list, and says why', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'docs-vault-no-src-'));
  try {
    // This script, its `generator/` parts and the libraries it imports (the frontmatter codec is
    // the only `src/` file), without the app's meaning rules.
    await mkdir(path.join(root, 'scripts', 'lib'), { recursive: true });
    cpSync(path.join(SOURCE_ROOT, 'scripts/docs-vault/generator'), path.join(root, 'scripts/docs-vault/generator'), {
      recursive: true,
    });
    for (const relative of [
      'scripts/docs-vault/build-docs-vault.mjs',
      'src/shared/lib/vault-document/frontmatter-codec.mjs',
      'scripts/lib/import-typescript-module.mjs',
      'scripts/lib/records/record-ledgers.mjs',
      'scripts/lib/records/po-pilot-records.mjs',
      'scripts/lib/records/po-pilot.mjs',
      'scripts/lib/records/po-risk-router.mjs',
      'scripts/lib/records/decision-record-template.mjs',
    ]) {
      cpSync(path.join(SOURCE_ROOT, relative), path.join(root, relative));
    }
    await mkdir(path.join(root, 'docs', 'capabilities'), { recursive: true });
    await writeFile(
      path.join(root, 'docs', 'capabilities', 'pay.md'),
      ['---', 'title: Pay', 'kind: capability', '---', '# Pay', ''].join('\n'),
      'utf8',
    );

    const probe = [
      "const { scanVaultDir } = await import('./scripts/docs-vault/build-docs-vault.mjs');",
      "const result = await scanVaultDir(process.cwd() + '/docs', { rootDir: process.cwd(), check: true, publicOutDir: null });",
      "console.log(JSON.stringify(result.manifest.docs.map((doc) => [doc.slug, doc.meaningFindings])));",
    ].join('\n');
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    const rows = JSON.parse(run.stdout.trim().split('\n').at(-1));
    assert.deepEqual(rows, [['capabilities/pay', null]]);
    // The silence is named once, where whoever reads the build output can see it.
    assert.match(run.stderr, /src\/shared\/lib\/vault-document\/meaning-findings\.ts is not in this checkout/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});


test('generated manifests retain eligible definitions without flattening boundaries', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'definition-preview-'));
  const intro = 'Retries a failed read, but does not persist a report.';
  const cases = [
    ...definitionSectionCases.map(({ name, body, expected }) => [name, 'title: Retry\n', body, expected]),
    ['inline-pipe-qualification', 'title: Retry\n', 'Retry dispatch may write reports\nonly for `ReadRequest | WriteRequest` with explicit approval.', 'Retry dispatch may write reports only for `ReadRequest | WriteRequest` with explicit approval.'],
    ['indented-qualification', 'title: Retry\n', 'Retry dispatch may write reports\n    only with explicit approval.', 'Retry dispatch may write reports only with explicit approval.'],
    ['tabbed-qualification', 'title: Retry\n', 'Retry dispatch may write reports\n\tonly with explicit approval.', 'Retry dispatch may write reports only with explicit approval.'],
    ['intro', 'title: Retry\n', intro + '\n\n## Excludes\nPersisting a report.', intro],
    ['title', 'title: Retry\n', '# Retry\n\n' + intro, intro],
    ['display', 'title: Retry\ndisplay_ko: 재시도\n', '# 재시도\n\n다시 읽지만\n보고서를 저장하지 않는다.', '다시 읽지만 보고서를 저장하지 않는다.'],
    ['misleading', 'title: Retry\n', '# Excludes\nPersisting a report.', undefined],
    ['inferred-title', '', '# Excludes\nPersisting a report.', undefined],
    ['section', 'title: Retry\n', '## Excludes\nPersisting a report.', undefined],
    ['list', 'title: Retry\n', '- Persisting a report.', undefined],
    ['long', 'title: Retry\n', 'A retry is allowed. '.repeat(20) + 'But this is uncertain.', 'A retry is allowed. '.repeat(20) + 'But this is uncertain.'],
  ];
  try {
    await mkdir(path.join(root, 'docs'));
    for (const [name, metadata, body] of cases) await writeFile(path.join(root, 'docs', `${name}.md`), `---\nkind: capability\n${metadata}---\n${body}`);
    const { manifest, content } = await scanVaultDir(path.join(root, 'docs'), { rootDir: root, check: true, publicOutDir: null });
    for (const [name, , , expected] of cases) assert.equal(manifest.docs.find(doc => doc.slug === name).definitionPreview, expected, name);
    assert.match(manifest.docs.find(doc => doc.slug === 'intro').excerpt, /Persisting a report/);
    assert.match(content.intro, /## Excludes\nPersisting a report/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

describe('frontmatter relation backlinks', () => {
  const doc = (slug, frontmatter = {}) => ({ slug, frontmatter });

  it('resolves a reference by full slug or by the one slug with that tail', () => {
    const map = new Map();
    addFrontmatterRelationBacklinks(
      [
        doc('capabilities/pay'),
        doc('domains/billing', { capabilities: ['capabilities/pay.md'], domain: 'checkout' }),
        doc('checkout'),
      ],
      map,
    );
    assert.deepEqual(map.get('capabilities/pay'), [
      { fromSlug: 'domains/billing', context: 'frontmatter · **[capabilities/pay.md]**', linkText: 'capabilities/pay.md' },
    ]);
    assert.equal(map.get('checkout')[0].fromSlug, 'domains/billing');
  });

  it('skips an ambiguous tail, a self reference and a repeated target', () => {
    const map = new Map();
    addFrontmatterRelationBacklinks(
      [
        doc('a/shared'),
        doc('b/shared'),
        doc('capabilities/pay', {
          relates: ['shared', 'capabilities/pay', 'capabilities/pay', 'domains/x'],
          contains: 'domains/x',
        }),
        doc('domains/x'),
      ],
      map,
    );
    assert.equal(map.has('a/shared'), false);
    assert.equal(map.has('b/shared'), false);
    assert.equal(map.has('capabilities/pay'), false);
    assert.equal(map.get('domains/x').length, 1);
  });

  it('keeps each source once with its first context, sorted by source', () => {
    const grouped = groupBacklinksBySource(
      new Map([
        [
          'target',
          [
            { fromSlug: 'b', context: 'first from b', linkText: 'x' },
            { fromSlug: 'a', context: 'only from a', linkText: 'x' },
            { fromSlug: 'b', context: 'second from b', linkText: 'x' },
          ],
        ],
      ]),
    );
    assert.deepEqual(
      grouped.target.map((entry) => [entry.fromSlug, entry.context]),
      [
        ['a', 'only from a'],
        ['b', 'first from b'],
      ],
    );
  });
});

describe('generated output freshness', () => {
  it('reports a missing file, a stale one and a current one', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'docs-vault-fresh-'));
    try {
      const file = path.join(directory, 'out.json');
      const shown = path.relative(ROOT, file);
      assert.equal(await jsonOutputIssue(file, { a: 1 }), `missing ${shown}`);
      await writeFile(file, JSON.stringify({ a: 1 }, null, 2), 'utf8');
      assert.equal(await jsonOutputIssue(file, { a: 1 }), null);
      assert.equal(await jsonOutputIssue(file, { a: 2 }), `stale ${shown}`);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('ignores day stamps and revisions only through the normalizer it is given', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'docs-vault-fresh-'));
    try {
      const file = path.join(directory, 'manifest.json');
      const onDisk = { generatedAt: '2026-01-01', docs: [{ slug: 'a', updatedAt: '2026-01-01', revision: 1 }] };
      const rebuilt = { generatedAt: '2026-02-02', docs: [{ slug: 'a', updatedAt: '2026-02-02', revision: 2 }] };
      await writeFile(file, JSON.stringify(onDisk, null, 2), 'utf8');
      assert.equal(await jsonOutputIssue(file, rebuilt, comparableManifest), null);
      assert.match(await jsonOutputIssue(file, rebuilt), /^stale /);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

test('a generated excerpt never ends on half an emoji', async () => {
  const { buildExcerpt } = await import('./generator/markdown-fields.mjs');
  assert.equal(buildExcerpt(`${'注'.repeat(319)}😀 more`), '注'.repeat(319));
});

test('a generated excerpt keeps names whole while dropping emphasis', async () => {
  const { buildExcerpt } = await import('./generator/markdown-fields.mjs');
  for (const [body, expected] of excerptMarkCases) assert.equal(buildExcerpt(body), expected);
});
