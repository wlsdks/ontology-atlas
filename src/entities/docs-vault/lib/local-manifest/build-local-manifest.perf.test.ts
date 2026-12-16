import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';
import { MemoryVault } from '../../../../../tests/helpers/memory-vault';
import type { VaultDoc } from '../../model/vault-manifest';
import { deriveOntologyFromVault } from '../derive-ontology-from-vault';
import { applyVaultChanges, type LocalVaultSnapshot } from './apply-vault-changes';
import type { BuiltVaultEntry } from './md-entry';
import {
  buildLocalManifestWithEntries,
  computeLocalVaultFingerprint,
  rebuildLocalManifestIncremental,
} from './build-local-manifest';
import { buildLocalManifest } from './build-local-manifest.fixture';

const FILE_COUNT = 200;

/** Body reads through the handles below: fingerprinting reads modified times, never a body. */
const bodyReads = { count: 0 };

function makeFileHandle(name: string, mtime: number): FileSystemFileHandle {
  // Average-length bodies.
  const body = [
    '---',
    `title: ${name}`,
    `tags: [perf, sample]`,
    '---',
    '',
    `# ${name}`,
    '',
    `이 문서는 perf test 의 ${name}. 본문 한 줄 두 줄 세 줄.`,
    `[[other-${name}]] 같은 wikilink 도 포함.`,
    '',
    `> 인용도 한 줄. ${name}`,
  ].join('\n');
  return {
    kind: 'file',
    name,
    getFile: async () =>
      ({
        text: async () => {
          bodyReads.count += 1;
          return body;
        },
        lastModified: mtime,
      }) as unknown as File,
  } as unknown as FileSystemFileHandle;
}

function makeLargeRoot(count: number): FileSystemDirectoryHandle {
  return {
    kind: 'directory',
    name: 'PerfVault',
    entries: async function* () {
      for (let i = 0; i < count; i += 1) {
        const name = `doc-${String(i).padStart(4, '0')}.md`;
        yield [name, makeFileHandle(name, 1700000000000 + i)] as const;
      }
    },
  } as unknown as FileSystemDirectoryHandle;
}

describe('large vault fingerprint', () => {
  it(`${FILE_COUNT} files: the fingerprint reads no body the build reads`, async () => {
    const root = makeLargeRoot(FILE_COUNT);

    bodyReads.count = 0;
    const built = await buildLocalManifest(root);
    const buildReads = bodyReads.count;

    bodyReads.count = 0;
    const fp = await computeLocalVaultFingerprint(root);

    expect(built.manifest.docs.length).toBe(FILE_COUNT);
    expect(fp).toBe(built.fingerprint);
    expect(buildReads).toBe(FILE_COUNT);
    expect(bodyReads.count).toBe(0);
  });
});

/** Reads waiting at once in `makeFlatRoot`'s handles, and the most at any moment. */
const inFlight = { now: 0, most: 0 };

/** A flat folder handle; `read` builds each body on demand so the handle holds no text. */
function makeFlatRoot(
  count: number,
  read: (i: number) => string,
  wait?: () => Promise<void>,
): FileSystemDirectoryHandle {
  return {
    kind: 'directory',
    name: 'FlatVault',
    entries: async function* () {
      for (let i = 0; i < count; i += 1) {
        const name = `n-${i}.md`;
        yield [
          name,
          {
            kind: 'file',
            name,
            getFile: async () => {
              if (wait) {
                inFlight.now += 1;
                inFlight.most = Math.max(inFlight.most, inFlight.now);
                await wait();
                inFlight.now -= 1;
              }
              return {
                text: async () => read(i),
                lastModified: 1_700_000_000_000 + i,
              } as unknown as File;
            },
          },
        ] as const;
      }
    },
  } as unknown as FileSystemDirectoryHandle;
}

