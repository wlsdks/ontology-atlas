import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { docsVaultAddress, isDocumentShown } from '@/entities/docs-vault';
import { useOntologyKindLabel } from '@/entities/ontology-class';
import { wroteInApp, wroteInAppSince } from '@/shared/lib/edit-provenance/app-write-windows';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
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

/**
 * Toasts surface changes this app did not write, in a neutral tone and in words that say so, so none
 * reads as the person's own success; one that names a document opens it. The first load of each folder records a baseline only, so a switch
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
  const prevHandleRef = useRef<typeof handle>(null);
  /** The last notice about each document, while the disk may still take back what it says. */
  const standingRef = useRef(new Map<string, StandingNotice>());
  /** Only `delete_concept` entries inside the window since the previous diff belong to this burst; filled inside the effect because `Date.now()` during render is impure (`react-hooks/purity`). */
  const prevSeenAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (status !== 'loaded' || !manifest) return;

    type DocLite = {
      slug: string;
      mtime?: number;
      title?: string;
      frontmatter?: Record<string, unknown>;
    };
    const docs: DocLite[] = manifest.docs;
    const currentMap = new Map<string, number | null>(
      docs.map((d) => [d.slug, d.mtime ?? null]),
    );

    if (prevMapRef.current === null || prevHandleRef.current !== handle) {
      prevMapRef.current = currentMap;
      prevHandleRef.current = handle;
      prevSeenAtRef.current = Date.now();
      standingRef.current.clear();
      return;
    }

    const { added, modified } = diffVaultManifest(
      prevMapRef.current,
      currentMap,
    );
    prevMapRef.current = currentMap;

    const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
    const wroteHere = (atMs: number | null | undefined, slug?: string) => rootPath !== null && wroteInApp(rootPath, atMs, slug);

    // The app's own writes (bootstrap, inline editing, an agent's turn it ran, an undo, a Git act)
    // already gave feedback through the action itself; re-reporting them from a polling diff is a
    // burst of noise.
    const changedSlugs = new Set([...added, ...modified].filter((slug) => !APP_BOOKKEEPING_SLUGS.has(slug)));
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

    const standing = standingRef.current;
    const withdraw = (slug: string) => {
      const notice = standing.get(slug);
      if (!notice) return;
      toast.dismiss(notice.toastId);
      standing.delete(slug);
    };
    const tell = (planned: VaultDiffToast) => {
      const { node } = planned;
      const offersOpen = node && planned.kind !== 'removed' && !isDocumentShown(node.slug);
      if (node) withdraw(node.slug);
      const toastId = toast.show(
        formatVaultDiffToastMessage(planned, t, kindLabel),
        'info',
        offersOpen ? { label: t('open'), onClick: () => void navigate(docsVaultAddress({ slug: node.slug })) } : undefined,
      );
      if (node) standing.set(node.slug, { toastId, node, atMs: Date.now(), isRemoval: planned.kind === 'removed' });
    };
    for (const slug of added) withdraw(slug);
    for (const [slug, notice] of [...standing]) {
      if (notice.isRemoval || currentMap.has(slug)) continue;
      withdraw(slug);
      // Beside an addition it may have moved, an entry of the log says it below, and the app's own removal says itself.
      const isTold = added.length > 0 || removed > 0 || (rootPath !== null && wroteInAppSince(rootPath, notice.atMs, slug));
      if (!isTold) tell({ kind: 'removed', node: notice.node, variant: 'info' });
    }

    if (externalAdded.length === 0 && externalModified.length === 0 && removed === 0) return;

    // Converting to a manifest row (kind plus display_*/title) lets the screen say "Capability · Payment authorization", not a folder path.
    const docBySlug = new Map(docs.map((d) => [d.slug, d]));
    const toNode = (slug: string) => toVaultDiffNode(docBySlug.get(slug) ?? { slug }, locale);

    for (const planned of planVaultDiffToasts({
      added: externalAdded.map(toNode),
      modified: externalModified.map(toNode),
      removed,
    })) {
      tell(planned);
    }
  }, [status, manifest, handle, toast, t, kindLabel, locale, navigate, consumeSelfWrittenSlugs, consumeReportedConflicts, agentActivityLog]);

  return null;
}

interface StandingNotice {
  toastId: string;
  node: VaultDiffNode;
  atMs: number;
  isRemoval: boolean;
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
      return t('outside', { changes: parts.join(t('digestJoin')) });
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
