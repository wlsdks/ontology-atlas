/**
 * Folders drawn at random, the same on every run, for the lists `write-recorded-lists.mjs` records
 * and `time-lists.mjs` times: titles in four scripts that often collate alike, concepts with two
 * containers, nested domains, wiki pages with every kind of finding, and originals in folders whose
 * counts match.
 */

/** A 32-bit generator (xorshift); the same seed draws the same folder everywhere. */
export function createDraws(seed) {
  let state = seed >>> 0 || 1;
  const next = () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 2 ** 32;
  };
  const below = (limit) => Math.floor(next() * limit);
  return { below, chance: (share) => next() < share, pick: (items) => items[below(items.length)] };
}

const NAMES = ['Refund', 'refund', 'Order flow', 'Order-flow', 'order_flow', 'Résumé', 'resume', 'Zebra', 'Ångström', 'co-op', 'coop', 'Batch 2', 'Batch 10', 'Batch 02', '결제', '결제 취소', '환불', '가격', '각주', 'ㄱ 묶음', '漢字', '注文', '注文の取消', '返金', 'カート', 'かーと', 'ガイド', '検索', '搜索', '订单', '訂單', '退款', '价格', '北京', '上海', '重庆', '银行', '行李', '𠮷野家', 'Ελλάδα', 'Жизнь', 'a.b', 'a b', '(beta)', '#1', '10', '9', '①', 'ﬁle', 'I', 'ı', 'ß', 'ss', 'がき', 'かき', 'は゛', 'ば'];
const PARAGRAPHS = ['Takes an order from the cart to a paid receipt, and gives the money back when it fails twice.', '주문을 받아 영수증까지 이어 준다. 자세한 내용은 /project/store 에 있다.', 'Short.', 'Read [[project:store]] and [[project:second]] before this one, then come back for the rest of it.', ''];
const DATES = ['2026-12-10', '2026-12-10T09:30:00Z', '2026-12-10T09:30:00+09:00', '2026-12-09T23:30:00.5-0530', '2026-11-02', '2026-12-18', '2026-12-31T00:00:00Z', '1999-12-31', '2026-02-30', 'build 12', '2026-12-10T24:00', '2026-12-10T08:15'];
const RULE_CODES = ['uncited-fact', 'missing-field:title', 'missing-field:sources', 'bad-citation', 'dangling-wikilink', 'section-order', 'orphan-page', 'kind-present', 'shared-source-unlinked', 'citation-target-missing'];
const STATES = ['compiled', 'compiled', 'partial', 'stale', 'checking', 'unreadable', 'not-compiled', 'not-compiled'];
const FOLDER_OF = { domain: 'domains', capability: 'capabilities', element: 'elements', document: 'documents' };

