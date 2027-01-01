import { remarkSectionHeadings } from '@/shared/lib/vault-document/concept-sections';
import { useSectionHeading } from '@/shared/lib/vault-document/use-section-heading';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useTranslations } from 'use-intl';
import {
  docsVaultAddress,
  type VaultDoc,
} from '@/entities/docs-vault';
import { cn } from '@/shared/lib/cn';
import { toErrorMessage } from '@/shared/lib/failures/error-message';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { sourceCitations } from '@/shared/lib/library/citation-tree';
import { ownSourceOf } from '@/shared/lib/library/citation-words';
import { normalizeOriginalPaths, rewriteWikilinks } from '@/shared/lib/library/source-citation';
import { plainHeadingText } from '@/shared/lib/vault-document/heading-anchor';
import { readNoteText } from '@/shared/lib/vault-folder/native-vault/tauri-note-texts';
import { readerTree, type WikiSectionWords } from '../lib/viewer/reader-tree';
import { wikiSectionLabels } from '@/shared/lib/library/wiki-sections';
import { remarkHeadingAnchors, remarkWithoutComments, remarkWithoutTitle } from '../lib/viewer/remark-heading-anchors';
import { remarkAnswers, type DocumentAnswerMarks } from '../lib/viewer/remark-answers';
import { remarkInset, type InsetPlace } from '../lib/viewer/remark-inset';
import { isRetainedAnswerPath } from '@/features/library';
import { topologyProjectAddress } from '@/entities/project';
import { FailureDetails } from '@/shared/ui/status/failure-details';
import { createMatchHighlighter } from './viewer/create-match-highlighter';
import { createMarkdownComponents } from './viewer/create-markdown-components';
import { InsetContext } from './viewer/InsetSeat';
import type { ViewerCitation } from './viewer/render-markdown-link';
import type { AppAddress } from '@/shared/lib/navigation/app-address';

interface Props {
  doc: VaultDoc;
  vaultSlugs: Set<string>;
  onNavigate: (slug: string) => void;
  getDocAddress?: (slug: string, hash?: string) => AppAddress;
  getProjectAddress?: (slug: string) => AppAddress;
  getDocContent?: (slug: string) => Promise<string>;
  /** Text the person typed and has not saved, drawn instead of the file's. */
  unsavedText?: string | null;
  highlightQuery?: string;
  resolveImage?: (path: string) => Promise<string | null>;
  knownOriginalPaths?: ReadonlySet<string>;
  onSourceNavigate?: (path: string, anchor?: string) => void;
  /** The parent draws the body's first `# ` line as the page's title, so the body starts after it,
   * and what follows the body. */
  titleDrawnAbove?: boolean;
  /**
   * Called once a body is painted, or with null when it failed. `title` is the
   * body's first `# ` line in plain text, `titled` whether it has one. `citations` counts the citations
   * the Library reader drew, per NFC path: one inside a comment or a code block is not drawn.
   */
  onBodyPainted?: (body: { titled: boolean; title: string | null; text: string } | null, citations: ReadonlyMap<string, number>) => void;
  /**
   * Titles by NFC slug, from the listing the parent already holds. When given, an unlabelled
   * wikilink says its target's title (a concept's with its kind glyph), a link to this page is
   * plain text, and a link to nothing keeps its written path and says it is missing.
   */
  linkTargets?: ReadonlyMap<string, { title: string; kind: string | null }>;
  onConceptNavigate?: (slug: string) => void;
  /**
   * When given, a source citation's press hands its resolution and its button here instead of
   * navigating, and a citation to a file the folder lacks is a press too. The path is still
   * only the allow-listed one; a missing citation carries `path: null`.
   */
  onCitationPress?: (citation: ViewerCitation, button: HTMLButtonElement) => void;
  markSourceLines?: boolean;
  /**
   * A file an agent reads rather than a document of the map, on ground its host lays out: its headings
   * stay as written, and links, pictures, code words and tables are text alone, with nothing to press.
   */
  isPlainText?: boolean;
  /** A block of the page itself that stands in the text, and over the notice when the text cannot be read. */
  inset?: { place: InsetPlace; block: ReactNode };
  /** The question the page asks about, and the answers it tells apart in the text. Keep it stable: a new one draws the text again. */
  answers?: DocumentAnswerMarks | null;
}

