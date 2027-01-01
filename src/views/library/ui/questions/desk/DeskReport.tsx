import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import type { LibrarySourceRow } from '@/entities/docs-vault';
import { questionDeskReportFilename, serializeQuestionDeskReport, splitQuestionDeskReportSections } from '@/features/library';
import { sourceCitations } from '@/shared/lib/library/citation-tree';
import { citedSourcePaths } from '@/shared/lib/library/citation-words';
import { decodeWikilinkSlug, normalizeOriginalPaths, parseWikilinkHref, resolveSourceCitation, rewriteWikilinks } from '@/shared/lib/library/source-citation';
import { WIKI_CITATION_ANCHOR_PATTERN } from '@/shared/lib/library/wiki-page-schema';
import { useSaveTextFile } from '@/features/save-text-file';
import { Chip } from '@/shared/ui';
import { CitationPopover, type CitationPopoverHandle, type ReaderCitation } from '@/shared/ui/citation/citation-popover';
import { PAGE_LINK_CLASS } from '@/shared/ui/citation/page-link-class';
import { SourceCitation } from '@/shared/ui/citation/source-citation';
import { MOTION, OVERLAY_RISE, OVERLAY_RISE_REDUCED, OVERLAY_SETTLED, STAGGER } from '@/shared/motion';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { latinEyebrowClass } from '@/shared/lib/locale-text/latin-eyebrow';

const VALID_SOURCE_ANCHOR = new RegExp(`^(?:${WIKI_CITATION_ANCHOR_PATTERN})$`);

/**
 * The shared rewriter keeps only what lies between the first and second `#`, so `#l5#l9` would
 * open line 5 while the export, which splits at the last `#`, names line 9. Escaping every later
 * `#` keeps the whole tail in the anchor, where the pressable check below refuses it.
 */
function keepWholeAnchor(markdown: string): string {
  return markdown.replace(/\[\[([^\]|]+?)((?:\|[^\]]+?)?)\]\]/gu, (whole, target: string, label: string) => {
    const first = target.indexOf('#');
    if (first < 0 || target.indexOf('#', first + 1) < 0) return whole;
    return `[[${target.slice(0, first + 1)}${target.slice(first + 1).replaceAll('#', '%23')}${label}]]`;
  });
}

export interface QuestionDeskReportDraft {
  question: string;
  searchId: number;
  listingVersion: string;
  vaultScope: string;
  /** What a file of it holds. */
  text: string;
  /** What is drawn in its place, where it may hold a secret. */
  shown?: string;
  coverage: string;
  limits: string;
  generatedAt: string;
}