/** `count` notes as `[path, text, modified time]`: two projects, then concepts, guides, wiki pages and an organization. */
export function generatedNotes(seed, count) {
  const draws = createDraws(seed);
  const kinds = Array.from({ length: count }, (_, at) => {
    if (at < 2) return 'project';
    const draw = draws.below(100);
    return draw < 4 ? 'domain' : draw < 38 ? 'capability' : draw < 72 ? 'element' : draw < 76 ? 'document' : draw < 88 ? 'wiki' : draw < 99 ? 'guide' : 'organization';
  });
  const slugs = kinds.map((kind, at) => {
    const name = `${draws.pick(NAMES).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}-${at}`;
    if (kind === 'project') return ['store', 'second'][at];
    if (kind === 'wiki') return draws.chance(0.2) ? `wiki/${draws.pick(['answers', 'teams', '팀'])}/${name}` : `wiki/${name}`;
    if (kind === 'guide') return draws.chance(0.5) ? `guides/${draws.pick(['setup', 'release', '운영'])}/${name}` : name;
    if (kind === 'organization') return `organization/${name}`;
    return draws.chance(0.2) ? `${FOLDER_OF[kind]}/${draws.pick(['billing', 'cart', '결제'])}/${name}` : `${FOLDER_OF[kind]}/${name}`;
  });
  const of = (kind) => slugs.filter((_, at) => kinds[at] === kind);
  const domains = of('domain');
  const capabilities = of('capability');
  const elements = of('element');
  return slugs.map((slug, at) => {
    const kind = kinds[at];
    const lines = [];
    const title = `${draws.pick(NAMES)}${draws.chance(0.4) ? '' : ` ${draws.below(60)}`}`;
    if (FOLDER_OF[kind] || kind === 'project') lines.push(`kind: ${draws.chance(0.01) ? '[project]' : kind}`);
    if (!draws.chance(0.05)) lines.push(`title: ${JSON.stringify(title)}`);
    if (draws.chance(0.3)) lines.push(`display_ko: ${draws.pick(['결제', '환불', '가격표', '각주'])} ${draws.below(40)}`);
    if (draws.chance(0.1)) lines.push(`display_ja: ${draws.pick(['注文', '返金', 'カート'])} ${draws.below(40)}`);
    if (draws.chance(0.1)) lines.push(`display_zh: ${draws.pick(['订单', '退款', '重庆'])} ${draws.below(40)}`);
    if (draws.chance(0.25)) lines.push(`tags: [${Array.from({ length: 1 + draws.below(3) }, () => draws.pick(['store', 'Second', 'billing', '결제', '12', '3'])).join(', ')}]`);
    if (draws.chance(0.06)) lines.push(draws.pick(['projects: [store]', 'projects: "second , Store"', 'project: STORE', 'projects: []']));
    if (kind === 'project') lines.push(`domains: [${domains.filter((_, index) => index % 2 === at).join(', ')}]`);
    if (kind === 'domain' && domains.length > 0 && draws.chance(0.2)) lines.push(`domain: ${draws.pick(domains)}`);
    if (kind === 'capability' && domains.length > 0 && draws.chance(0.9)) lines.push(`domain: ${draws.pick(domains)}`);
    if (kind === 'capability' && elements.length > 0 && draws.chance(0.5)) lines.push(`elements: [${[draws.pick(elements), draws.pick(elements), ...(draws.chance(0.1) ? ['src/not/written.ts'] : [])].join(', ')}]`);
    if (kind === 'capability' && draws.chance(0.4)) lines.push(`dependencies: [${draws.pick(capabilities)}, ${draws.pick(capabilities)}]`);
    if (kind === 'element' && domains.length > 0 && draws.chance(0.3)) lines.push(`domain: ${draws.pick(domains)}`);
    if ((kind === 'element' || kind === 'domain') && draws.chance(0.1) && capabilities.length > 0) lines.push(`relates: [${draws.pick(capabilities)}, ${draws.pick(NAMES)}]`);
    if (kind === 'document' && capabilities.length > 0) lines.push(`describes: [${draws.pick(capabilities)}]`);
    if (kind === 'document' && domains.length > 0 && draws.chance(0.2)) lines.push(`contains: [${draws.pick(elements)}]`);
    if (kind === 'guide' && draws.chance(0.05)) lines.push('architecture_schema: architecture-profile/v1');
    if (kind === 'guide' && draws.chance(0.03)) lines.push('describes: [store]');
    if (kind === 'organization') lines.push(`type: ${draws.pick(['unit', 'role', 'work', 'note'])}`);
    if (kind === 'wiki') {
      const sources = draws.below(4);
      if (sources > 0) lines.push(`sources: [${Array.from({ length: sources }, () => `sources/${draws.below(50)}.pdf`).join(', ')}]`);
      if (draws.chance(0.9)) lines.push(`compiled_at: ${draws.pick(DATES)}`);
    }
    const body = draws.pick(PARAGRAPHS);
    const modified = Date.UTC(2026, 10, 1 + draws.below(30), draws.below(24));
    return [`${slug}.md`, `${lines.length > 0 ? `---\n${lines.join('\n')}\n---\n` : ''}${draws.chance(0.5) ? `# ${title}\n\n` : ''}${body}\n`, modified];
  });
}

/** What the wiki checks and the pages' sources say of `slugs`. */
export function generatedWikiFacts(seed, slugs) {
  const draws = createDraws(seed);
  const codes = new Map();
  const links = [];
  for (const slug of slugs) {
    if (draws.chance(0.25)) codes.set(slug, Array.from({ length: 1 + draws.below(3) }, () => draws.pick(RULE_CODES)));
    if (draws.chance(0.2)) links.push({ slug, behind: draws.chance(0.8), unhashed: draws.chance(0.4) });
    if (draws.chance(0.05)) links.push({ slug, behind: true, unhashed: draws.chance(0.5) });
  }
  const findings = slugs.length === 0 ? [] : Array.from({ length: Math.ceil(slugs.length / 20) }, () => ({
    code: draws.pick(['disagreement', 'superseded', 'missing-link']),
    pages: [draws.pick(slugs), draws.pick(slugs).slice('wiki/'.length).normalize('NFD')],
  }));
  return { codes, links, findings };
}

/** `count` originals as the Sources table receives them; many folders hold one file each, so their counts match. */
export function generatedSources(seed, count) {
  const draws = createDraws(seed);
  const folders = Array.from({ length: Math.max(6, Math.ceil(count / 12)) }, (_, at) => draws.pick([`batch-${at}`, `Batch-${at}`, `회의록 ${at}`, `${at}`, `議事録${at}`]));
  return Array.from({ length: count }, (_, at) => {
    const folder = draws.chance(0.1) ? '' : `${at < folders.length ? folders[at] : draws.pick(folders.slice(0, 5 + Math.ceil(folders.length / 3)))}/${draws.chance(0.2) ? 'deeper/' : ''}`;
    const format = draws.pick(['pdf', 'pdf', 'docx', 'md', '']);
    const state = at < folders.length ? 'not-compiled' : draws.pick(STATES);
    return {
      path: `sources/${folder}${at}${format ? `.${format}` : ''}`,
      format,
      state,
      bytes: draws.chance(0.02) ? 0 : 100,
      ...(state === 'compiled' ? { compiledDay: draws.pick([-1, 20790, 20795, 20799, 20800, 20900]), reviewPages: draws.chance(0.1) ? ['wiki/a'] : [] } : {}),
    };
  });
}

/** Small graphs where a concept has two containers, contains itself, closes a circle or names one that is not there. */
export function drawnGraphs(seed, count) {
  const draws = createDraws(seed);
  return Array.from({ length: count }, () => {
    const size = 1 + draws.below(12);
    const nodes = Array.from({ length: size }, (_, at) => ({
      id: `n${at}`,
      title: draws.pick(NAMES.slice(0, 18)),
      kind: draws.pick(['project', 'domain', 'domain', 'capability', 'capability', 'element', 'element', 'document', 'vault-readme', 'unknown']),
      projectIds: draws.pick([[], ['store'], ['store', 'second']]),
      evidenceIds: [],
    }));
    const end = () => (draws.chance(0.05) ? 'missing' : `n${draws.below(size)}`);
    const edges = new Map();
    for (let left = draws.below(size * 3); left > 0; left -= 1) {
      const [from, to, type] = [end(), end(), draws.pick(['contains', 'contains', 'contains', 'belongs_to', 'depends_on', 'related_to', 'describes', 'uses'])];
      edges.set(`${from}--${type}-->${to}`, { id: `${from}--${type}-->${to}`, from, to, type, projectIds: [], evidenceIds: [] });
    }
    return { nodes, edges: [...edges.values()] };
  });
}
