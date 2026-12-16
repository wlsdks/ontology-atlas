import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VaultDoc } from '@/entities/docs-vault';
import type { Project } from '@/entities/project';
import type { KnowledgeGraphNode, KnowledgeProjectInsight } from '@/entities/knowledge-graph';

import { answerNameSearch, type NameSearchQuestion } from '../../../../scripts/design/look/search-program.mjs';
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
import { SNAPSHOT_CHANGE_VERSION, type SearchReply, type SearchRequest } from '@/shared/lib/open-vault/open-vault-protocol';
import { searchOpenVault } from '@/shared/lib/open-vault/tauri-open-vault';

import { graphSnapshotOf } from './open-vault-snapshot';
import { openVaultRevisionOf, resendOpenVaultSnapshot, type OpenVaultRevision } from './open-vault-revision';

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
    const snapshot = graphSnapshotOf({
      nodes: [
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
      ],
      documents: [doc('notes/order', 'Order notes', { display_ko: ' 주문 메모 ', display_en: 'Order notes', kind: 'note' }), doc('shop', 'Shop', { kind: 'domain' })],
      projects: [],
    });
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
    const bytesHex = hex(encodeOpenVaultSnapshot(0, graphSnapshotOf({ nodes, documents, projects })));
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
    const window = { openId: 0, revision: 0, sends: 0, kinds: [] as string[], bytes: [] as number[], refuseChanges: '' };
    installInvokeCalls(tauriApiMock, ({ command, args }) => {
      if (command === 'open_vault_snapshot') {
        const body = args as unknown as Uint8Array;
        const head = new DataView(body.buffer, body.byteOffset);
        const openId = head.getUint32(1, true);
        const isChange = body[0] === SNAPSHOT_CHANGE_VERSION;
        window.sends += 1;
        window.kinds.push(isChange ? 'change' : 'whole');
        window.bytes.push(body.length);
        if (isChange && window.refuseChanges) throw window.refuseChanges;
        if (isChange && openId === window.openId && head.getUint32(5, true) !== window.revision) throw 'stale-revision';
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
    const korean = insightOf([node({ id: 'capability:order', title: '주문', kind: 'capability' })]);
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
    const before = insightOf([node({ id: 'capability:order', title: 'Orders', kind: 'capability' })]);
    const left = await acknowledged(openVaultRevisionOf(before, documents, 'folder-e'));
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

  /** Enough concepts that one of them is a small share. */
  const many = (count = 40) =>
    Array.from({ length: count }, (_, at) => node({ id: `element:${at}`, title: `Ledger ${at}`, kind: 'element', summary: 'Holds settlements. '.repeat(8) }));
  const renamed = (nodes: KnowledgeGraphNode[], at: number, title: string) =>
    nodes.map((one, position) => (position === at ? { ...one, title } : one));

  it('sends a save as what it changed, and nothing at all for equal content', async () => {
    const window = installWindow();
    const nodes = many();
    const first = await acknowledged(openVaultRevisionOf(insightOf(nodes), documents, 'folder-g'));
    const second = await acknowledged(openVaultRevisionOf(insightOf(renamed(nodes, 7, 'Journal')), documents, 'folder-g'));
    const again = insightOf(renamed(nodes, 7, 'Journal').map((one) => ({ ...one })));
    const third = await acknowledged(openVaultRevisionOf(again, documents.map((one) => ({ ...one })), 'folder-g'));

    expect(window.kinds).toEqual(['whole', 'change']);
    expect(window.bytes[1]).toBeLessThan(300);
    expect([first, second, third].map((revision) => revision.identity.revision)).toEqual([1, 2, 2]);
    expect(third.nodes).toBe(again.nodes);
    expect((await ask(third)).total).toBe(1);
  });

  it.each(['stale-revision', 'stale-open', 'snapshot-malformed', 'search-failed'])('sends the folder whole once when its change is refused as %s', async (code) => {
    const window = installWindow();
    const nodes = many();
    await openVaultRevisionOf(insightOf(nodes), documents, `folder-h-${code}`);
    window.refuseChanges = code;
    const next = await acknowledged(openVaultRevisionOf(insightOf(renamed(nodes, 3, 'Journal')), documents, `folder-h-${code}`));
    expect(window.kinds).toEqual(['whole', 'change', 'whole']);
    expect((await ask(next)).stamp.revision).toBe(window.revision);
  });

  it('opens the folder anew when Rust forgot it', async () => {
    const window = installWindow();
    const nodes = many();
    await openVaultRevisionOf(insightOf(nodes), documents, 'folder-n');
    window.openId += 1;
    const next = await acknowledged(openVaultRevisionOf(insightOf(renamed(nodes, 3, 'Journal')), documents, 'folder-n'));
    expect(window.kinds).toEqual(['whole', 'change', 'whole']);
    expect(next.identity).toEqual({ openId: window.openId, revision: 1 });
  });

  it('stops at the second refusal of one save, and sends the next one whole', async () => {
    const window = installWindow();
    const nodes = many();
    await openVaultRevisionOf(insightOf(nodes), documents, 'folder-i');
    tauriApiMock.invoke.mockImplementation(async (_command: string, body: Uint8Array) => {
      window.kinds.push(body[0] === SNAPSHOT_CHANGE_VERSION ? 'change' : 'whole');
      throw 'snapshot-malformed';
    });
    window.kinds = [];
    expect(await openVaultRevisionOf(insightOf(renamed(nodes, 4, 'Journal')), documents, 'folder-i')).toEqual({ status: 'refused', code: 'snapshot-malformed' });
    expect(window.kinds).toEqual(['change', 'whole']);
    expect(await openVaultRevisionOf(insightOf(renamed(nodes, 5, 'Journal')), documents, 'folder-i')).toHaveProperty('status', 'refused');
    expect(window.kinds).toEqual(['change', 'whole', 'whole']);
  });

  it('sends the folder whole when many rows changed, when it is another folder, and once the changes cost as much', async () => {
    const window = installWindow();
    let nodes = many();
    await openVaultRevisionOf(insightOf(nodes), documents, 'folder-j');
    nodes = nodes.map((one, at) => (at < 10 ? { ...one, title: `장부 ${at}` } : one));
    await openVaultRevisionOf(insightOf(nodes), documents, 'folder-j');
    await openVaultRevisionOf(insightOf(renamed(nodes, 1, 'Journal')), documents, 'folder-k');
    expect(window.kinds).toEqual(['whole', 'whole', 'whole']);

    window.kinds = [];
    window.bytes = [];
    for (let save = 0; save < 200; save += 1) {
      nodes = renamed(nodes, save % nodes.length, `Journal ${save}`);
      await openVaultRevisionOf(insightOf(nodes), documents, 'folder-k');
    }
    let since = 0;
    let wholes = 0;
    let whole = Infinity;
    window.kinds.forEach((kind, at) => {
      const bytes = window.bytes[at]!;
      if (kind === 'whole') {
        [since, whole] = [0, bytes];
        wholes += 1;
        return;
      }
      since += bytes;
      // One change past the whole snapshot's cost at most.
      expect(since - bytes).toBeLessThanOrEqual(whole);
    });
    expect(wholes).toBeGreaterThan(1);
    expect(wholes).toBeLessThan(20);
  });

  it('makes each change against the revision the saves before it left', async () => {
    const window = installWindow();
    const nodes = many();
    const answers = await Promise.all([
      openVaultRevisionOf(insightOf(nodes), documents, 'folder-l'),
      openVaultRevisionOf(insightOf(renamed(nodes, 3, 'Journal')), documents, 'folder-l'),
      openVaultRevisionOf(insightOf(renamed(nodes, 4, 'Journal')), documents, 'folder-l'),
    ]);
    expect(window.kinds).toEqual(['whole', 'change', 'change']);
    expect(answers.map((answer) => answer.status === 'acknowledged' && answer.revision.identity.revision)).toEqual([1, 2, 3]);
  });

  /**
   * The bytes this page sends, read by the app's own Rust code (`site-data serve`): after every save
   * the revision made of changes answers exactly as a whole snapshot of the same lists.
   */
  it('answers two hundred random saves as a whole snapshot of each would', async () => {
    const ask = (question: Omit<NameSearchQuestion, 'command'> & { command?: string }) =>
      answerNameSearch({ command: 'open_vault_snapshot', ...question }) as Promise<{ ok?: unknown; error?: string }>;
    const base64 = (body: Uint8Array) => Buffer.from(body).toString('base64');
    const window = { openId: 0, revision: 0, snapshot: 0, changes: 0, wholes: 0 };
    installInvokeCalls(tauriApiMock, async ({ args }) => {
      const body = args as unknown as Uint8Array;
      const isChange = body[0] === SNAPSHOT_CHANGE_VERSION;
      const answered = await ask({ bytes: base64(body), ...(isChange ? { base: window.snapshot } : {}) });
      if (answered.error) throw answered.error;
      window.snapshot = (answered.ok as { snapshot: number }).snapshot;
      window[isChange ? 'changes' : 'wholes'] += 1;
      window.openId ||= 1;
      window.revision += 1;
      return { openId: window.openId, revision: window.revision };
    });

    let seed = 2026;
    const below = (limit: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 8) % limit;
    };
    const pick = <T,>(items: readonly T[]) => items[below(items.length)]!;
    const WORDS = ['Order', 'Ledger', '주문', '정산', 'Café', 'İstanbul', 'Search', 'x'];
    const KINDS = ['project', 'domain', 'capability', 'element', 'unknown', 'note'];
    const PROJECTS = ['shop', 'ledger', 'café', '정산'];
    let made = 0;
    const word = () => `${pick(WORDS)} ${pick(WORDS)}`;
    const concept = () =>
      node({
        id: `element:${(made += 1)}`,
        title: word(),
        kind: pick(KINDS),
        summary: below(2) ? word() : undefined,
        projectIds: PROJECTS.filter(() => below(3) === 0),
        displayLocales: below(2) ? { ko: pick(WORDS), en: pick(WORDS) } : undefined,
      });
    const document = () => {
      made += 1;
      const isProject = below(4) === 0;
      return doc(isProject ? `projects/p${made}` : `notes/${made}`, word(), {
        kind: isProject ? 'project' : pick(KINDS),
        display_ko: pick(WORDS),
        tags: [pick(WORDS)],
        isHub: below(2) === 0,
        description: word(),
      });
    };
    /** A save that changes one field of a row, as most do. */
    const oneField = <Item extends object>(one: Item, other: Item, fields: (keyof Item)[]): Item => {
      const differing = fields.filter((field) => JSON.stringify(one[field]) !== JSON.stringify(other[field]));
      return differing.length === 0 ? one : { ...one, ...Object.fromEntries([pick(differing)].map((field) => [field, other[field]])) };
    };
    const edited = <Item,>(items: readonly Item[], make: () => Item, change: (item: Item) => Item): Item[] => {
      const next = [...items];
      const at = below(next.length);
      switch (below(5)) {
        case 0:
          next.splice(at, 0, make());
          break;
        case 1:
          if (next.length > 20) next.splice(at, 1);
          break;
        case 2:
          next.splice(below(next.length), 0, ...next.splice(at, 1));
          break;
        default:
          next[at] = change(next[at]!);
      }
      return next;
    };
    let nodes = Array.from({ length: 40 }, concept);
    let docs = Array.from({ length: 40 }, document);
    let matched = 0;
    for (let save = 0; save < 200; save += 1) {
      for (let edit = 1 + below(3); edit > 0; edit -= 1) {
        if (below(2)) nodes = edited(nodes, concept, (one) => oneField(one, below(8) ? { ...concept(), id: one.id } : { ...one, id: `element:r${save}` }, ['title', 'kind', 'summary', 'projectIds', 'displayLocales', 'id']));
        else docs = edited(docs, document, (one) => (below(4) ? { ...one, frontmatter: oneField(one.frontmatter, document().frontmatter, ['kind', 'display_ko', 'tags', 'isHub', 'description']) } : oneField(one, document(), ['title', 'path'])));
      }
      // The whole folder in the other language, then in an order of its own.
      if (save % 60 === 59) nodes = nodes.map((one) => ({ ...one, title: one.displayLocales?.ko ?? one.title }));
      if (save % 70 === 69) [nodes, docs] = [[...nodes].reverse(), [...docs].reverse()];

      const { nodes: heldNodes, documents: heldDocuments, projects } = await acknowledged(openVaultRevisionOf(insightOf(nodes), docs, 'folder-m'));
      const fresh = await ask({ bytes: base64(encodeOpenVaultSnapshot(0, graphSnapshotOf({ nodes: heldNodes, documents: heldDocuments, projects }))) });
      const { snapshot } = fresh.ok as { snapshot: number };
      const stamp = { openId: 1, revision: 1, request: 1 };
      for (const query of ['', pick(WORDS).toLowerCase(), word(), `${10 + below(90)}.md`]) {
        const questions = [
          { command: 'open_vault_search', request: { stamp, query, kinds: KINDS.slice(0, 5), projectIds: [], limit: 60 } },
          { command: 'open_vault_search', request: { stamp, query, kinds: [], projectIds: [pick(PROJECTS)], limit: 60 } },
          ...['concepts', 'documents'].flatMap((list) => [
            { command: 'open_vault_name_filter', request: { stamp, list, query } },
            { command: 'open_vault_similar_title', request: { stamp, list, title: query, kind: pick(KINDS.slice(0, 5)) } },
          ]),
          { command: 'open_vault_rank_projects', request: { stamp, query, limit: 60 } },
        ];
        for (const question of questions) {
          const [changed, whole] = await Promise.all([ask({ ...question, snapshot: window.snapshot }), ask({ ...question, snapshot })]);
          expect(changed, `save ${save}: ${JSON.stringify(question)}`).toEqual(whole);
          expect(changed).toHaveProperty('ok');
          if ((changed.ok as { rows?: unknown[] }).rows?.length) matched += 1;
        }
      }
    }
    expect(window.changes).toBeGreaterThan(150);
    expect(window.wholes).toBeGreaterThan(3);
    expect(matched).toBeGreaterThan(500);
  });
});
