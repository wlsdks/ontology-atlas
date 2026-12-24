import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { useLocale, useTranslations } from 'use-intl';
import { motion } from 'framer-motion';
import { Search } from 'lucide-react';

import { MeaningDeskLine, MeaningOffer, useVectorSearch } from '@/features/vault-vectors';
import { isWikiPage, type VaultDoc, type LibrarySourceRow } from '@/entities/docs-vault';
import {
  buildQuestionDeskReportBrief,
  countDeskReadablePages,
  countDeskWikiPages,
  deskBriefEvidence,
  deskPageBits,
  deskSearchPrefixes,
  questionDeskListingVersion,
  type DeskCitation,
  type DeskClaim,
  type LibraryPageFacts,
} from '@/features/library';
import { useOntologyInsight, useOpenVaultRevisionState, type OpenVaultRevision } from '@/features/vault-ontology';
import type { DeskProgress } from '@/shared/lib/open-vault/open-vault-protocol';
import type { VectorFound } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { Button } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { EXIT_TRANSITION, MOTION, OVERLAY_RISE, OVERLAY_SETTLED } from '@/shared/motion';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { askQuestionDesk } from '../../lib/questions/ask-question-desk';
import { DeskAgentOffer } from './desk/DeskAgentOffer';
import { DeskCoverageInfo } from './desk/DeskCoverageInfo';
import { DeskEntry } from './desk/DeskEntry';
import { DeskJevConsent, useDeskJev } from './desk/DeskJev';
import { DeskLeads, type DeskLeadSet } from './desk/DeskLeads';
import type { CitationState } from './desk/DeskLeadRow';
import { DeskReport, type QuestionDeskReportDraft } from './desk/DeskReport';
import { DeskNoMatch } from './desk/DeskNoMatch';
import { DeskResultsHead } from './desk/DeskResultsHead';
import { useDeskSwap } from './desk/use-desk-swap';
import { useKeptDeskState } from '../../model/turns/kept-desk-state';
import type { QuestionDeskReportRequest } from "../../model/turns/library-turn-requests";
import { deadline } from "@/shared/lib/scheduling/delays";

export type { QuestionDeskReportDraft } from './desk/DeskReport';

interface DeskResult extends DeskLeadSet {
  question: string;
  listingVersion: string;
  readPages: number;
  totalPages: number;
  omittedClaims: number;
  plannedSources: number;
  totalSources: number;
  unreadableSources: number;
  changedSources: number;
  omittedSources: number;
  /** How search by meaning answered this question; `null` when it was not asked. */
  meaning: DeskMeaningAnswer | null;
}

interface DeskMeaningAnswer {
  state: VectorFound['state'];
  failure: VectorFound['failure'];
  filesReady: number;
  filesTotal: number;
  /** Passages left out because their file changed, by the app or by the desk's own read. */
  staleDropped: number;
}

/** How long a question waits for Rust to hold the folder's revision, as long as search by meaning may take. */
const REVISION_WAIT_MS = 10_000;

/** What the slot under the field holds: the person's own trail, or a search's results. */
const ENTRY = { slot: 'entry' } as const;
const RESULTS = { slot: 'results' } as const;