describe('manifest build at scale', () => {
  it('keeps many reads waiting at once through a pool, and one at a time when asked', async () => {
    const count = 400;
    // Each read yields once, standing in for one bridge or FSA round trip.
    const wait = () => Promise.resolve();
    const read = (i: number) => `---\ntitle: N ${i}\n---\n\n# N ${i}\n`;
    const mostInFlight = async (concurrency?: number) => {
      inFlight.most = 0;
      const built = await buildLocalManifest(makeFlatRoot(count, read, wait), concurrency);
      return { docs: built.manifest.docs, most: inFlight.most };
    };

    const serial = await mostInFlight(1);
    const pooled = await mostInFlight();

    expect(pooled.docs).toEqual(serial.docs);
    expect(serial.most).toBe(1);
    expect(pooled.most).toBeGreaterThanOrEqual(4);
  });

  it('does not keep whole file texts alive through the kept fields', async () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    const count = 400;
    const shortPad = 1024;
    const longPad = 16 * 1024;
    /* Every kept field is cut from the text: a Hangul title, display name, link text with context,
     * and the excerpt. The pad is one body line past the excerpt and adds no heading or link. */
    const read = (pad: number) => (i: number) =>
      [
        '---',
        `title: 문서 제목 번호 ${i} 입니다`,
        `created_by: 작성자 이름 ${i} 입니다`,
        `display_ko: 표시 이름 번호 ${i} 입니다`,
        '---',
        '',
        `# 문서 제목 번호 ${i} 입니다`,
        '',
        `첫 문단이 [[other-${i}|다른 문서 ${i} 로 가는 링크]] 를 담고 있습니다.`,
        '',
        `x${String(i).padStart(6, '0')}${'.'.repeat(pad)}`,
      ].join('\n');

    const heldBytes = async (pad: number) => {
      gc();
      const before = process.memoryUsage().heapUsed;
      const built = await buildLocalManifest(makeFlatRoot(count, read(pad)));
      expect(built.manifest.docs.length).toBe(count);
      for (const doc of built.manifest.docs) {
        const i = Number(doc.slug.replace('n-', ''));
        expect(doc.definitionPreview).toBe(`첫 문단이 [[other-${i}|다른 문서 ${i} 로 가는 링크]] 를 담고 있습니다.`);
      }
      gc();
      const after = process.memoryUsage().heapUsed;
      return after - before;
    };

    // measurement window: the heap after a forced collection, holding only each build's manifest.
    await heldBytes(shortPad);
    const shortHeld = await heldBytes(shortPad);
    const longHeld = await heldBytes(longPad);
    const extraBodyBytes = count * (longPad - shortPad);
    console.log(
      `[perf] retention — 1 KB bodies: ${(shortHeld / 1e6).toFixed(2)} MB, 16 KB bodies: ${(longHeld / 1e6).toFixed(2)} MB, extra body bytes: ${(extraBodyBytes / 1e6).toFixed(2)} MB`,
    );
    expect(longHeld - shortHeld).toBeLessThan(extraBodyBytes / 10);
  });
});

/** Kind, relations and body links like a constructed ontology; 50,000 Markdown files. */
function ontologyVault(total: number, notesPerFolder = 1000): MemoryVault {
  const vault = new MemoryVault();
  const body = (title: string, link: string) =>
    [`# ${title}`, '', `${title} 는 이 저장소에서 한 가지 역할을 맡는다. [[${link}]] 를 참고한다.`, '', '## Includes', '- 하나', '', '## Uncertainty', '- 읽지 않은 곳이 있다.'].join('\n');
  const doc = (path: string, frontmatter: string[], title: string, link: string) =>
    vault.write(path, ['---', ...frontmatter, `title: ${title}`, '---', body(title, link)].join('\n'));
  const domains = 50;
  const capabilities = 2000;
  const elements = 30_000;
  doc('projects/app.md', ['kind: project'], 'App', 'domains/d0');
  for (let d = 0; d < domains; d += 1) doc(`domains/d${d}.md`, ['kind: domain'], `Domain ${d}`, `capabilities/c${d}`);
  for (let c = 0; c < capabilities; c += 1) {
    doc(`capabilities/c${c}.md`, ['kind: capability', `domain: d${c % domains}`, `dependencies: [capabilities/c${(c + 1) % capabilities}]`], `Capability ${c}`, `elements/e${c * 15}`);
  }
  for (let e = 0; e < elements; e += 1) {
    const owner = `capabilities/c${Math.floor(e / 15) % capabilities}`;
    doc(`elements/e${e}.md`, ['kind: element', `domain: d${e % domains}`, `capabilities: [${owner}]`], `Element ${e}`, owner);
  }
  for (let n = 0; n < total - 1 - domains - capabilities - elements; n += 1) {
    doc(`documents/n${Math.floor(n / notesPerFolder)}/n${n}.md`, ['kind: document', `tags: [note, t${n % 20}]`, `describes: [capabilities/c${n % capabilities}]`], `Note ${n}`, `elements/e${n % elements}`);
  }
  return vault;
}

