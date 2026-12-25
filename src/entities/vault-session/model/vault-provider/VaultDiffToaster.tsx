import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { docsVaultAddress, isDocumentShown, movedDocument, type VaultDoc } from '@/entities/docs-vault';
import { useOntologyKindLabel } from '@/entities/ontology-class';
import { wroteInApp, wroteInAppSince } from '@/shared/lib/edit-provenance/app-write-windows';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { documentNotice } from '@/shared/ui/toast/document-notice';
import { useToast } from '@/shared/ui/toast/toast';
import {
  diffVaultManifest,
  planVaultDiffToasts,
  toVaultDiffNode,
  type VaultDiffActionCount,
  type VaultDiffNode,
  type VaultDiffToast,
} from '../../lib/diff-manifest';
import { useLocalVaultActions, useLocalVaultState } from './local-vault-context';
import { activityEntriesOf } from '@/shared/lib/agent-activity/agent-activity-log';

/**
 * The app's own bookkeeping files, never news: only the app appends to the wiki log and the
 * organization's read log, and the run that wrote a line already said it finished; the organization
 * template is the shape the folder was started with.
 */
const APP_BOOKKEEPING_SLUGS: ReadonlySet<string> = new Set(['wiki/_log', 'organization/_log', 'organization/_template']);

/** Notices a person can read one by one before they leave; more fold into one that counts. */
const ONE_BY_ONE_LIMIT = 3;
/** How long a notice with an action stands (`LONG_TOAST_STAY_MS`); what it said counts with later news until then. */
const STANDS_MS = 10_000;
const MANY_NOTICE = 'outside-changes';
/** Every document in one list, the last changed first. */
const RECENT_DOCUMENTS = { to: '/$locale/docs/', search: { sort: 'recent', group: 'docs' } } as const;

interface NewsItem {
  node: VaultDiffNode;
  change: 'added' | 'edited' | 'renamed' | 'removed';
  atMs: number;
  /** Whether the document's own notice says it, not a counting one or the screen the document is open on. */
  isSaid: boolean;
}

interface News {
  items: Map<string, NewsItem>;
  /** Removals only the agents' log names. */
  removals: number;
  removalsAtMs: number;
}

const noNews = (): News => ({ items: new Map(), removals: 0, removalsAtMs: 0 });

/**
 * Toasts surface changes this app did not write, in a neutral tone and in words that say so, so none
 * reads as the person's own success; one that names a document opens it. A document open on the screen
 * shows its change there, so it has no notice of its own. The first load of each folder records a baseline only, so a switch
 * never reports the next folder's files as added. Kind is never invented:
 * when unknown, text uses the plain event and the digest counts it as other.
 * A deletion is told where it takes back what a standing notice says; any other is counted from
 * the agents' `delete_concept` entries.
 */