function formatReportTimestamp(value: string, locale: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

type CitationPress = (citation: ReaderCitation, button: HTMLButtonElement) => void;

function SafeReportMarkdown({ text, cited, sources, pageTitles, onOpenPage, onCitationPress, answer = false }: {
  text: string;
  /** Every file the whole report cites, so a section names each as the others do. */
  cited: readonly string[];
  sources: readonly LibrarySourceRow[];
  pageTitles: ReadonlyMap<string, string>;
  onOpenPage: (slug: string) => void;
  onCitationPress: CitationPress;
  answer?: boolean;
}) {
  const t = useTranslations('library.questionDesk');
  const tLibrary = useTranslations('library');
  const known = useMemo(() => normalizeOriginalPaths(new Set(sources.map((source) => source.path))), [sources]);
  const remarkPlugins = useMemo(
    () => [remarkGfm, () => sourceCitations({ ownSource: null, citedElsewhere: cited, t: tLibrary })],
    [cited, tLibrary],
  );
  return <div data-report-markdown="true" className={answer
    ? 'min-w-0 text-reading leading-prose text-[color:var(--color-text-primary)]'
    : 'min-w-0 text-reading leading-prose text-[color:var(--color-text-secondary)]'} data-testid="question-desk-report-markdown">
    <ReactMarkdown skipHtml remarkPlugins={remarkPlugins} components={{
      h1: ({ children }) => <h3 className="mb-2 mt-5 text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] first:mt-0">{children}</h3>,
      h2: ({ children }) => <h3 className="mb-2 mt-5 text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] first:mt-0">{children}</h3>,
      h3: ({ children }) => <h4 className="mb-2 mt-4 text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{children}</h4>,
      p: ({ children, node }) => {
        if (!answer) return <p className="my-3 break-words">{children}</p>;
        return <p data-report-paragraph="answer" className={node?.position?.start.offset === 0
          ? 'mb-4 break-words text-display font-[var(--font-weight-strong)] leading-display text-[color:var(--color-text-primary)]'
          : 'my-3 break-words'}>{children}</p>;
      },
      ul: ({ children }) => <ul className="my-3 list-disc pl-5">{children}</ul>,
      ol: ({ children }) => <ol className="my-3 list-decimal pl-5">{children}</ol>,
      li: ({ children }) => <li className="my-1 break-words">{children}</li>,
      pre: ({ children }) => <pre className="my-3 overflow-x-auto whitespace-pre-wrap break-words">{children}</pre>,
      img: () => <span className="text-label text-[color:var(--color-text-tertiary)]">{t('report.imageUnavailable')}</span>,
      a: ({ href, children, ...rest }) => {
        const wikilink = href ? parseWikilinkHref(href) : null;
        const citation = wikilink ? resolveSourceCitation(wikilink.rawSlug, wikilink.rawAnchor, known, true) : null;
        const slug = wikilink && !citation ? decodeWikilinkSlug(wikilink.rawSlug) : null;
        const title = slug ? pageTitles.get(slug) : undefined;
        if (slug && title !== undefined) {
          return <button type="button" title={slug} onClick={() => onOpenPage(slug)} className={`inline whitespace-normal text-left ${PAGE_LINK_CLASS}`}>
            {wikilink?.labelled ? children : title}
          </button>;
        }
        if (!citation) {
          return <span title={t('report.externalUnavailable')}
            className="break-all border-b border-dashed border-[color:var(--color-border-soft)] text-[color:var(--color-text-tertiary)]">{children}</span>;
        }
        // A second `#` survives `keepWholeAnchor` inside the anchor and leaves the citation inert.
        const isPlace = Boolean(citation.anchor && !citation.anchor.includes('#') && VALID_SOURCE_ANCHOR.test(citation.anchor));
        return <SourceCitation citation={isPlace ? citation : { ...citation, status: 'missing' }} isNext={'data-citation-next' in rest} isLabelled={wikilink?.labelled === true}
          reason={isPlace ? undefined : t('report.citationUnavailable')}
          onPress={isPlace ? (button) => onCitationPress({ path: citation.path, rawPath: citation.rawPath, anchor: citation.anchor }, button) : undefined}>
          {children}
        </SourceCitation>;
      },
    }}>{rewriteWikilinks(keepWholeAnchor(text))}</ReactMarkdown>
  </div>;
}

function DraftReport({ text, sources, pageTitles, onOpenPage, onCitationPress }: {
  text: string;
  sources: readonly LibrarySourceRow[];
  pageTitles: ReadonlyMap<string, string>;
  onOpenPage: (slug: string) => void;
  onCitationPress: CitationPress;
}) {
  const locale = useLocale();
  const t = useTranslations('library.questionDesk');
  const reduced = usePrefersReducedMotion();
  const cited = useMemo(() => citedSourcePaths(text), [text]);
  const sections = useMemo(() => splitQuestionDeskReportSections(text, locale), [locale, text]);
  if (!sections) return <div data-testid="question-desk-report-raw">
    <p className="mb-3 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('report.rawFallback')}</p>
    <SafeReportMarkdown text={text} cited={cited} sources={sources} pageTitles={pageTitles} onOpenPage={onOpenPage} onCitationPress={onCitationPress} />
  </div>;
  const renderSection = (index: number) => {
    const section = sections[index]!;
    return <motion.section key={section.title} data-report-section-index={index} data-testid={`question-desk-report-section-${index}`}
      data-report-chapter-start={index === 2 ? 'true' : undefined}
      initial={reduced ? OVERLAY_RISE_REDUCED : OVERLAY_RISE} animate={OVERLAY_SETTLED}
      transition={{ ...(reduced ? MOTION.fast : MOTION.settle), delay: reduced ? 0 : index * STAGGER }}
      className={index === 0 ? 'max-w-[var(--measure-doc-column)] border-b border-[color:var(--color-border-soft)] pb-6'
        : index === 3 ? 'border-t border-[color:var(--color-border-soft)] pt-5' : ''}>
      <div data-report-section-heading="true" className={index === 0 ? 'mb-4' : 'mb-2'}>
        <h5 className={index === 0
          ? 'text-title font-[var(--font-weight-strong)] leading-title text-[color:var(--color-indigo-text-soft)]'
          : 'text-title font-[var(--font-weight-strong)] leading-title text-[color:var(--color-text-primary)]'}>{section.title}</h5>
      </div>
      {section.markdown ? <SafeReportMarkdown text={section.markdown} cited={cited} sources={sources} pageTitles={pageTitles} onOpenPage={onOpenPage} onCitationPress={onCitationPress} answer={index === 0} />
        : <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('report.emptySection')}</p>}
    </motion.section>;
  };
  return <div data-report-sections="true" data-testid="question-desk-report-sections" className="space-y-7">
    {renderSection(0)}
    <div data-report-evidence-pair="true">
      {renderSection(1)}
      <div data-report-right="true" className="flex flex-col gap-7">
        {renderSection(2)}
        {renderSection(3)}
      </div>
    </div>
  </div>;
}