/** Field reads of the snapshot's entries, the work a change multiplies when it rescans the vault. */
const entryReads = { count: 0 };

/** `snapshot` with every entry counting its field reads; the first delta over it indexes it once. */
function countedSnapshot(snapshot: LocalVaultSnapshot): LocalVaultSnapshot {
  const counted = (entry: BuiltVaultEntry) => new Proxy(entry, {
    get(target, key, receiver) {
      entryReads.count += 1;
      return Reflect.get(target, key, receiver);
    },
  });
  return { ...snapshot, entries: snapshot.entries.map(counted) };
}

/** Field reads of the documents, the work a derive multiplies when it re-derives the whole vault per edit. */
const docReads = { count: 0 };

/** `snapshot` with every document counting its field reads, one proxy shared by its entry and the manifest. */
function countedDocs(snapshot: LocalVaultSnapshot): LocalVaultSnapshot {
  const proxies = new Map<VaultDoc, VaultDoc>();
  const counted = (doc: VaultDoc) => {
    let proxy = proxies.get(doc);
    if (!proxy) {
      proxy = new Proxy(doc, {
        get(target, key, receiver) {
          docReads.count += 1;
          return Reflect.get(target, key, receiver);
        },
      });
      proxies.set(doc, proxy);
    }
    return proxy;
  };
  const { build } = snapshot;
  return {
    entries: snapshot.entries.map((entry) => (entry.doc ? { ...entry, doc: counted(entry.doc) } : entry)),
    build: { ...build, manifest: { ...build.manifest, docs: build.manifest.docs.map(counted) } },
  };
}

const bodyReadsOf = (vault: MemoryVault) => [...vault.bodyReads.values()].reduce((sum, reads) => sum + reads, 0);

describe('one changed file in a 50,000-file vault', () => {
  it('reads only the changed body, a bounded number of entries and a bounded number of documents to re-derive', async () => {
    const vault = ontologyVault(50_000);
    const first = countedDocs(await buildLocalManifestWithEntries(vault.root()));
    deriveOntologyFromVault(first.build.manifest);
    const edit = (round: number) => {
      const path = round % 2 ? 'elements/e123.md' : 'documents/n3/n3456.md';
      vault.write(path, `${vault.read(path)!.text}\n\nEdited in round ${round}.`);
      return path;
    };

    // The first delta indexes the snapshot once; the later ones read only what changed.
    let snapshot = countedSnapshot(first);
    const entries: number[] = [];
    const bodies: number[] = [];
    const derived: number[] = [];
    for (let round = 0; round < 7; round += 1) {
      const path = edit(round);
      entryReads.count = 0;
      const bodiesBefore = bodyReadsOf(vault);
      const result = await applyVaultChanges(vault.root(), snapshot, [vault.change(path)]);
      if (result.kind !== 'applied') throw new Error(`expected a delta, got ${result.kind}`);
      snapshot = result.snapshot;
      entries.push(entryReads.count);
      bodies.push(bodyReadsOf(vault) - bodiesBefore);
      docReads.count = 0;
      deriveOntologyFromVault(snapshot.build.manifest);
      derived.push(docReads.count);
    }
    console.log(`[perf] 50,000 files, one edit — entry reads per delta: ${entries.join(', ')}; document reads per derive: ${derived.join(', ')}`);
    expect(snapshot.build.manifest.docs).toHaveLength(50_000);
    expect(bodies).toEqual([1, 1, 1, 1, 1, 1, 1]);
    // Measured 2026-11-30: 250,022 reads indexing the snapshot, then 22 and 2 a delta; a rescan per edit reads 50,000 or more.
    expect(Math.max(...entries.slice(1)), entries.join(', ')).toBeLessThanOrEqual(50);
    // Measured 2026-11-30: 2 reads of the unchanged documents a derive, then none; re-deriving the vault reads every one.
    expect(Math.max(...derived), derived.join(', ')).toBeLessThanOrEqual(50);
  });
});