export function LibraryQuestionDesk({
  docs,
  markdownFiles,
  pageFacts,
  sources,
  hashes,
  vaultRoot,
  vaultScope,
  agentReady,
  dockOpen,
  visible,
  turnRunning,
  report,
  onSummarize,
  onInvalidateReport,
  onReportShown,
  onFileReport,
  filingReport,
  fileReportNote,
  onOpenWiki,
  onOpenSource,
  onShowSources,
  workActivity = null,
}: {
  /** The notes a question may find: a replaced answer is not among them. */
  docs: readonly VaultDoc[];
  /** Every Markdown file of the folder, which search by meaning reads. */
  markdownFiles: number;
  pageFacts: ReadonlyMap<string, LibraryPageFacts>;
  sources: readonly LibrarySourceRow[];
  hashes: ReadonlyMap<string, string>;
  vaultRoot: string | null;
  vaultScope: string;
  agentReady: boolean;
  dockOpen: boolean;
  visible: boolean;
  turnRunning: boolean;
  report: QuestionDeskReportDraft | null;
  onSummarize: (request: QuestionDeskReportRequest) => void;
  onInvalidateReport: () => void;
  /** Whether the desk draws the report: one its search no longer answers is only named. */
  onReportShown: (isShown: boolean) => void;
  onFileReport: (() => void) | null;
  filingReport: boolean;
  fileReportNote: string | null;
  onOpenWiki: (slug: string, claim?: { line: number; sentence: string }) => void;
  onOpenSource: (path: string, anchor?: string) => void;
  /** Opens Sources, where every file is listed. */
  onShowSources: () => void;
  workActivity?: ReactNode;
}) {
  const t = useTranslations('library.questionDesk');
  const locale = useLocale();
  const reducedMotion = usePrefersReducedMotion();
  const [question, setQuestion] = useKeptDeskState(vaultScope, 'question', '');
  const [result, setResult] = useKeptDeskState<DeskResult | null>(vaultScope, 'result', null);
  const [reading, setReading] = useState(false);
  // The last question Rust could not answer: the list above it is the one before, not its answer.
  const [failed, setFailed] = useState(false);
  const [readCount, setReadCount] = useState(0);
  const [expandedFor, setExpandedFor] = useState<number | null>(null);
  // Goes on from the kept search, so its report still names the rows it answered.
  const searchId = useRef(result?.searchId ?? 0);
  const jev = useDeskJev({ pageFacts, sources, hashes, vaultRoot, vaultScope });
  const meaningSearch = useVectorSearch(vaultRoot, markdownFiles, visible);
  const revisionState = useOpenVaultRevisionState(useOntologyInsight().insight);
  const revisionNow = useLatestRef(revisionState);
  const revisionArrived = useRef<(() => void) | null>(null);
  useEffect(() => {
    revisionArrived.current?.();
  }, [revisionState]);

  useEffect(() => () => { searchId.current += 1; }, []);

  // Both read every page and source: worked out when the listing changes, not on each render.
  const pageTitles = useMemo(() => new Map(docs.filter(isWikiPage).map((doc) => [doc.slug.normalize('NFC'), doc.title])), [docs]);
  const listingVersion = useMemo(() => questionDeskListingVersion(docs, sources), [docs, sources]);
  const readablePages = useMemo(() => countDeskReadablePages(docs, pageFacts), [docs, pageFacts]);
  const listedSources = useMemo(() => new Set(sources.map((source) => source.path)), [sources]);
  const fresh = result !== null && result.listingVersion === listingVersion
    && result.readPages === readablePages;
  const outdated = result !== null && !fresh;
  /* The search that is on its way replaces these rows, so nothing asks for a press meanwhile. */
  const needsPress = outdated && (question.trim() !== result.question || failed);
  const slot = useDeskSwap(result ? RESULTS : ENTRY, reducedMotion);

  /*
   * The revision Rust holds for the folder, waited for while it is on its way and sent once more if
   * refused; `null` once the question changed or none came within the time a question may take.
   */
  const heldRevision = async (id: number): Promise<OpenVaultRevision | null> => {
    const waitEndsAt = performance.now() + REVISION_WAIT_MS;
    let resent = false;
    while (id === searchId.current) {
      const state = revisionNow.current;
      if (state.status === 'acknowledged') return state.revision;
      if (state.status === 'refused') {
        if (resent) return null;
        resent = true;
        state.resendSnapshot();
      }
      const left = waitEndsAt - performance.now();
      if (left <= 0) return null;
      await new Promise<void>((resolve) => {
        revisionArrived.current = resolve;
        deadline(resolve, left);
      });
    }
    return null;
  };

  const askAgainAfterUpdate = useRef<(id: number) => void>(() => undefined);
  const search = async (again = false) => {
    const asked = question.trim();
    if (!asked || reading || jev.sending) return;
    const id = ++searchId.current;
    jev.reset();
    setFailed(false);
    setReading(true);
    setReadCount(0);
    const searchedVersion = listingVersion;
    /* Asked beside Rust's read; the list waits for both, and the app ends a question at 10 s. */
    const askedByMeaning = meaningSearch.ask(asked, deskSearchPrefixes([
      ...docs.filter((doc) => doc.slug.startsWith('wiki/')).map((doc) => `${doc.slug}.md`),
      ...sources.map((source) => source.path),
    ]));
    try {
      const revision = vaultRoot === null ? null : await heldRevision(id);
      if (revision === null || vaultRoot === null || id !== searchId.current) return;
      const desk = {
        rootPath: vaultRoot,
        ...deskPageBits(revision.documents, docs, pageFacts),
        sources: sources.map(({ path, bytes, mtime }) => ({ path, bytes, mtime })),
      };
      const onProgress = ({ read }: DeskProgress) => {
        if (id === searchId.current) setReadCount(read);
      };
      /* Rust reads the pages and sources while meaning searches, then asks over what it kept. */
      // The ask with the question decides; a refused read here reaches the app log, and that ask says.
      const [found] = await Promise.all([
        askedByMeaning ?? null,
        askQuestionDesk(revision, desk, onProgress).catch((error: unknown) => reportWebviewError('unhandledrejection', error)),
      ]);
      if (id !== searchId.current) return;
      const meaningHits = found?.state === 'ok'
        ? { meaning: found.hits.map(({ path, lineStart, lineEnd, score }) => ({ path, lineStart, lineEnd, score })) }
        : {};
      const reply = await askQuestionDesk(revision, { ...desk, question: asked, ...meaningHits }, onProgress);
      const searched = reply.found;
      if (id !== searchId.current || !searched) return;
      const { leads, terms } = searched;
      /* A report cost an agent turn: it leaves with the rows it answered, when the new rows arrive. */
      onInvalidateReport();
      setResult({
        question: asked, searchId: id, listingVersion: searchedVersion,
        leads, terms, reasons: searched.meaningDropped !== undefined,
        readPages: searched.readPages, totalPages: countDeskWikiPages(docs), omittedClaims: searched.omittedClaims,
        plannedSources: reply.plannedSources, totalSources: sources.length, unreadableSources: reply.unreadableSources,
        changedSources: reply.changedSources, omittedSources: searched.omittedSources,
        meaning: found ? {
          state: found.state, failure: found.failure, filesReady: found.filesReady, filesTotal: found.filesTotal,
          staleDropped: found.staleDropped + (searched.meaningDropped ?? 0),
        } : null,
      });
      if (!again && leads.length === 0 && found?.state === 'ok' && found.staleDropped > 0 && found.busy) {
        void meaningSearch.afterJob().then(() => askAgainAfterUpdate.current(id));
      }
    } catch (error) {
      /* A newer question outdated this one and says for itself; otherwise Rust could not read the folder. */
      if (id === searchId.current) {
        setFailed(true);
        reportWebviewError('unhandledrejection', error);
      }
    } finally {
      if (id === searchId.current) setReading(false);
    }
  };

  /* An empty list that left out passages of changed files is asked once more when their update ends. */
  useEffect(() => {
    askAgainAfterUpdate.current = (id: number) => {
      if (id !== searchId.current || result?.searchId !== id || result.leads.length > 0) return;
      if (reading || turnRunning || jev.sending || report?.searchId === id) return;
      void search(true);
    };
  });

  /*
   * A list found by words alone is asked once more when the folder's vectors become searchable and
   * their preparation ends: the line above would otherwise say "words and meaning" over rows that
   * meaning never searched. A report keeps its rows, and an edited field is left for the person.
   */
  const askAgainWithMeaning = useLatestRef((id: number) => {
    if (id !== searchId.current || result?.searchId !== id || result.meaning !== null) return;
    if (question.trim() !== result.question) return;
    if (reading || turnRunning || jev.sending || report?.searchId === id) return;
    void search(true);
  });
  const wordsOnlySearchId = result !== null && result.meaning === null ? result.searchId : null;
  const { searchable: meaningSearchable, afterJob: afterMeaningJob } = meaningSearch;
  useEffect(() => {
    if (!meaningSearchable || wordsOnlySearchId === null) return;
    void afterMeaningJob().then(() => askAgainWithMeaning.current(wordsOnlySearchId));
  }, [afterMeaningJob, askAgainWithMeaning, meaningSearchable, wordsOnlySearchId]);

  /*
   * A folder that moved under the list is asked the same question once more, the rows staying until
   * the new ones are here. An edited field is left for the person, and a report keeps the rows it
   * was written from; each has its own line above.
   */
  const askedAgainFor = useRef('');
  useEffect(() => {
    if (!visible || !outdated || question.trim() !== result.question) return;
    if (reading || turnRunning || jev.sending || report?.searchId === result.searchId) return;
    const folderNow = `${listingVersion}\n${readablePages}`;
    if (askedAgainFor.current === folderNow) return;
    askedAgainFor.current = folderNow;
    void search(true);
  });

  const citationState = (claim: DeskClaim, citation: DeskCitation): CitationState => {
    if (!listedSources.has(citation.path)) return 'missing';
    const recorded = claim.recordedHashes[citation.path];
    const measured = hashes.get(citation.path);
    if (!recorded || !measured) return 'unmeasured';
    return recorded.toLowerCase() === measured.toLowerCase() ? 'observed' : 'stale';
  };

  const readSources = result ? result.plannedSources - result.unreadableSources - result.changedSources : 0;
  const coverage = result ? t('coverage', {
    readPages: result.readPages, totalPages: result.totalPages, readSources, totalSources: result.totalSources,
  }) : '';
  const omittedLeads = result ? result.omittedClaims + result.omittedSources : 0;
  /* Like the popover, the compact line names omitted leads only when there are some. */
  const coverageCompact = result ? [
    t('coverageCompact', { readPages: result.readPages, totalPages: result.totalPages, readSources, totalSources: result.totalSources }),
    ...(omittedLeads > 0 ? [t('coverageOmitted', { count: omittedLeads })] : []),
  ].join(' · ') : '';
  /* The method sentence the search that produced this list made true; a report saves it with the record. */
  const searchedByMeaning = result?.meaning?.state === 'ok';
  /* When meaning covered only part of the folder, the saved limits say how much. */
  const partialMeaning = searchedByMeaning && result.meaning!.filesReady < result.meaning!.filesTotal
    ? t('limitsMeaningCoverage', { ready: result.meaning!.filesReady, total: result.meaning!.filesTotal }) : null;
  const limits = result ? [t(searchedByMeaning ? 'limitsBoth' : 'limits', {
    unreadable: result.unreadableSources, changed: result.changedSources,
    skipped: result.totalSources - result.plannedSources,
    omitted: result.omittedClaims + result.omittedSources,
  }), partialMeaning].filter(Boolean).join(' ') : '';
  /* The popovers list only the limits that hold something; the report keeps the full record. */
  const limitsMethod = t(searchedByMeaning ? 'limitsMethodBoth' : 'limitsMethod');
  const limitFacts = (withOmitted: boolean) => {
    if (!result) return '';
    const counts: Array<[Parameters<typeof t>[0], number]> = [
      ['limitUnreadable', result.unreadableSources],
      ['limitChanged', result.changedSources],
      ['limitSkipped', result.totalSources - result.plannedSources],
      ['limitOmitted', withOmitted ? result.omittedClaims + result.omittedSources : 0],
    ];
    return counts.filter(([, count]) => count > 0).map(([key, count]) => t(key, { count })).join(' · ');
  };
  const activeReport = fresh && result && report?.searchId === result.searchId
    && report.question === result.question && report.listingVersion === result.listingVersion
    && report.vaultScope === vaultScope
    ? report : null;
  const isReportShown = activeReport !== null;
  useEffect(() => onReportShown(isReportShown), [isReportShown, onReportShown]);
  /* A question typed in the index's name field stands in this one already; it is searched as if pressed here. */
  const [askedOutside, setAskedOutside] = useKeptDeskState<string | null>(vaultScope, 'askedOutside', null);
  const searchAskedOutside = useLatestRef((asked: string) => {
    setAskedOutside(null);
    if (question === asked) void search();
  });
  const canSearchNow = visible && !reading && !jev.sending;
  useEffect(() => {
    if (askedOutside !== null && canSearchNow) searchAskedOutside.current(askedOutside);
  }, [askedOutside, canSearchNow, searchAskedOutside]);
  const hasLocalMatches = Boolean(result && result.leads.length > 0);
  const reportAction = result && vaultRoot !== null && agentReady ? <Button size="sm" variant="primary"
    disabled={turnRunning || reading || outdated} onClick={() => {
      onSummarize({
        // The brief carries the rows the person sees, those found by meaning included.
        brief: buildQuestionDeskReportBrief({ question: result.question, vaultRoot, locale,
          ...deskBriefEvidence(result.leads), coverage: `${coverage} ${limits}` }),
        question: result.question, searchId: result.searchId, listingVersion: result.listingVersion,
        vaultScope, coverage, limits,
      });
    }} data-testid="question-desk-summarize">{hasLocalMatches ? t('report.summarize') : t('report.investigate')}</Button> : null;
  const isNoMatch = result !== null && !hasLocalMatches && activeReport === null;
  const offerSetup = vaultRoot !== null && meaningSearch.offerSetup;
  const meaning = result?.meaning ?? null;
  const meaningTookPart = meaning?.state === 'ok';
  const changedLeftOut = meaning?.state === 'ok' ? meaning.staleDropped : 0;
  /* Meaning coverage is said only when it was partial: a full count would read as a second scope. */
  const meaningCoverage = meaning && meaningTookPart ? [
    ...(meaning.filesReady < meaning.filesTotal ? [t('meaning.coverage', { ready: meaning.filesReady, total: meaning.filesTotal })] : []),
    ...(meaning.staleDropped > 0 ? [t('meaning.staleDropped', { count: meaning.staleDropped })] : []),
  ] : [];
  const coverageInfo = <DeskCoverageInfo lines={[coverageCompact, ...meaningCoverage, limitFacts(false), limitsMethod, t('wikiCaveat')].filter(Boolean)} />;
  /*
   * When meaning could not answer, the word rows stand as they are and one sentence says why; the
   * line above carries the state and its press.
   */
  const meaningNotice = meaning?.state === 'failed' ? <p role="status" data-testid="question-desk-meaning-notice"
    className="mt-3 text-label leading-label text-[color:var(--color-text-tertiary)]">
    {meaning.failure === 'modelGone' ? t('meaning.modelGoneNotice')
      : meaning.failure === 'runnerDown' || meaning.failure === 'modelMissing' ? t('meaning.runnerDownNotice')
        : t('meaning.failedNotice')}
  </p> : null;

  const results = result && visible ? <>
    {needsPress || (report && !activeReport) ? <p role="status" className="mb-3 text-label leading-label text-[color:var(--color-text-tertiary)]">{report ? t('report.outdated') : t('outdated')}</p> : null}
    {activeReport ? <div className="mb-10">
      <DeskReport report={activeReport} coverageCompact={coverageCompact}
        coverageInfo={<DeskCoverageInfo lines={[coverage, partialMeaning ?? '', limitFacts(true), limitsMethod].filter(Boolean)} testId="question-desk-report-coverage-info" />}
        vaultRoot={vaultRoot} sources={sources} pageTitles={pageTitles} onOpenPage={onOpenWiki} dockOpen={dockOpen} reducedMotion={reducedMotion} onOpenSource={onOpenSource}
        onFileReport={onFileReport} filingReport={filingReport} fileReportNote={fileReportNote} />
    </div> : null}
    <div data-testid="question-desk-results">
      {hasLocalMatches ? <>
        <DeskResultsHead count={result.leads.length} underReport={activeReport !== null} coverageInfo={coverageInfo}
          reportAction={reportAction} />
        {activeReport ? null : meaningNotice}
        {jev.note ? <p role="status" className="mt-3 text-label leading-label text-[color:var(--color-text-tertiary)]" data-testid="question-desk-jev-note">{jev.note}</p> : null}
        <div className="mt-2">
          <DeskLeads set={result} expandedFor={expandedFor} onShowMore={() => setExpandedFor(result.searchId)}
            reduced={reducedMotion} citationState={citationState} jev={jev} canCheck={vaultRoot !== null}
            onOpenWiki={onOpenWiki} onOpenSource={onOpenSource} />
        </div>
        {!agentReady && !activeReport && vaultRoot !== null ? <div className="mt-6"><DeskAgentOffer says={t('agentFromPassages')} action={null} /></div> : null}
      </> : activeReport ? null : <DeskNoMatch key={result.searchId} byMeaning={meaningTookPart} coverageInfo={coverageInfo} notice={meaningNotice}
        changedLeftOut={changedLeftOut} meaningOffer={offerSetup ? <MeaningOffer rootPath={vaultRoot} /> : null}
        agentOffer={vaultRoot !== null ? <DeskAgentOffer says={t('agentFromSources')} action={reportAction} /> : null}
        docs={docs} sources={sources} onOpenWiki={onOpenWiki} onOpenSource={onOpenSource} />}
    </div>
  </> : null;

  return (
    <div data-testid="library-question-desk" className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto pb-16 pt-10">
      <div data-question-desk-container="true" className="mx-auto w-full max-w-180 shrink-0 px-10">
        <form id="question-desk-question-form" onSubmit={(event) => { event.preventDefault(); void search(); }}>
          <div className="flex h-12 items-center gap-3 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-panel)] pl-4 pr-2 transition-colors focus-within:border-[color:var(--color-indigo-focus-ring)]">
            <Search size={ICON_SIZE.md} className="flex-none text-[color:var(--color-text-tertiary)]" aria-hidden="true" />
            <Input frame="bare" size="lg" aria-label={t('questionLabel')} placeholder={t(meaningSearch.searchable ? 'placeholderMeaning' : 'placeholderWords')} value={question} readOnly={jev.sending} onChange={(event) => {
              /* A report on screen stays until new rows arrive; one still being written stops answering. */
              if (!activeReport) onInvalidateReport();
              searchId.current += 1;
              jev.reset();
              setQuestion(event.target.value);
              setReading(false);
              setReadCount(0);
            }} onFocus={meaningSearch.warm} className="min-w-0 flex-1" data-testid="question-desk-input" />
            {/* Pressing keeps focus in the field, so asking again goes on from the keyboard. */}
            <Button type="submit" onMouseDown={(event) => event.preventDefault()} size="sm" variant={!question.trim() || (result && agentReady) ? 'outline' : 'primary'} className="flex-none" busy={reading} busyLabel={t('reading', { read: readCount })} disabled={!question.trim() || jev.sending} data-testid="question-desk-search">{t('search')}</Button>
          </div>
          <MeaningDeskLine rootPath={vaultRoot} markdownFiles={markdownFiles} offers={!isNoMatch} />
          {failed ? <p role="alert" data-testid="question-desk-failed" className="mt-2 text-body leading-body text-[color:var(--color-danger-text)]">{t('failed')}</p> : null}
        </form>
        {workActivity ? <div className="mt-3">{workActivity}</div> : null}
        <div className="relative mt-9">
          {slot.map(({ value, leaving }) => <motion.div key={value.slot}
            inert={leaving} aria-hidden={leaving || undefined}
            className={leaving ? 'pointer-events-none absolute inset-x-0 top-0' : undefined}
            initial={reducedMotion ? false : OVERLAY_RISE}
            animate={leaving ? { opacity: 0, y: 0 } : OVERLAY_SETTLED}
            transition={leaving ? EXIT_TRANSITION : MOTION.base}>
            {value === ENTRY ? <DeskEntry docs={docs} listingVersion={listingVersion} sources={sources}
              onOpenWiki={onOpenWiki} onOpenSource={onOpenSource} onShowSources={onShowSources} /> : leaving ? null : results}
          </motion.div>)}
        </div>
      </div>
      <DeskJevConsent jev={jev} />
    </div>
  );
}