export function VaultDiffToaster() {
  const { status, manifest, handle, agentActivityLog } = useLocalVaultState('status', 'manifest', 'handle', 'agentActivityLog');
  const { consumeSelfWrittenSlugs, consumeReportedConflicts } = useLocalVaultActions();
  const toast = useToast();
  const t = useTranslations('featuresMisc.vaultDiffToaster');
  const kindLabel = useOntologyKindLabel();
  const locale = useLocale();
  const navigate = useNavigate({ from: '/$locale' });
  const prevMapRef = useRef<Map<string, number | null> | null>(null);
  const prevDocsRef = useRef<readonly VaultDoc[]>([]);
  const prevHandleRef = useRef<typeof handle>(null);
  /** What the notices still on screen say, by document. */
  const newsRef = useRef<News>(noNews());
  /** Only `delete_concept` entries inside the window since the previous diff belong to this burst; filled inside the effect because `Date.now()` during render is impure (`react-hooks/purity`). */
  const prevSeenAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (status !== 'loaded' || !manifest) return;

    const { docs } = manifest;
    const currentMap = new Map<string, number | null>(
      docs.map((d) => [d.slug, d.mtime ?? null]),
    );

    if (prevMapRef.current === null || prevHandleRef.current !== handle) {
      prevMapRef.current = currentMap;
      prevDocsRef.current = docs;
      prevHandleRef.current = handle;
      prevSeenAtRef.current = Date.now();
      newsRef.current = noNews();
      return;
    }

    const prev = prevMapRef.current;
    const { added, modified } = diffVaultManifest(prev, currentMap);
    prevMapRef.current = currentMap;
    const before = prevDocsRef.current;
    prevDocsRef.current = docs;

    const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
    const wroteHere = (atMs: number | null | undefined, slug?: string) => rootPath !== null && wroteInApp(rootPath, atMs, slug);

    // The app's own writes (bootstrap, inline editing, an agent's turn it ran, an undo, a Git act)
    // already gave feedback through the action itself; re-reporting them from a polling diff is a
    // burst of noise.
    const changedSlugs = new Set([...added, ...modified].filter((slug) => !APP_BOOKKEEPING_SLUGS.has(slug)));
    const left = new Set([...prev.keys()].filter((slug) => !currentMap.has(slug)));
    const tookAway = left.size > 0 ? consumeSelfWrittenSlugs(left) : left;
    // Every changed file gives up its one-time mark: one kept past this change would hide a later outside edit.
    const selfWritten = consumeSelfWrittenSlugs(changedSlugs);
    const observedSlugs = new Set([...changedSlugs].filter((slug) => !wroteHere(currentMap.get(slug), slug)));
    // A save refused as a conflict already reported this change; a second green notice would bury it.
    // Only the same slug at the same mtime is dropped.
    const alreadyReported = consumeReportedConflicts(
      new Map(modified.map((slug) => [slug, currentMap.get(slug) ?? null])),
    );
    const externalAdded = added.filter((slug) => observedSlugs.has(slug) && !selfWritten.has(slug));
    const externalModified = modified.filter(
      (slug) => observedSlugs.has(slug) && !selfWritten.has(slug) && !alreadyReported.has(slug),
    );

    // A rename or merge looks like "deleted + added" in the manifest; the tool name knows the intent, so only `delete_concept`
    // entries inside this burst's window are counted.
    const outsideEntries = activityEntriesOf(agentActivityLog).filter((entry) => !wroteHere(Date.parse(entry.at)));
    const removed = countRecentDeletes(outsideEntries, prevSeenAtRef.current ?? 0);
    prevSeenAtRef.current = Date.now();

    // Converting to a manifest row (kind plus display_*/title) lets the screen say "Capability · Payment authorization", not a folder path.
    const docBySlug = new Map(docs.map((d) => [d.slug, d]));
    const toNode = (slug: string) => toVaultDiffNode(docBySlug.get(slug) ?? { slug }, locale);
    const now = Date.now();
    const news = newsRef.current;
    const isOver = (atMs: number) => now - atMs >= STANDS_MS;
    const withdraw = (slug: string) => {
      const item = news.items.get(slug);
      if (item?.isSaid) toast.dismiss(documentNotice(slug));
      news.items.delete(slug);
    };
    if (isOver(news.removalsAtMs)) news.removals = 0;
    if (removed > 0) {
      news.removals += removed;
      news.removalsAtMs = now;
    }
    const fresh: NewsItem[] = [];
    const add = (node: VaultDiffNode, change: NewsItem['change']) => {
      withdraw(node.slug);
      const item = { node, change, atMs: now, isSaid: false };
      news.items.set(node.slug, item);
      fresh.push(item);
    };
    for (const [slug, { node, change, atMs }] of [...news.items]) {
      const isBack = change === 'removed' && currentMap.has(slug);
      const isGone = change !== 'removed' && left.has(slug);
      if (!isBack && !isGone) continue;
      withdraw(slug);
      // Beside an addition it may have moved, the log's own entry counts it, and the app says its own removals itself.
      const isTold = isOver(atMs) || added.length > 0 || removed > 0 || tookAway.has(slug) || (rootPath !== null && wroteInAppSince(rootPath, atMs, slug));
      if (isGone && !isTold) add(node, 'removed');
    }
    // A file that came back answers whatever a notice last said of it.
    for (const slug of externalAdded) toast.dismiss(documentNotice(slug));
    const arrived = externalAdded.map((slug) => docBySlug.get(slug)!);
    const renamed = new Set(before.flatMap((doc) => (left.has(doc.slug) ? movedDocument(doc, arrived, before)?.slug ?? [] : [])));
    for (const slug of externalAdded) add(toNode(slug), renamed.has(slug) ? 'renamed' : 'added');
    for (const slug of externalModified) add(toNode(slug), 'edited');
    if (fresh.length === 0 && removed === 0) return;

    const standing = [...news.items.values()].filter((item) => !isOver(item.atMs));
    const total = standing.length + news.removals;
    if (total <= ONE_BY_ONE_LIMIT && news.removals === 0) {
      for (const item of fresh) {
        const { slug } = item.node;
        const isRenamed = item.change === 'renamed';
        if (!isRenamed && isDocumentShown(slug)) continue;
        item.isSaid = true;
        // The screen a renamed document is open on follows it, so there is nothing to open.
        const open = isRenamed || item.change === 'removed' ? undefined : { label: t('open'), onClick: () => void navigate(docsVaultAddress({ slug })) };
        toast.show(
          item.change === 'renamed'
            ? t('renamed', { name: item.node.name, file: `${slug.slice(slug.lastIndexOf('/') + 1)}.md` })
            : formatVaultDiffToastMessage({ kind: item.change, node: item.node, variant: 'info' }, t, kindLabel),
          'info',
          open,
          { offer: documentNotice(slug), waits: true },
        );
      }
      return;
    }
    // More than a person reads one by one: they fold into one notice, which goes on counting while it stands.
    const nodesOf = (...changes: NewsItem['change'][]) => standing.filter((item) => changes.includes(item.change)).map(({ node }) => node);
    const [digest] = planVaultDiffToasts({
      added: nodesOf('added'),
      modified: nodesOf('edited', 'renamed'),
      removed: news.removals + nodesOf('removed').length,
    }, 0);
    for (const item of standing) {
      if (item.isSaid) toast.dismiss(documentNotice(item.node.slug));
      Object.assign(item, { isSaid: false, atMs: now });
    }
    news.removalsAtMs = now;
    toast.show(
      t('outsideMany', { count: total }),
      'info',
      { label: t('openRecent'), onClick: () => void navigate(RECENT_DOCUMENTS) },
      { offer: MANY_NOTICE, waits: true, ...(digest ? { description: formatVaultDiffToastMessage(digest, t, kindLabel) } : {}) },
    );
  }, [status, manifest, handle, toast, t, kindLabel, locale, navigate, consumeSelfWrittenSlugs, consumeReportedConflicts, agentActivityLog]);

  return null;
}

