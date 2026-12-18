import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { type LocalVaultState } from "@/entities/vault-session";
import { useAdoptDocumentText, useDocumentDetail } from "@/features/document-detail";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import type { LibraryOriginalLink, VaultDoc, VaultManifest } from "@/entities/docs-vault";
import { isRetainedAnswerPath, type LibraryUiModel } from "@/features/library";
import { useBackToTop, useDocReadingScrollSpy } from "@/widgets/doc-reading-pane";
import { vaultImageUrl } from "@/shared/lib/library/vault-image-url";
import { WIKI_SECTION_MESSAGE_KEYS } from "@/shared/lib/library/wiki-page-schema";
import { useCitedPassage } from "../../lib/sources/use-cited-passage";
import { useSourceOutline } from "../../lib/sources/use-source-outline";
import { useAnswerHistory } from "../../lib/questions/use-answer-history";
import { advisoryReportSlugs } from "../check-report/check-report-outline";
import { useWikiReaderFacts } from "./use-wiki-reader-facts";
import type { LibrarySelection } from "../library-selection";

export function useLibraryReader({
  reducedMotion, localVault, nativeVaultRootPath, manifest, hasFolder, selected, sourceCitation, docs, model, locale,
}: {
  reducedMotion: boolean;
  locale: string;
  localVault: Pick<LocalVaultState, 'fileHandles' | 'imageHandles'>;
  nativeVaultRootPath: string | null;
  manifest: VaultManifest | null;
  hasFolder: boolean;
  selected: LibrarySelection;
  sourceCitation: { path: string; anchor?: string } | null;
  docs: VaultDoc[];
  model: LibraryUiModel;
}) {
  const opened = selected;
  const selectedWikiDoc = useMemo(() => {
    if (opened?.kind !== "wiki") return null;
    return manifest?.docs.find((doc) => doc.slug === opened.slug) ?? null;
  }, [manifest, opened]);
  const selectedPage = selectedWikiDoc ? model.pagesBySlug.get(selectedWikiDoc.slug) : undefined;
  const selectedOriginals = useMemo<readonly LibraryOriginalLink[]>(() => {
    if (!selectedPage || selectedPage.sourcePaths.length === 0) return EMPTY_ORIGINALS;
    const states = new Map(model.sources.map((row) => [row.path, row.state] as const));
    return selectedPage.sourcePaths.map((path) => ({ path, name: path.split("/").pop() || path, state: states.get(path) ?? null }));
  }, [model.sources, selectedPage]);
  const selectedSource = useMemo(() => {
    if (opened?.kind !== "source") return null;
    return model.sources.find((row) => row.path === opened.path) ?? null;
  }, [model.sources, opened]);
  const citedPassage = useCitedPassage({
    citation: sourceCitation?.path === selectedSource?.path ? sourceCitation : null,
    rootPath: nativeVaultRootPath,
    mtime: selectedSource?.mtime,
    enabled: hasFolder && selectedSource !== null,
  });
  const sourceOutlineState = useSourceOutline({
    path: selectedSource?.path ?? null,
    rootPath: nativeVaultRootPath,
    mtime: selectedSource?.mtime,
    enabled: hasFolder,
  });
  const selectedAnswer = selectedWikiDoc && isRetainedAnswerPath(selectedWikiDoc.slug) ? selectedWikiDoc : null;
  const answerHistory = useAnswerHistory(selectedAnswer, docs, model.pageFacts);
  const answerRefreshButtonRef = useRef<HTMLButtonElement>(null);
  const pendingAnswerFocus = useRef<string | null>(null);
  useEffect(() => {
    const target = pendingAnswerFocus.current;
    if (!target) return;
    if (opened?.kind !== 'wiki' || opened.slug !== target) {
      pendingAnswerFocus.current = null;
      return;
    }
    if (selectedAnswer?.slug !== target) return;
    const frame = requestAnimationFrame(() => {
      answerRefreshButtonRef.current?.focus();
      pendingAnswerFocus.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [opened, selectedAnswer?.slug]);

  const { articleScrollRef, activeHeadingSlug, setActiveHeadingSlug } = useDocReadingScrollSpy(
    selectedWikiDoc?.slug ?? null,
    "local",
  );
  const backToTop = useBackToTop(articleScrollRef, selectedWikiDoc?.slug ?? null);
  const reportSpy = useDocReadingScrollSpy(opened?.kind === "report" ? "library:report" : null, "report");
  const reportBackToTop = useBackToTop(reportSpy.articleScrollRef, opened?.kind === "report" ? "library:report" : null);
  const [reportAdvisoryOpen, setReportAdvisoryOpen] = useState(false);
  const pendingReportJumpRef = useRef<string | null>(null);
  const jumpToReportSection = useCallback(
    (slug: string) => {
      document.getElementById(slug)?.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
      reportSpy.setActiveHeadingSlug(slug);
    },
    [reducedMotion, reportSpy],
  );
  const advisorySlugs = useMemo(() => advisoryReportSlugs(model.structural), [model.structural]);
  const handleReportHeadingNavigate = useCallback(
    (slug: string) => {
      if (advisorySlugs.has(slug) && !reportAdvisoryOpen) {
        pendingReportJumpRef.current = slug;
        reportSpy.setActiveHeadingSlug(slug);
        setReportAdvisoryOpen(true);
        return;
      }
      jumpToReportSection(slug);
    },
    [advisorySlugs, jumpToReportSection, reportAdvisoryOpen, reportSpy],
  );
  useEffect(() => {
    const slug = pendingReportJumpRef.current;
    if (!slug || !reportAdvisoryOpen) return;
    pendingReportJumpRef.current = null;
    jumpToReportSection(slug);
  }, [jumpToReportSection, reportAdvisoryOpen]);
  const selectedHeadings = useDocumentDetail(selectedWikiDoc)?.headings;
  const libraryT = useTranslations("library");
  const outlineHeadings = useMemo(() => {
    const headings = (selectedHeadings ?? [])
      .filter((heading) => heading.depth >= 2 && heading.depth <= 3)
      .map((heading) => {
        const key = heading.depth === 2 ? WIKI_SECTION_MESSAGE_KEYS[heading.text.trim() as keyof typeof WIKI_SECTION_MESSAGE_KEYS] : undefined;
        return key ? { ...heading, text: libraryT(`wiki.newPageSection.${key}`) } : heading;
      });
    const totals = new Map<string, number>();
    for (const heading of headings) totals.set(heading.text, (totals.get(heading.text) ?? 0) + 1);
    const seen = new Map<string, number>();
    return headings.map((heading) => {
      const occurrence = (seen.get(heading.text) ?? 0) + 1;
      seen.set(heading.text, occurrence);
      return { ...heading, duplicate: (totals.get(heading.text) ?? 0) > 1, occurrence };
    });
  }, [libraryT, selectedHeadings]);
  const handleHeadingNavigate = useCallback(
    (slug: string) => {
      document.getElementById(slug)?.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
      setActiveHeadingSlug(slug);
    },
    [reducedMotion, setActiveHeadingSlug],
  );

  const vaultSlugs = useMemo(
    () => new Set((manifest?.docs ?? []).map((doc) => doc.slug)),
    [manifest],
  );
  const facts = useWikiReaderFacts({
    docs: manifest?.docs ?? EMPTY_ORIGINALS, locale, page: selectedWikiDoc, originals: selectedOriginals,
    describes: selectedPage?.describes ?? EMPTY_ORIGINALS,
    hashes: model.hashes,
  });
  const latestAdopt = useLatestRef(useAdoptDocumentText());
  const latestWikiDoc = useLatestRef(selectedWikiDoc);
  // The open page's outline derives from the body read, so the two arrive in the same frame.
  const getDocContent = useMemo<((slug: string) => Promise<string>) | undefined>(() => {
    if (localVault.fileHandles.size === 0) return undefined;
    const handles = localVault.fileHandles;
    return (slug: string) => {
      const file = handles.get(slug);
      if (!file) return Promise.reject(new Error(`Local vault: no file handle for "${slug}"`));
      const text = file.getFile().then((read) => read.text());
      if (latestWikiDoc.current?.slug === slug) latestAdopt.current(latestWikiDoc.current, text);
      return text;
    };
  }, [latestAdopt, latestWikiDoc, localVault.fileHandles]);
  const resolveImage = useMemo<((path: string) => Promise<string | null>) | undefined>(() => {
    const handles = localVault.imageHandles;
    return async (path: string) => {
      const image = handles.get(path);
      if (!image) return null;
      return vaultImageUrl(await image.getFile());
    };
  }, [localVault.imageHandles]);

  return {
    opened, selectedWikiDoc, selectedOriginals, selectedSource, citedPassage, sourceOutlineState,
    selectedAnswer, answerHistory, answerRefreshButtonRef, pendingAnswerFocus, articleScrollRef,
    activeHeadingSlug, setActiveHeadingSlug, backToTop, reportSpy, reportBackToTop,
    reportAdvisoryOpen, setReportAdvisoryOpen, pendingReportJumpRef, jumpToReportSection,
    advisorySlugs, handleReportHeadingNavigate, outlineHeadings, handleHeadingNavigate, vaultSlugs,
    getDocContent, resolveImage, ...facts,
  };
}

const EMPTY_ORIGINALS: never[] = [];