/** The agent's unreviewed report, with its exports; print and Markdown read exactly what it shows. */
export function DeskReport({ report, coverageCompact, coverageInfo, vaultRoot, sources, pageTitles, dockOpen, reducedMotion, onOpenSource, onOpenPage, onFileReport, filingReport, fileReportNote }: {
  report: QuestionDeskReportDraft;
  coverageCompact: string;
  /** The scope glyph; print drops it with the actions. */
  coverageInfo: ReactNode;
  /** The opened folder, which a pressed citation's passage is read from. */
  vaultRoot: string | null;
  sources: readonly LibrarySourceRow[];
  /** Each wiki page's title by its slug, which a link to it shows. */
  pageTitles: ReadonlyMap<string, string>;
  dockOpen: boolean;
  reducedMotion: boolean;
  onOpenSource: (path: string, anchor?: string) => void;
  onOpenPage: (slug: string) => void;
  onFileReport: (() => void) | null;
  filingReport: boolean;
  fileReportNote: string | null;
}) {
  const t = useTranslations('library.questionDesk');
  const tLibrary = useTranslations('library');
  const locale = useLocale();
  const citationPopoverRef = useRef<CitationPopoverHandle>(null);
  const listedBytes = useMemo(() => new Map(sources.map((source) => [source.path, source.bytes])), [sources]);
  const onCitationPress = useCallback<CitationPress>((citation, button) => citationPopoverRef.current?.open(citation, button), []);
  const [printError, setPrintError] = useState<string | null>(null);
  const printCleanupRef = useRef<(() => void) | null>(null);
  const printContentRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => () => { printCleanupRef.current?.(); }, []);

  const saveTextFile = useSaveTextFile();
  const downloadReport = () => void saveTextFile({
    fileName: questionDeskReportFilename(report),
    text: serializeQuestionDeskReport(report, locale, new Set(sources.map((source) => source.path))),
  });
  const printReport = async () => {
    setPrintError(null);
    const root = document.documentElement;
    const printMedia = window.matchMedia?.('print');
    printCleanupRef.current?.();
    const printable = printContentRef.current;
    if (!printable) { setPrintError(t('report.printFailed')); return; }
    const printRoot = document.createElement('div');
    printRoot.dataset.questionDeskPrintRoot = 'true';
    const printPageStyle = document.createElement('style');
    printPageStyle.textContent = '@page { size: A4; margin: 18mm 16mm; }';
    const content = printable.cloneNode(true) as HTMLDivElement;
    content.removeAttribute('data-testid');
    content.querySelectorAll('[data-report-actions], [data-report-scope-disclosure]').forEach((control) => control.remove());
    content.querySelectorAll('[id], [data-testid]').forEach((element) => {
      element.removeAttribute('id');
      element.removeAttribute('data-testid');
    });
    printRoot.appendChild(content);
    const onMediaChange = () => { if (!printMedia?.matches) clear(); };
    const clear = () => {
      delete root.dataset.printScope;
      printRoot.remove();
      printPageStyle.remove();
      window.removeEventListener('afterprint', clear);
      printMedia?.removeEventListener?.('change', onMediaChange);
      if (printCleanupRef.current === clear) printCleanupRef.current = null;
    };
    printCleanupRef.current = clear;
    document.body.appendChild(printRoot);
    document.head.appendChild(printPageStyle);
    root.dataset.printScope = 'question-desk';
    window.addEventListener('afterprint', clear, { once: true });
    printMedia?.addEventListener?.('change', onMediaChange);
    try { await Promise.resolve(window.print()); }
    catch { clear(); setPrintError(t('report.printFailed')); }
  };

  return <motion.section key={`${report.searchId}:${report.generatedAt}`}
    initial={reducedMotion ? false : OVERLAY_RISE} animate={OVERLAY_SETTLED} transition={MOTION.settle}
    data-testid="question-desk-report" data-question-desk-report="true" data-dock-open={dockOpen ? 'true' : 'false'} aria-labelledby="question-desk-report-title">
    <p role="status" className="sr-only">{t('report.readyNotice')}</p>
    <div ref={printContentRef} data-question-desk-print="true" data-testid="question-desk-print-content">
      <header className="mb-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p data-testid="question-desk-report-masthead" className={`text-caption leading-caption text-[color:var(--color-indigo-text-soft)] ${latinEyebrowClass(locale, 'tracking-[var(--tracking-caps-08)]')}`}>{t('report.masthead')}</p>
            <p className="mt-1 text-label leading-label text-[color:var(--color-indigo-text-soft)]">{t('report.unreviewed')}</p>
          </div>
          <div data-report-actions="true" className="min-w-0">
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <Chip tone="muted" onClick={downloadReport} data-testid="question-desk-download-markdown">{t('report.downloadMarkdown')}</Chip>
              <Chip tone="muted" onClick={() => void printReport()} data-testid="question-desk-print-pdf">{t('report.printPdf')}</Chip>
              <Chip tone="accent" disabled={!onFileReport || filingReport} onClick={onFileReport ?? undefined} data-testid="question-desk-file-report">
                {filingReport ? t('report.filing') : t('report.file')}
              </Chip>
            </div>
            {printError ? <p role="alert" className="mt-2 text-label leading-label text-[color:var(--color-danger-text)]" data-testid="question-desk-print-error">{printError}</p> : null}
            {fileReportNote ? <p role="alert" className="mt-2 text-label leading-label text-[color:var(--color-danger-text)]">{fileReportNote}</p> : null}
          </div>
        </div>
        <h3 id="question-desk-report-title" className="mt-3 max-w-[var(--measure-doc-column)] text-display font-[var(--font-weight-strong)] leading-display tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">{report.question}</h3>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-label leading-label text-[color:var(--color-text-tertiary)]">
          <time dateTime={report.generatedAt} data-testid="question-desk-report-generated">{t('report.generated', { time: formatReportTimestamp(report.generatedAt, locale) })}</time>
          <span>{coverageCompact}</span>
          <span data-report-scope-disclosure="true" className="inline-flex">{coverageInfo}</span>
        </div>
      </header>
      <DraftReport text={report.shown ?? report.text} sources={sources} pageTitles={pageTitles} onOpenPage={onOpenPage} onCitationPress={onCitationPress} />
      <footer className="mt-6 border-t border-[color:var(--color-border-soft)] pt-3 text-label leading-label text-[color:var(--color-text-tertiary)]">
        <h5 className="font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]">{t('report.searchScope')}</h5>
        <p className="mt-1">{report.coverage}</p>
        <p className="mt-1">{report.limits}</p>
        <p className="mt-2">{t('report.caveat')}</p>
        <p className="mt-2">{t('report.citationNote')}</p>
      </footer>
    </div>
    <CitationPopover ref={citationPopoverRef} rootPath={vaultRoot} listedBytes={listedBytes} onOpenSource={onOpenSource} t={tLibrary} />
  </motion.section>;
}
