import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VaultDoc } from '@/entities/docs-vault';
import type { Project } from '@/entities/project';
import type { KnowledgeGraphNode, KnowledgeProjectInsight } from '@/entities/knowledge-graph';

import { installInvoke as installInvokeCalls, resetTauriApiMock } from '../../../../tests/helpers/tauri-invoke-calls';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

import { encodeOpenVaultSnapshot } from '@/shared/lib/open-vault/encode-snapshot';
import { askOnSnapshot } from '@/shared/lib/open-vault/ask-on-snapshot';
import type { SearchReply, SearchRequest } from '@/shared/lib/open-vault/open-vault-protocol';
import { searchOpenVault } from '@/shared/lib/open-vault/tauri-open-vault';

import { graphSnapshotOf, openVaultRevisionOf, resendOpenVaultSnapshot, type OpenVaultRevision } from './open-vault-revision';

afterEach(() => resetTauriApiMock(tauriApiMock));

function node(input: Partial<KnowledgeGraphNode> & { id: string; title: string; kind: string }): KnowledgeGraphNode {
  return { projectIds: [], evidenceIds: [], lastApprovedAt: new Date(0), lastApprovedBy: 'test', ...input };
}

function doc(slug: string, title: string, frontmatter: Record<string, unknown> = {}): VaultDoc {
  return { slug, path: `${slug}.md`, title, tags: [], frontmatter, updatedAt: '', linksOut: [] };
}

const insightOf = (nodes: KnowledgeGraphNode[]): KnowledgeProjectInsight => ({ nodes, edges: [] });

describe('graphSnapshotOf', () => {
  it('lists the title first, then the display and locale names, and keeps kind unknown its own', () => {
    const snapshot = graphSnapshotOf(
      insightOf([
        node({ id: 'project:shop', title: 'Shop', kind: 'project' }),
        node({
          id: 'capability:order',
          title: 'Order',
          kind: 'capability',
          display: 'Orders',
          displayLocales: { ko: '주문', en: 'Order' },
          summary: 'Takes orders',
          projectIds: ['shop'],
        }),
        node({ id: 'concept:x', title: 'X', kind: 'concept' }),
        node({ id: 'unknown:settlement', title: 'Settlement', kind: 'unknown' }),
      ]),
      [doc('notes/order', 'Order notes', { display_ko: ' 주문 메모 ', display_en: 'Order notes', kind: 'note' }), doc('shop', 'Shop', { kind: 'domain' })],
      [],
    );
    expect(snapshot.nodeNames[1]).toEqual(['Order', 'Orders', '주문', 'Order']);
    expect(snapshot.nodeKinds).toEqual(['project', 'capability', 'other', 'unknown']);
    expect(snapshot.nodeSummaries).toEqual(['', 'Takes orders', '', '']);
    expect(snapshot.projectIds).toEqual(['shop']);
    expect(snapshot.nodeProjects).toEqual([[], [0], [], []]);
    expect([snapshot.documentSlugs, snapshot.documentPaths]).toEqual([['notes/order', 'shop'], ['notes/order.md', 'shop.md']]);
    expect(snapshot.documentNames).toEqual([['Order notes', '주문 메모', 'Order notes'], ['Shop']]);
    expect(snapshot.documentKinds).toEqual(['other', 'domain']);
  });
});

interface SearchParityFixture {
  concepts: Array<Omit<KnowledgeGraphNode, 'evidenceIds' | 'lastApprovedAt' | 'lastApprovedBy'>>;
  documents: Array<Pick<VaultDoc, 'slug' | 'path' | 'title' | 'frontmatter'>>;
  projects: Array<{ slug: string; name: string; nameEn?: string; displayNames?: Record<string, string>; tags: string[]; stack: string[]; updatedAt: number; isHub?: boolean }>;
  bytesHex?: string;
}

