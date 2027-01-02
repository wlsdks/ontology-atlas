import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { useNavigate } from '@tanstack/react-router';
import {
  useArrivingVaultIdentityScope,
  useAskOpenFolder,
  useDocumentDraftScope,
  useLocalVault,
  useVaultSessionIdentityScope,
  VaultConflictError,
  type ReferrerRewriteReport,
} from '@/entities/vault-session';
import { moveEditorDraft, noteDocumentMove, type VaultDoc } from '@/entities/docs-vault';
import {
  useOntologyInsight,
  useOpenVaultRevisionState,
  type OpenVaultRevision,
} from '@/features/vault-ontology';
import { codedFailure } from '@/shared/lib/failures/failure-code';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { askOnSnapshot } from '@/shared/lib/open-vault/ask-on-snapshot';
import { replyIsCurrent } from '@/shared/lib/open-vault/reply-is-current';
import { nextRequestNumber } from '@/shared/lib/open-vault/request-number';
import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import { findSimilarOpenVaultTitle } from '@/shared/lib/open-vault/tauri-open-vault';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { readStrictUtf8Text, withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';
import {
  editMovedText,
  editorSlug,
  type FrontmatterUpdateValue,
  type NewNodeRequest,
} from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';
import { nameOrder } from '@/shared/lib/locale-text/text-order';
import { useManualWriteUndo, type ChosenConcept } from '@/features/manual-write-undo';
import { useSaveTextFile } from '@/features/save-text-file';
import { useToast } from '@/shared/ui';
import { TimeoutError, withTimeout } from '@/shared/lib/scheduling/with-timeout';
import { bodyStartOffset } from '@/shared/lib/document-prose';
import { kindChangeReceipt } from '../lib/doc-actions/kind-change-receipt';
import { reclassifyMoveTarget } from '../lib/doc-actions/kind-folder-move';
import { buildDocsVaultPopoutHtml, standaloneArticle } from '../lib/doc-actions/popout-template';
import type { useDocAccess } from './use-doc-access';
import type { useDocsVaultAddress } from './use-docs-vault-url';
import type { useDocsVaultFolder } from './use-docs-vault-folder';
import type { useQuerySlugVerdict } from './use-query-slug-verdict';
import type { useVaultManifest } from './use-vault-manifest';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

export interface DeleteDocTarget {
  slug: string;
  title: string;
  /** The version the question is about: one written while it stands open is not deleted with it. */
  mtime: number | undefined;
  referrers: ReadonlyArray<{ slug: string; title: string }>;
}

export interface RenameDocTarget {
  slug: string;
  title: string;
  referrerCount: number;
}

/** A table of contents made before, with the blank line that follows it. */
/** The `#` line a document opens with, and the blank lines after it: the contents list goes under it. */
const TITLE_LINE = /^\s*# [^\n]*(?:\n[ \t\r]*)*(?:\n|$)/;
const OLD_TOC = /<!-- toc:start -->[\s\S]*?<!-- toc:end -->(?:\r?\n){0,2}/;

export const NEW_DOC_KINDS = ['domain', 'capability', 'element', 'document'] as const;
export type NewDocKind = (typeof NEW_DOC_KINDS)[number];

export interface DocFrontmatterPatch {
  kind?: string;
  domain?: string | null;
  title?: string;
  [displayName: `display_${string}`]: string | null | undefined;
}

const REFERRER_NAMES_SHOWN = 3;

/** How long Create waits for the near-title check before it writes without it. */
export const NEAR_TITLE_WAIT_MS = 400;

/** An existing document whose concept has a title equal or close to the new one. */
export interface SimilarDocMatch {
  slug: string;
  title: string;
}

/**
 * The concept of `kind` Rust finds equal or close to `title`, if it answers within `waitMs`. The
 * hint is advisory: a failure, a refused snapshot or a late reply is no match, and creating proceeds.
 */
function similarDocumentWithin(
  revision: OpenVaultRevision | null,
  title: string,
  kind: NewDocKind,
  waitMs: number,
): Promise<VaultDoc | null> {
  if (!revision) return Promise.resolve(null);
  const asked = askOnSnapshot(revision, async (identity) => {
    const request = nextRequestNumber('similar-title');
    const reply = await findSimilarOpenVaultTitle({ stamp: { ...identity, request }, list: 'documents', title, kind });
    return replyIsCurrent(identity, request, reply.stamp) && reply.found ? (revision.documents[reply.found.position] ?? null) : null;
  });
  return withTimeout(asked, waitMs).catch((error: unknown) => {
    // A late reply is no match; any other failure goes to the app log. Either way creating proceeds.
    if (!(error instanceof TimeoutError)) reportWebviewError('unhandledrejection', error);
    return null;
  });
}

export function useReferrerListName(): (key: string) => string {
  const t = useTranslations("docsVault.frontmatterBlock.referrerLists.listName");
  return useCallback(
    (key: string) => {
      switch (key) {
        case "domains":
          return t("domains");
        case "capabilities":
          return t("capabilities");
        case "elements":
          return t("elements");
        case "domain":
          return t("domain");
        default:
          return key;
      }
    },
    [t],
  );
}

export function useDocWriteActions({
  address,
  vault,
  src,
  appTouchedSlugsRef,
  access,
  setAdvancedOpen,
  closePopovers,
}: {
  address: ReturnType<typeof useDocsVaultAddress>;
  vault: ReturnType<typeof useVaultManifest>;
  src: ReturnType<typeof useDocsVaultFolder>;
  appTouchedSlugsRef: ReturnType<typeof useQuerySlugVerdict>['appTouchedSlugsRef'];
  access: ReturnType<typeof useDocAccess>;
  setAdvancedOpen: (open: boolean) => void;
  closePopovers: () => void;
}) {
  const { writeAddress, generalDocsAddress } = address;
  const { manifest, docsBySlug, selectedSlug, selectedDoc, takeSelected } = vault;
  const { rememberRecent, replaceInLists, stored } = src;
  const { canEditCurrent, setWriteOnOpen } = access;
  const draftScope = useDocumentDraftScope();
  const localVault = useLocalVault('fileHandles', 'handle');
  const revisionState = useOpenVaultRevisionState(useOntologyInsight().insight);
  const searchRevision = revisionState.status === 'acknowledged' ? revisionState.revision : null;
  const referrerListName = useReferrerListName();
  const t = useTranslations('docsVault');
  const locale = useLocale();
  const navigate = useNavigate({ from: '/$locale' });
  const toast = useToast();
  const saveTextFile = useSaveTextFile();
  const askOpenFolder = useAskOpenFolder();
  const failureSentence = useFailureSentence();
  const tExample = useTranslations('firstRun.example');
  // The example refuses every write; its reason is a sentence, never the error's English.
  const createFailedText = useCallback(
    (error: unknown) => (stored ? t('dialog.createFailed', { message: error instanceof Error ? error.message : String(error) }) : tExample('readOnly')),
    [stored, t, tExample],
  );
  const referrersOf = useCallback(
    (slug: string) => {
      return (manifest.backlinkSources?.[slug] ?? []).map((fromSlug) => {
        const doc = manifest.docs.find((d) => d.slug === fromSlug);
        return { slug: fromSlug, title: doc ? resolveLocaleDisplayName(doc.frontmatter, locale, doc.title) : fromSlug };
      });
    },
    [manifest, locale],
  );
  /**
   * Runs a write that takes `slugs` off the folder or puts them on it. The folder shows the write
   * before its answer comes, so the names are the app's own from the start: the missing-document
   * banner never reads one as lost. A refused write changed no name.
   */
  const writeTouching = useCallback(
    async <T,>(slugs: readonly string[], write: () => Promise<T>): Promise<T> => {
      appTouchedSlugsRef.current = new Set(slugs);
      try {
        const written = await write();
        appTouchedSlugsRef.current = new Set(slugs);
        return written;
      } catch (error) {
        appTouchedSlugsRef.current = new Set();
        throw error;
      }
    },
    [appTouchedSlugsRef],
  );
  /** The app is renaming a document itself, so its page follows nothing on its own. */
  const [isMoving, setMoving] = useState(false);
  // Rename, kind change and folder move share this move. Everything naming the old address follows it.
  const moveDoc = useCallback(
    async (
      fromSlug: string,
      toSlug: string,
      options: { expectedMtime: number | undefined; frontmatterUpdates?: Record<string, FrontmatterUpdateValue> },
    ): Promise<ReferrerRewriteReport> => {
      if (manifest.docs.some((d) => d.slug === toSlug)) {
        throw codedFailure('already-exists', `${toSlug}.md`);
      }
      setMoving(true);
      if (fromSlug === selectedSlug) takeSelected('move');
      try {
        const report = await writeTouching([fromSlug, toSlug], () =>
          localVault.renameDoc(fromSlug, toSlug, { rewriteBacklinks: true, ...options }),
        );
        const moved = manifest.docs.find((d) => d.slug === fromSlug);
        if (moved) noteDocumentMove(draftScope, moved, toSlug);
        // Before the address moves: the document it opens reads its draft once.
        await moveEditorDraft(draftScope, fromSlug, toSlug, (text) =>
          editMovedText(text, fromSlug, toSlug, options.frontmatterUpdates),
        );
        writeAddress({ slug: toSlug });
        replaceInLists(fromSlug, toSlug);
        return report;
      } catch (error) {
        takeSelected(null);
        throw error;
      } finally {
        setMoving(false);
      }
    },
    [manifest, localVault, draftScope, selectedSlug, takeSelected, writeAddress, replaceInLists, writeTouching],
  );

  // The map's own notice and Undo for a concept a person makes or deletes.
  const tMap = useTranslations('topology');
  const shownSlugRef = useRef<string | null>(null);
  useEffect(() => {
    shownSlugRef.current = selectedSlug;
    // Undo can be pressed from another screen, whose address is not this one's to change.
    return () => { shownSlugRef.current = null; };
  }, [selectedSlug]);
  const expectRemoval = useCallback(
    (slug: string) => {
      const isShown = shownSlugRef.current === slug;
      if (isShown) {
        appTouchedSlugsRef.current = new Set([slug]);
        writeAddress({ slug: null });
      }
      return () => {
        if (!isShown) return;
        appTouchedSlugsRef.current = new Set();
        writeAddress({ slug });
      };
    },
    [appTouchedSlugsRef, writeAddress],
  );
  // The map names the folder the same way: one Undo is kept for both screens.
  const sessionFolder = useVaultSessionIdentityScope();
  const folder = useArrivingVaultIdentityScope() ?? sessionFolder;
  const chooseAgain = useCallback(({ slug }: ChosenConcept) => writeAddress({ slug }), [writeAddress]);
  const { runManualWrite } = useManualWriteUndo({ vault: localVault, folder, expectRemoval, chooseAgain, toast, t: tMap });

  const [deleteTarget, setDeleteTarget] = useState<DeleteDocTarget | null>(null);
  const handleDeleteCurrent = useCallback(() => {
    if (!canEditCurrent || !selectedSlug) return;
    const doc = manifest.docs.find((d) => d.slug === selectedSlug);
    if (!doc) return;
    toast.dismiss();
    setDeleteTarget({
      slug: doc.slug,
      title: resolveLocaleDisplayName(doc.frontmatter, locale, doc.title),
      mtime: doc.mtime,
      referrers: referrersOf(doc.slug),
    });
  }, [canEditCurrent, selectedSlug, manifest, locale, referrersOf, toast]);
  const confirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    const { slug, mtime: expectedMtime } = deleteTarget;
    if (slug === selectedSlug) takeSelected('delete');
    try {
      await writeTouching([slug], () =>
        runManualWrite({
          slug,
          name: deleteTarget.title,
          write: () => localVault.deleteDoc(slug, { expectedMtime }).then(() => null),
          chosen: { slug },
          message: tMap('conceptEdit.deleted', { name: deleteTarget.title }),
        }),
      );
    } catch (error) {
      takeSelected(null);
      throw error;
    }
    setDeleteTarget(null);
    writeAddress({ slug: null });
    replaceInLists(slug, null);
  }, [deleteTarget, localVault, selectedSlug, takeSelected, writeAddress, replaceInLists, writeTouching, runManualWrite, tMap]);

  const [renameTarget, setRenameTarget] = useState<RenameDocTarget | null>(null);
  const handleRenameCurrent = useCallback(() => {
    if (!canEditCurrent || !selectedSlug) return;
    const doc = manifest.docs.find((d) => d.slug === selectedSlug);
    if (!doc) return;
    toast.dismiss();
    setRenameTarget({
      slug: doc.slug,
      title: resolveLocaleDisplayName(doc.frontmatter, locale, doc.title),
      referrerCount: referrersOf(doc.slug).length,
    });
  }, [canEditCurrent, selectedSlug, manifest, locale, referrersOf, toast]);
  const confirmRename = useCallback(
    async (nextSlug: string) => {
      if (!renameTarget) return;
      const expectedMtime = manifest.docs.find((d) => d.slug === renameTarget.slug)?.mtime;
      await moveDoc(renameTarget.slug, nextSlug, { expectedMtime });
      setRenameTarget(null);
    },
    [renameTarget, manifest, moveDoc],
  );
  // macOS and Windows keep one file for `Auth.md` and `auth.md`.
  const isSlugTaken = useCallback(
    (slug: string) => {
      const wanted = slug.toLowerCase();
      return manifest.docs.some((d) => d.slug.toLowerCase() === wanted);
    },
    [manifest],
  );

  const handleScaffoldOntologyStarter = useCallback(async () => {
    const result = await localVault.scaffoldOntology(locale);
    rememberRecent('README');
    setAdvancedOpen(false);
    toast.show(
      t('dialog.ontologyStarterDone', {
        concepts: result.markdownCreated,
        configs: result.agentConfigCreated,
        skipped: result.skipped,
      }),
      'success',
    );
    void navigate(generalDocsAddress('README'));
    return result;
  }, [
    locale,
    localVault,
    rememberRecent,
    generalDocsAddress,
    navigate,
    setAdvancedOpen,
    t,
    toast,
  ]);

  const [newDocKindDialogOpen, setNewDocKindDialogOpen] = useState(false);
  const handleOpenNewDocDialog = useCallback(() => {
    if (!canEditCurrent) return;
    closePopovers();
    setNewDocKindDialogOpen(true);
  }, [canEditCurrent, closePopovers]);
  const [pendingSimilarDoc, setPendingSimilarDoc] = useState<{
    node: NewNodeRequest;
    match: SimilarDocMatch;
  } | null>(null);
  const commitCreateDoc = useCallback(
    async (node: NewNodeRequest) => {
      const slug = await editorSlug(node.title, node.kind);
      await runManualWrite({
        slug,
        name: node.title,
        write: async () => (await localVault.createNodeDoc(node)).text,
        message: tMap('createNode.toastCreated', { name: node.title }),
      });
      rememberRecent(slug);
      setWriteOnOpen(slug);
      writeAddress({ slug }, { addsHistoryEntry: true });
    },
    [localVault, writeAddress, rememberRecent, setWriteOnOpen, runManualWrite, tMap],
  );
  const handleCreateNewDocWithKind = useCallback(
    async (kind: NewDocKind, title: string, domain?: string): Promise<string | undefined> => {
      // As the map writes it: the name in the language it was typed in, and the person as its author.
      const node: NewNodeRequest = { kind, title, ...(domain ? { domain } : {}), displayNames: [{ locale, name: title }], createdBy: 'human' };
      let slug: string;
      try {
        slug = await editorSlug(title, kind);
      } catch {
        return t('dialog.invalidSlug');
      }
      if (manifest.docs.some((d) => d.slug === slug)) {
        return t('dialog.renameAlreadyExists', { slug });
      }
      const similar = await similarDocumentWithin(searchRevision, title, kind, NEAR_TITLE_WAIT_MS);
      const similarDoc = similar ? manifest.docs.find((d) => d.slug === similar.slug) : undefined;
      if (similarDoc) {
        setPendingSimilarDoc({ node, match: { slug: similarDoc.slug, title: similarDoc.title } });
        return;
      }
      try {
        await commitCreateDoc(node);
      } catch (error) {
        return createFailedText(error);
      }
      return undefined;
    },
    [manifest, commitCreateDoc, createFailedText, locale, t, searchRevision],
  );
  const openPendingSimilarDoc = useCallback(() => {
    if (!pendingSimilarDoc) return;
    const targetSlug = pendingSimilarDoc.match.slug;
    setPendingSimilarDoc(null);
    writeAddress({ slug: targetSlug }, { addsHistoryEntry: true });
  }, [pendingSimilarDoc, writeAddress]);
  const createPendingDocAnyway = useCallback(() => {
    if (!pendingSimilarDoc) return;
    const { node } = pendingSimilarDoc;
    setPendingSimilarDoc(null);
    void commitCreateDoc(node).catch((error: unknown) => {
      toast.show(createFailedText(error), 'error');
    });
  }, [pendingSimilarDoc, commitCreateDoc, toast, createFailedText]);

  const handleInsertToc = useCallback(async () => {
    if (!canEditCurrent || !selectedSlug) return;
    if (typeof window === 'undefined') return;
    const doc = manifest.docs.find((d) => d.slug === selectedSlug);
    if (!doc) return;
    const fh = localVault.fileHandles.get(selectedSlug);
    if (!fh) {
      toast.show(t('dialog.notLocalFile'), 'error');
      return;
    }
    try {
      // Asked anew, so a pending detail is never taken for "no headings".
      const { notes } = await askOpenFolder((at) => askValidation(at, { type: 'noteDetails', slugs: [selectedSlug] }));
      const file = await fh.getFile();
      const raw = await readStrictUtf8Text(file, `${selectedSlug}.md`);
      const oldToc = OLD_TOC.exec(raw)?.[0] ?? '';
      const listed = (notes[0]?.headings ?? []).filter((h) => h.depth >= 2 && h.depth <= 3);
      // The old table's own title is no heading of the document.
      const ownTitle = /^## (.+?)\s*$/m.exec(oldToc)?.[1];
      const ownAt = listed.findIndex((h) => h.depth === 2 && h.text === ownTitle);
      const headings = listed.filter((_, index) => index !== ownAt);
      if (headings.length === 0) {
        toast.show(t('dialog.noHeadings'), 'info');
        return;
      }
      const tocLines = headings.map((h) => {
        const indent = h.depth === 3 ? '  ' : '';
        return `${indent}- [${h.text}](#${h.slug})`;
      });
      const tocBlock = [
        '<!-- toc:start -->',
        `## ${t('dialog.tocHeading')}`,
        '',
        ...tocLines,
        '<!-- toc:end -->',
      ].join('\n');
      const stripped = raw.replace(oldToc, '');
      const bodyAt = bodyStartOffset(stripped);
      const insertAfter = bodyAt + (TITLE_LINE.exec(stripped.slice(bodyAt))?.[0].length ?? 0);
      const head = stripped.slice(0, insertAfter);
      const body = stripped.slice(insertAfter);
      const next = `${head}${tocBlock}\n\n${body}`;
      const name = resolveLocaleDisplayName(doc.frontmatter, locale, doc.title);
      await runManualWrite({
        slug: selectedSlug,
        name,
        write: async () => {
          const left = await localVault.saveDoc(selectedSlug, next, { expectedText: raw });
          return left === raw ? false : left;
        },
        message: t('dialog.tocInserted', { name }),
      });
    } catch (error) {
      toast.show(
        error instanceof VaultConflictError
          ? t('dialog.vaultConflict')
          : failureSentence(error, t('dialog.tocFailed')).sentence,
        'error',
      );
    }
  }, [askOpenFolder, canEditCurrent, selectedSlug, manifest, localVault, locale, runManualWrite, t, toast, failureSentence]);

  const handleExportDocHtml = useCallback(() => {
    if (!selectedSlug || typeof window === 'undefined') return;
    const doc = manifest.docs.find((d) => d.slug === selectedSlug);
    if (!doc) return;
    const article = document.querySelector('[data-docs-viewer]');
    if (!article) {
      toast.show(t('dialog.notRendered'), 'info');
      return;
    }
    const title = resolveLocaleDisplayName(doc.frontmatter, locale, doc.title);
    void saveTextFile({
      fileName: `${doc.slug.replace(/\//g, '-')}.html`,
      text: buildDocsVaultPopoutHtml(title, standaloneArticle(article, title)),
    });
  }, [selectedSlug, manifest, locale, saveTextFile, t, toast]);

  const domainOptions = useMemo(
    () =>
      manifest.docs
        .filter((d) => d.frontmatter?.kind === 'domain')
        .map((d) => ({
          slug: d.slug,
          title: resolveLocaleDisplayName(d.frontmatter, locale, d.title),
        }))
        .sort((a, b) => nameOrder(locale)(a.title, b.title)),
    [locale, manifest],
  );
  /** The domain a new concept most likely goes in: the open one, or the open document's own. */
  const openDomain = useMemo(() => {
    if (!selectedDoc) return null;
    const named = selectedDoc.frontmatter?.kind === 'domain' ? selectedDoc.slug : selectedDoc.frontmatter?.domain;
    return domainOptions.find(({ slug }) => slug === named || slug === `domains/${String(named)}`)?.slug ?? null;
  }, [domainOptions, selectedDoc]);
  const docDisplayName = useCallback(
    (slug: string) => {
      const doc = docsBySlug.get(slug);
      return doc ? resolveLocaleDisplayName(doc.frontmatter, locale, doc.title) : slug;
    },
    [docsBySlug, locale],
  );
  const joinDocNames = useCallback(
    (slugs: readonly string[]) => {
      const shown = slugs.slice(0, REFERRER_NAMES_SHOWN).map(docDisplayName).join(', ');
      return slugs.length > REFERRER_NAMES_SHOWN
        ? `${shown}${t('frontmatterBlock.referrerLists.namesMore', { count: slugs.length - REFERRER_NAMES_SHOWN })}`
        : shown;
    },
    [docDisplayName, t],
  );
  const kindChangeReferrers = useCallback(
    async (newKind: string, newSlug: string) => {
      if (!selectedDoc) return [];
      const report = await localVault.previewKindChange(selectedDoc.slug, newSlug, newKind);
      return report.referrers
        .filter((row) => row.moved.length > 0 || row.kept.length > 0)
        .map((row) => ({ slug: row.slug, moved: row.moved, kept: row.kept, name: docDisplayName(row.slug) }));
    },
    [selectedDoc, localVault, docDisplayName],
  );
  const showKindChangeReceipt = useCallback(
    (report: ReferrerRewriteReport) => {
      const receipt = kindChangeReceipt(report);
      if (!receipt) return;
      const list = (key: string | null) => (key ? referrerListName(key) : '');
      const sentences: string[] = [];
      if (receipt.moved.slugs.length > 0) {
        const args = {
          count: receipt.moved.slugs.length,
          names: joinDocNames(receipt.moved.slugs),
          to: list(receipt.moved.to),
          from: list(receipt.moved.from),
        };
        sentences.push(
          receipt.moved.from
            ? t('frontmatterBlock.referrerLists.movedReceipt', args)
            : t('frontmatterBlock.referrerLists.movedReceiptMixed', args),
        );
      }
      if (receipt.kept.slugs.length > 0) {
        sentences.push(
          t('frontmatterBlock.referrerLists.keptReceipt', {
            count: receipt.kept.slugs.length,
            names: joinDocNames(receipt.kept.slugs),
          }),
        );
      }
      if (receipt.failed.slugs.length > 0) {
        sentences.push(
          t('frontmatterBlock.referrerLists.failedReceipt', {
            count: receipt.failed.slugs.length,
            names: joinDocNames(receipt.failed.slugs),
          }),
        );
      }
      const description =
        sentences.length > 1
          ? sentences.slice(1).join(' ')
          : receipt.moved.slugs.length > 0
            ? t('frontmatterBlock.referrerLists.movedEffect', {
                count: receipt.moved.slugs.length,
                to: list(receipt.moved.to),
              })
            : undefined;
      toast.show(sentences[0], receipt.tone, undefined, description ? { description } : undefined);
    },
    [t, joinDocNames, referrerListName, toast],
  );
  // The form shows a rejection in place, so no toast. A kind change also moves the file to
  // its new kind folder and rewrites every referrer's list.
  const handlePatchDocFrontmatter = useCallback(
    async (patch: DocFrontmatterPatch) => {
      if (!selectedDoc) return;
      const updates: Record<string, string | null> = {};
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) updates[key] = value;
      }
      const currentKind =
        typeof selectedDoc.frontmatter?.kind === 'string' ? selectedDoc.frontmatter.kind.trim() : null;
      const newKind = updates.kind && updates.kind !== currentKind ? updates.kind : null;
      const expectedMtime = selectedDoc.mtime;
      if (!newKind) {
        await localVault.updateFrontmatter(selectedDoc.slug, updates, { expectedMtime });
        return;
      }
      const moveTarget = reclassifyMoveTarget(selectedDoc.slug, currentKind, newKind);
      showKindChangeReceipt(
        moveTarget
          ? await moveDoc(selectedDoc.slug, moveTarget, { expectedMtime, frontmatterUpdates: updates })
          : await localVault.reclassifyDoc(selectedDoc.slug, updates, { expectedMtime }),
      );
    },
    [selectedDoc, localVault, moveDoc, showKindChangeReceipt],
  );
  const handleMoveToKindFolder = useCallback(
    (target: string) => {
      if (!selectedDoc) return;
      moveDoc(selectedDoc.slug, target, { expectedMtime: selectedDoc.mtime }).catch((error: unknown) => {
        toast.show(
          error instanceof VaultConflictError
            ? t('dialog.vaultConflict')
            : failureSentence(error, t('dialog.moveFailed')).sentence,
          'error',
        );
      });
    },
    [selectedDoc, moveDoc, toast, t, failureSentence],
  );
  /** Saves the document as it is: the writer gives an id to one that has none, which no Undo takes away again. */
  const handleGiveUid = useCallback(async () => {
    if (!selectedDoc) return;
    try {
      const file = await localVault.fileHandles.get(selectedDoc.slug)?.getFile();
      if (!file) throw new Error(`no file handle for "${selectedDoc.slug}"`);
      const text = await readStrictUtf8Text(file, `${selectedDoc.slug}.md`);
      await localVault.saveDoc(selectedDoc.slug, text, { expectedText: withoutByteOrderMark(text) });
      toast.show(t('frontmatterBlock.uidGiven'), 'success', undefined, {
        description: resolveLocaleDisplayName(selectedDoc.frontmatter, locale, selectedDoc.title),
      });
    } catch (error) {
      toast.show(
        error instanceof VaultConflictError ? t('dialog.vaultConflict') : failureSentence(error, t('frontmatterBlock.uidNotGiven')).sentence,
        'error',
      );
    }
  }, [selectedDoc, localVault, locale, toast, t, failureSentence]);
  return {
    isMoving,
    deleteTarget,
    setDeleteTarget,
    handleDeleteCurrent,
    confirmDelete,
    renameTarget,
    setRenameTarget,
    handleRenameCurrent,
    confirmRename,
    isSlugTaken,
    handleScaffoldOntologyStarter,
    newDocKindDialogOpen,
    setNewDocKindDialogOpen,
    handleOpenNewDocDialog,
    pendingSimilarDoc,
    handleCreateNewDocWithKind,
    openPendingSimilarDoc,
    createPendingDocAnyway,
    handleInsertToc,
    handleExportDocHtml,
    domainOptions,
    openDomain,
    kindChangeReferrers,
    handlePatchDocFrontmatter,
    handleMoveToKindFolder,
    handleGiveUid,
  };
}