/** Entry reads and body reads of one burst, checked against the walk the focus check runs. */
async function burstReads(vault: MemoryVault, first: LocalVaultSnapshot, paths: readonly string[]) {
  const changes = paths.map((path) => vault.change(path));
  const walked = await rebuildLocalManifestIncremental(vault.root(), first.entries);
  const snapshot = countedSnapshot(first);
  entryReads.count = 0;
  const bodiesBefore = bodyReadsOf(vault);
  const result = await applyVaultChanges(vault.root(), snapshot, changes);
  const reads = { entries: entryReads.count, bodies: bodyReadsOf(vault) - bodiesBefore };
  const next = result.kind === 'applied' ? result.snapshot : result.kind === 'rescan' ? await rebuildLocalManifestIncremental(vault.root(), first.entries) : first;
  expect(next.build.fingerprint).toBe(walked.build.fingerprint);
  return { ...reads, kind: result.kind, entryCount: first.entries.length };
}

/*
 * A burst never rescans the vault once per change, as the per-ref tail loop once did (1.5 s for 500
 * creates, 14.7 s for 5,000, 38.7 s for 2,000 removed folders, 2026-11-19): the delta indexes the
 * snapshot and checks the moved tails in a bounded number of passes over its entries.
 */
describe('a burst of changes in a 50,000-file vault, as a branch checkout makes', () => {
  it.each([500, 5_000])('applies %i created documents in a bounded number of passes over the entries', async (count) => {
    const vault = ontologyVault(50_000);
    const first = await buildLocalManifestWithEntries(vault.root());
    const paths: string[] = [];
    for (let at = 0; at < count; at += 1) {
      // Each new tail is one other documents' refs may now resolve to.
      const path = `branch/f${Math.floor(at / 100)}/c${50_000 + at}.md`;
      vault.write(path, `---\nkind: element\ntitle: New ${at}\ndomain: d${at % 50}\ncapabilities: [c${at % 2000}]\n---\n# New ${at}\n\n[[e${at}]]`);
      paths.push(path);
    }
    const { entries, bodies, kind, entryCount } = await burstReads(vault, first, paths);
    console.log(`[perf] 50,000 files, ${count} created — ${entries} entry reads, ${bodies} bodies read (${kind})`);
    expect(kind).toBe('applied');
    expect(bodies).toBe(count);
    // Measured 2026-11-30: 450,000 entry reads for 500 and for 5,000, nine an entry; a pass per created tail reads 25 million.
    expect(entries).toBeLessThanOrEqual(20 * entryCount);
  });

  it('applies 2,000 removed folders in a bounded number of passes over the entries', async () => {
    const vault = ontologyVault(50_000, 5);
    const first = await buildLocalManifestWithEntries(vault.root());
    const paths: string[] = [];
    for (let at = 0; at < 2_000; at += 1) {
      vault.removeDir(`documents/n${at}`);
      paths.push(`documents/n${at}`);
    }
    const { entries, bodies, kind, entryCount } = await burstReads(vault, first, paths);
    console.log(`[perf] 50,000 files, 2,000 folders removed — ${entries} entry reads, ${bodies} bodies read (${kind})`);
    expect(kind).toBe('applied');
    expect(bodies).toBe(0);
    // Measured 2026-11-30: 630,000 entry reads, under thirteen an entry; a pass per removed folder reads 100 million.
    expect(entries).toBeLessThanOrEqual(20 * entryCount);
  });
});