const PARITY_FIXTURE = new URL('../../../shared/lib/open-vault/search-parity-fixture.json', import.meta.url);
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
/** The fixture is ASCII: every other character as a `\u` escape, as its writer wrote it. */
const asciiJson = (value: unknown) =>
  JSON.stringify(value).replace(/[\u0080-￿]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`);

describe('the snapshot search-parity-fixture.json holds', () => {
  /**
   * `src-tauri/src/open_vault/search_tests.rs` asks Rust every captured question over these bytes.
   * After a format change, `OPEN_VAULT_WRITE_FIXTURE=1` writes them anew.
   */
  it('is the snapshot the app makes of its concepts, documents and projects', () => {
    const fixture = JSON.parse(readFileSync(PARITY_FIXTURE, 'utf8')) as SearchParityFixture;
    const nodes = fixture.concepts.map((concept) => node(concept));
    const documents = fixture.documents.map((entry) => ({ ...doc(entry.slug, entry.title, entry.frontmatter), path: entry.path }));
    const projects = fixture.projects.map((entry) => ({ ...entry, updatedAt: new Date(entry.updatedAt) }) as unknown as Project);
    const bytesHex = hex(encodeOpenVaultSnapshot(0, graphSnapshotOf(insightOf(nodes), documents, projects)));
    if (process.env.OPEN_VAULT_WRITE_FIXTURE) writeFileSync(PARITY_FIXTURE, `${asciiJson({ ...fixture, bytesHex })}\n`);
    expect(bytesHex).toBe(fixture.bytesHex);
  });
});

describe('openVaultRevisionOf', () => {
  const insight = insightOf([node({ id: 'capability:order', title: 'Order', kind: 'capability' })]);
  const documents = [doc('notes/order', 'Order notes')];
  const reply: SearchReply = {
    stamp: { openId: 4, revision: 1, request: 1 },
    rows: [{ node: 0, score: 7, matched: { field: 'name', text: 'Order' } }],
    total: 1,
    totalByKind: { capability: 1 },
  };

  it('tells a refusal apart and sends once more for any number of presses on it', async () => {
    let refuse = true;
    const calls = installInvokeCalls(tauriApiMock, ({ command }) => {
      if (command === 'open_vault_snapshot') {
        if (refuse) throw 'snapshot-malformed';
        return { openId: 4, revision: 1 };
      }
      return reply;
    });

    const refused = openVaultRevisionOf(insight, documents, 'folder-a');
    expect(await refused).toEqual({ status: 'refused', code: 'snapshot-malformed' });
    expect(openVaultRevisionOf(insight, documents, 'folder-a')).toBe(refused);

    refuse = false;
    const resent = resendOpenVaultSnapshot(insight, documents, 'folder-a', refused);
    expect(resendOpenVaultSnapshot(insight, documents, 'folder-a', refused)).toBe(resent);
    const outcome = await resent;
    expect(calls.filter((call) => call.command === 'open_vault_snapshot')).toHaveLength(2);
    if (outcome.status !== 'acknowledged') throw new Error('the re-sent snapshot was not acknowledged');
    expect(outcome.revision.documents).toBe(documents);

    const { identity, nodes } = outcome.revision;
    const answer = await searchOpenVault({
      stamp: { ...identity, request: 1 },
      query: 'order',
      kinds: [],
      projectIds: [],
      limit: 20,
    });
    expect(answer.rows.map((row) => nodes[row.node]?.title)).toEqual(['Order']);
  });

  it('answers no-runtime outside the app', async () => {
    const outside = insightOf([node({ id: 'domain:a', title: 'A', kind: 'domain' })]);
    expect(await openVaultRevisionOf(outside, [], 'folder-b')).toEqual({ status: 'refused', code: 'no-runtime' });
  });

  /** A window whose Rust side keeps one revision, as `open_vault/mod.rs` does. */
  function installWindow() {
    const window = { openId: 0, revision: 0, sends: 0 };
    installInvokeCalls(tauriApiMock, ({ command, args }) => {
      if (command === 'open_vault_snapshot') {
        const body = args as unknown as Uint8Array;
        const openId = new DataView(body.buffer, body.byteOffset).getUint32(1, true);
        window.sends += 1;
        if (openId === 0) Object.assign(window, { openId: 40 + window.sends, revision: 1 });
        else if (openId !== window.openId) throw 'stale-open';
        else window.revision += 1;
        return { openId: window.openId, revision: window.revision };
      }
      const { stamp } = (args as { request: SearchRequest }).request;
      if (stamp.revision !== window.revision) throw 'stale-revision';
      return { ...reply, stamp };
    });
    return window;
  }

  const ask = (revision: OpenVaultRevision) =>
    askOnSnapshot(revision, (identity) =>
      searchOpenVault({ stamp: { ...identity, request: 1 }, query: 'order', kinds: [], projectIds: [], limit: 20 }),
    );
  const acknowledged = async (asked: ReturnType<typeof openVaultRevisionOf>) => {
    const outcome = await asked;
    if (outcome.status !== 'acknowledged') throw new Error(`refused: ${outcome.code}`);
    return outcome.revision;
  };

  it('sends an insight again when the page comes back to it, and answers on that send', async () => {
    const window = installWindow();
    const english = insightOf([...insight.nodes]);
    const korean = insightOf([...insight.nodes]);
    await openVaultRevisionOf(english, documents, 'folder-c');
    expect(openVaultRevisionOf(english, documents, 'folder-c')).toBe(openVaultRevisionOf(english, documents, 'folder-c'));
    expect(window.sends).toBe(1);
    await openVaultRevisionOf(korean, documents, 'folder-c');

    const back = await acknowledged(openVaultRevisionOf(english, documents, 'folder-c'));

    expect(window.sends).toBe(3);
    expect(back.identity.revision).toBe(3);
    expect((await ask(back)).total).toBe(1);
  });

  it('sends a snapshot Rust has moved past once more for every request refused together', async () => {
    const window = installWindow();
    const revision = await acknowledged(openVaultRevisionOf(insightOf([...insight.nodes]), documents, 'folder-d'));
    window.revision += 7;

    const answers = await Promise.all([ask(revision), ask(revision)]);

    expect(answers.map((answer) => answer.stamp.revision)).toEqual([9, 9]);
    expect(window.sends).toBe(2);
    expect((await ask(revision)).stamp.revision).toBe(9);
    expect(window.sends).toBe(2);
  });

  it('repeats a request once, and sends nothing for a snapshot the page has left', async () => {
    const window = installWindow();
    const left = await acknowledged(openVaultRevisionOf(insightOf([...insight.nodes]), documents, 'folder-e'));
    const held = await acknowledged(openVaultRevisionOf(insightOf([...insight.nodes]), documents, 'folder-e'));
    await expect(ask(left)).rejects.toBe('stale-revision');
    expect(window.sends).toBe(2);

    const refusing = vi.fn(async () => Promise.reject('stale-revision'));
    await expect(askOnSnapshot(held, refusing)).rejects.toBe('stale-revision');
    expect(refusing).toHaveBeenCalledTimes(2);
    expect(window.sends).toBe(3);
  });

  it('carries the projects of the documents, which a ranking answers by position', async () => {
    installWindow();
    const folder = [doc('notes/order', 'Order notes'), doc('projects/shop', 'Shop'), doc('ledger', 'Ledger', { kind: 'project', isHub: true })];
    const revision = await acknowledged(openVaultRevisionOf(insightOf([]), folder, 'folder-f'));
    expect(revision.projects.map(({ slug, isHub }) => [slug, isHub])).toEqual([['shop', undefined], ['ledger', true]]);
  });
});