export function DocsVaultViewer({
  doc,
  vaultSlugs,
  onNavigate,
  getDocAddress = defaultDocAddress,
  // Map links point to /topology; a locale-less root redirect would drop the query.
  getProjectAddress = topologyProjectAddress,
  getDocContent,
  unsavedText = null,
  highlightQuery,
  resolveImage,
  knownOriginalPaths,
  onSourceNavigate,
  titleDrawnAbove = false,
  onBodyPainted,
  linkTargets,
  onConceptNavigate,
  onCitationPress,
  markSourceLines = false,
  isPlainText = false,
  inset,
  answers = null,
}: Props) {
  const t = useTranslations('vaultWidgets.viewer');
  const libraryT = useTranslations('library');
  const tFailure = useTranslations('agentTalk.trouble');
  const reducedMotion = usePrefersReducedMotion();
  /*
   * A body already read once arrives painted: the memory key carries mtime
   * (`shared/lib/navigation/route-arrival-memory.ts`), so an edited file is read again. The read below still
   * runs and replaces it.
   */
  const [read, setRead] = useArrivalMemory<{ body: string; title: string | null } | null>(
    `docs-vault-body:${doc.slug}:${unsavedText === null ? doc.mtime ?? 0 : 'unsaved'}`,
    null,
  );
  // An edit elsewhere changes the key while the page is open: the last body stays until the next arrives.
  const [painted, setPainted] = useState(read);
  if (read !== null && read !== painted) setPainted(read);
  const raw = (read ?? painted)?.body ?? null;
  const title = (read ?? painted)?.title ?? null;
  const failureSentence = useFailureSentence();
  const [error, setError] = useState<{ thrown: unknown } | null>(null);
  const showSkeleton = useDelayedVisible(raw === null && error === null);
  const intent = useFocusIntent();
  const scrollToAnchor = useCallback(
    (anchor: string) => intent.scroll(() => document.getElementById(anchor), { behavior: reducedMotion ? 'auto' : 'smooth' }),
    [intent, reducedMotion],
  );

  // The marks are drawn in the commit that brings the body, so the first is there for this effect.
  useEffect(() => {
    if (!raw || !highlightQuery) return;
    document.querySelector<HTMLElement>('[data-docs-viewer] mark.docs-match')?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'center',
    });
  }, [raw, highlightQuery, reducedMotion]);

  // Remounted through key={doc.slug}, so no reset is needed here. `doc.mtime` is the only sign of an
  // edit: a partial folder update keeps the handles, and with them `getDocContent`.
  useEffect(() => {
    // No reader yet: the folder's files have not arrived, and the effect runs again when they do.
    if (!getDocContent) return;
    let cancelled = false;
    (unsavedText === null ? getDocContent(doc.slug) : Promise.resolve(unsavedText))
      .then(readNoteText)
      .then((note) => {
        if (cancelled) return;
        /* The body as the question desk reads it (BOM and CRLF normalised), so a claim's line agrees. */
        let cleaned = note.body;
        /*
         * Wikilinks become standard links with a sentinel the `a` component catches. The sentinel
         * must not look like a URL scheme, or react-markdown's `defaultUrlTransform` empties the
         * href (`tests/contract/security/wikilink-url-scheme.contract.test.ts`).
         */
        cleaned = rewriteWikilinks(cleaned);
        setRead({ body: cleaned, title: note.firstHeading === null ? null : plainHeadingText(note.firstHeading) });
        setError(null);
      })
      .catch((caughtError) => {
        if (cancelled) return;
        setError({ thrown: caughtError });
      });
    return () => {
      cancelled = true;
    };
  }, [doc.slug, doc.mtime, getDocContent, setRead, unsavedText]);

  const drawnCitations = useRef<ReadonlyMap<string, number>>(NO_CITATIONS);
  useLayoutEffect(() => {
    if (raw !== null) onBodyPainted?.({ titled: title !== null, title, text: raw }, drawnCitations.current);
    else if (error !== null) onBodyPainted?.(null, NO_CITATIONS);
  }, [raw, title, error, onBodyPainted]);

  const highlightChildren = useMemo(() => createMatchHighlighter(highlightQuery), [highlightQuery]);

  /** NFC copy of the vault slugs, built once; raw `vaultSlugs` misses NFD Hangul slugs. */
  const normalizedVaultSlugs = useMemo(
    () => new Set([...vaultSlugs].map((slug) => slug.normalize('NFC'))),
    [vaultSlugs],
  );
  /**
   * Source paths are looked up by their decoded NFC form, while the callback receives
   * the exact path supplied by the parent so a macOS NFD path still selects its row.
   */
  const normalizedOriginalPaths = useMemo(
    () => normalizeOriginalPaths(knownOriginalPaths),
    [knownOriginalPaths],
  );

  /*
   * One renderer per set of inputs: `react-markdown` takes each entry as a component type, so a fresh
   * object on every parent render would remount every link and citation in the body.
   */
  const components = useMemo(
    () => createMarkdownComponents({
      link: {
        docSlug: doc.slug,
        t,
        libraryT,
        vaultSlugs,
        normalizedVaultSlugs,
        normalizedOriginalPaths,
        scrollToAnchor,
        getDocAddress,
        getProjectAddress,
        onNavigate,
        onSourceNavigate,
        onCitationPress,
        onConceptNavigate,
        linkTargets,
      },
      highlightChildren,
      markSourceLines,
      resolveImage,
      isPlainText,
    }),
    [
      doc.slug, getDocAddress, getProjectAddress, highlightChildren, isPlainText, libraryT, linkTargets,
      markSourceLines, normalizedOriginalPaths, normalizedVaultSlugs, onCitationPress,
      onConceptNavigate, onNavigate, onSourceNavigate, resolveImage, scrollToAnchor, t,
      vaultSlugs,
    ],
  );
  const sectionWords = useMemo<WikiSectionWords>(() => ({
    labels: wikiSectionLabels(libraryT),
    empty: isRetainedAnswerPath(doc.slug) ? null : libraryT('wiki.sectionEmpty'),
  }), [doc.slug, libraryT]);
  const ownSource = ownSourceOf(doc.slug, doc.frontmatter?.sources);
  const isLibraryReader = linkTargets !== undefined;
  const sectionHeading = useSectionHeading(raw);
  /* Only the Library reader names sections and joins page links; every surface words its citations. */
  const insetPlace = inset?.place;
  const remarkPlugins = useMemo(
    () => [
      remarkGfm,
      remarkHeadingAnchors,
      ...(isLibraryReader ? [() => readerTree((counts) => { drawnCitations.current = counts; }, sectionWords)] : []),
      ...(isPlainText ? [] : [remarkWithoutComments, () => remarkSectionHeadings(sectionHeading)]),
      // The anchors are counted before the title goes, so the other headings keep theirs.
      ...(titleDrawnAbove ? [[remarkWithoutTitle, isLibraryReader ? doc.title : undefined] as [typeof remarkWithoutTitle, string | undefined]] : []),
      ...(answers ? [() => remarkAnswers(answers)] : []),
      ...(insetPlace ? [() => remarkInset(insetPlace)] : []),
      () => sourceCitations({ ownSource, keepsWithWord: !highlightQuery, t: libraryT }),
    ],
    [answers, doc.title, highlightQuery, insetPlace, isLibraryReader, isPlainText, libraryT, ownSource, sectionHeading, sectionWords, titleDrawnAbove],
  );
  const rendered = useMemo(
    () => (raw === null ? null : (
      <ReactMarkdown remarkPlugins={remarkPlugins} components={components}>
        {raw}
      </ReactMarkdown>
    )),
    [components, raw, remarkPlugins],
  );

  const columnClass = isPlainText ? "[--measure-prose:none] [&>:first-child]:mt-0" : titleDrawnAbove
    ? "mx-auto max-w-[var(--measure-doc-column)] px-10 pt-3"
    : "mx-auto max-w-[var(--measure-doc-column)] px-10 py-10";

  if (error) {
    const read = failureSentence(error.thrown, t('loadFailed'));
    const failed = (
      <div data-testid="docs-viewer-failed" className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-body text-[color:var(--color-text-secondary)]">{t('loadFailed')}</p>
        {read.code !== null ? <p className="max-w-prose text-balance break-keep text-body text-[color:var(--color-text-tertiary)]">{read.sentence}</p> : null}
        <FailureDetails label={tFailure('details')} raw={toErrorMessage(error.thrown)} className="max-w-prose" />
      </div>
    );
    return inset ? <div className={columnClass}>{inset.block}{failed}</div> : failed;
  }
  if (raw === null) {
    if (!showSkeleton) return <div className={columnClass} aria-hidden />;
    return (
      <div className={cn(columnClass, 'flex flex-col gap-3')} role="status" aria-label={t('loadingLabel')}>
        <div className="h-3 w-2/3 animate-pulse rounded-micro bg-[color:var(--color-border-soft)]" aria-hidden />
        <div className="h-3 w-1/2 animate-pulse rounded-micro bg-[color:var(--color-overlay-2)]" aria-hidden />
        <div className="h-3 w-5/6 animate-pulse rounded-micro bg-[color:var(--color-overlay-2)]" aria-hidden />
      </div>
    );
  }
  return (
    <article
      data-docs-viewer
      className={columnClass}
    >
      <InsetContext value={inset?.block ?? null}>{rendered}</InsetContext>
    </article>
  );
}

/** Module-level, so the default never changes identity between renders. */
function defaultDocAddress(slug: string, hash?: string): AppAddress {
  return docsVaultAddress({ slug, hash });
}


const NO_CITATIONS: ReadonlyMap<string, number> = new Map();