/** The activity log is appended right after a successful MCP write, so the tool name is the intent; unlike a slug diff it never misreads a rename as a deletion. */
function countRecentDeletes(
  entries: { at: string; tool: string }[] | undefined,
  since: number,
): number {
  if (!entries?.length) return 0;
  let count = 0;
  for (const entry of entries) {
    if (entry.tool !== 'delete_concept') continue;
    const at = Date.parse(entry.at);
    if (Number.isFinite(at) && at >= since) count += 1;
  }
  return count;
}

type Translate = ReturnType<typeof useTranslations>;
type KindLabel = (kind: string) => string;

function formatVaultDiffToastMessage(
  planned: VaultDiffToast,
  t: Translate,
  kindLabel: KindLabel,
): string {
  switch (planned.kind) {
    case 'added':
    case 'edited':
    case 'removed': {
      const node = planned.node;
      if (!node) return '';
      // The kind is stated only when it is known; otherwise it ends at "Added — name".
      return node.kind
        ? t(`${planned.kind}Kind`, {
            kind: kindLabel(node.kind),
            name: node.name,
          })
        : t(planned.kind, { name: node.name });
    }
    case 'digest': {
      const c = planned.counts;
      if (!c) return '';
      // A zero action is not drawn — "0 deleted" is noise, not information.
      const parts: string[] = [];
      if (c.added.total > 0) {
        parts.push(t('digestAdded', { breakdown: formatBreakdown(c.added, t, kindLabel) }));
      }
      if (c.modified.total > 0) {
        parts.push(t('digestModified', { breakdown: formatBreakdown(c.modified, t, kindLabel) }));
      }
      if (c.removed > 0) parts.push(t('digestRemoved', { count: c.removed }));
      return parts.join(t('digestJoin'));
    }
    default:
      return '';
  }
}

/**
 * "3 capabilities · 12 elements". With no kind readable at all it emits numbers only — writing
 * "5 other" when everything is unknown implies some other share that does not exist.
 */
function formatBreakdown(count: VaultDiffActionCount, t: Translate, kindLabel: KindLabel): string {
  const rows = count.byKind;
  if (rows.length === 1 && !rows[0].kind) {
    return t('digestKindPlain', { count: rows[0].count });
  }
  return rows
    .map((row) =>
      row.kind
        ? t('digestKindItem', { kind: kindLabel(row.kind), count: row.count })
        : t('digestKindOther', { count: row.count }),
    )
    .join(t('digestKindJoin'));
}
