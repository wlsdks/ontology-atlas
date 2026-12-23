import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject, type Dispatch, type SetStateAction } from "react";
import { useTranslations } from "use-intl";
import type { LibrarySourceRow } from "@/entities/docs-vault";
import {
  buildAskBrief,
  answerHistoryUnreadable,
  answerObservation,
  type LibraryUiModel,
  type RetainedAnswerHead,
} from "@/features/library";
import { DocReadingPane, shouldShowOutlineRail } from "@/widgets/doc-reading-pane";
import { DocsVaultViewer } from "@/widgets/docs-vault";
import { cn } from "@/shared/lib/cn";
import { workRuns } from "@/features/work-run";
import { useLibraryAgent } from "../../lib/agent/use-library-agent";
import { useAnswerRefresh } from "../../lib/questions/use-answer-refresh";
import { LibraryCheckReport } from "../check-report/LibraryCheckReport";
import { SelectionAsk } from "../questions/SelectionAsk";
import { SourceReader } from "../sources/SourceReader";
import { WikiPageHeader } from "../wiki/WikiPageHeader";
import { WikiTemplateProblems } from "../wiki/WikiTemplateProblems";
import { useSteadyFix } from "../wiki/use-steady-fix";
import { WikiCitationPopover, type WikiCitationPopoverHandle, type ReaderCitation } from "../wiki/WikiCitationPopover";
import { WikiPageFoot, createPaintedBody } from "../wiki/WikiPageFoot";
import { landAtLine, type ReaderLanding } from "../../model/reader/reader-landing";
import { useKeptReadingPlace } from "../../model/reader/reading-place";
import { RetainedAnswerContext, RetainedAnswerFooter } from "../questions/RetainedAnswerContext";
import type { LibrarySelection, LibraryHomeSurface } from "../../model/library-selection";
import type { useLibraryReader } from "../../model/reader/use-library-reader";
import type { AddedSource } from "../../model/sources/use-just-added";
import type { useLibrarySources } from "../../model/sources/use-library-sources";
import type { useLibraryTurns } from "../../model/turns/use-library-turns";
import type { useWikiTemplateProblems } from "../../model/reader/use-wiki-template-problems";

export function LibraryDocumentColumn({
  t, locale, nativeVaultRootPath, selected, setHomeSurface, skipReaderFocusRef,
  turnRunning, lintRunning, choose, busy, model, retainedAnswers, knownOriginalPaths, agent,
  answerRefresh, compileSources, reader, sources, turns, agentDoor, templateProblems,
  reducedMotion, landingRef, onOpenLinkedPage, onOpenConcept, trailBack, addedBand,
}: {
  t: ReturnType<typeof useTranslations<"library">>;
  locale: string;
  nativeVaultRootPath: string | null;
  selected: LibrarySelection;
  setHomeSurface: Dispatch<SetStateAction<LibraryHomeSurface>>;
  skipReaderFocusRef: RefObject<boolean>;
  turnRunning: boolean;
  lintRunning: boolean;
  choose: (next: LibrarySelection) => void;
  busy: boolean;
  model: LibraryUiModel;
  retainedAnswers: readonly RetainedAnswerHead[];
  knownOriginalPaths: Set<string>;
  agent: ReturnType<typeof useLibraryAgent>;
  answerRefresh: ReturnType<typeof useAnswerRefresh>;
  /** Sends exactly these sources: the selected source's own Write wiki page door. */
  compileSources: (rows: readonly LibrarySourceRow[]) => void;
  reader: ReturnType<typeof useLibraryReader>;
  sources: ReturnType<typeof useLibrarySources>;
  turns: ReturnType<typeof useLibraryTurns>;
  /** The app has no agent to write with, so a blocked write names the agents page. */
  agentDoor: boolean;
  templateProblems: ReturnType<typeof useWikiTemplateProblems>;
  reducedMotion: boolean;
  /** Where the next painted page should stand; consumed by the paint it names. */
  landingRef: RefObject<ReaderLanding | null>;
  /** A page link pressed in the body: the trail remembers where the reader was. */
  onOpenLinkedPage: (slug: string) => void;
  onOpenConcept: (slug: string) => void;
  /** The page a pressed link left from, for the open page's way back to it. */
  trailBack: { title: string; onPress: () => void } | null;
  /** What the last Add brought in, while its first source is the one open. */
  addedBand: readonly AddedSource[] | null;
}) {
  const {
    opened, selectedWikiDoc, selectedOriginals, selectedSource,
    selectedAnswer, answerHistory, answerRefreshButtonRef, articleScrollRef, activeHeadingSlug,
    backToTop, reportSpy, reportBackToTop, reportAdvisoryOpen, setReportAdvisoryOpen,
    handleReportHeadingNavigate, outlineHeadings, handleHeadingNavigate, vaultSlugs, getDocContent,
    resolveImage, linkTargets, neighbours, recordedHash,
  } = reader;
  const { revealFile, fileManager } = sources;
  const {
    pendingAskRef, fixedKeys, handleFix, pageBodyRef, findings, openCandidates, reportHeadings,
    hasOntology, handlePropose, handleLint, compileBlocked, compileTransfer, agentOnlyReason,
    checkRun, checkFolder,
  } = turns;
  const { wikiProblems, wikiPageTitle, wikiProblemDoors, wikiProblemFix } = templateProblems;
  const pageSlug = selectedWikiDoc?.slug ?? null;
  useKeptReadingPlace(nativeVaultRootPath, pageSlug, articleScrollRef);
  /* One object per title lookup, so the memoised problem list is not drawn again on a scroll. */
  const problemContext = useMemo(() => ({ pageTitle: wikiPageTitle }), [wikiPageTitle]);
  const steadyFix = useSteadyFix(wikiProblemFix);
  const citationPopoverRef = useRef<WikiCitationPopoverHandle>(null);
  const listedBytes = useMemo(() => new Map(model.sources.map((row) => [row.path, row.bytes])), [model.sources]);
  /* Stable, so opening a popover hands the press over without rendering the page body again. */
  const onCitationPress = useCallback((citation: ReaderCitation, button: HTMLButtonElement) => {
    citationPopoverRef.current?.open(citation, button);
  }, []);
  // One painted body per page, so a page never shows the foot of the one before it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const painted = useMemo(() => createPaintedBody(), [pageSlug]);
  const paintedSlugRef = useRef<string | null>(null);
  const landingCleanupRef = useRef<(() => void) | null>(null);
  /* A page that arrives clears the last one's landing itself; this covers leaving the reader. */
  useEffect(() => () => landingCleanupRef.current?.(), []);
  const paintedBeforeScrollerRef = useRef(false);
  const standWherePageLands = useCallback(() => {
    const scroller = articleScrollRef.current;
    // A body already held is painted in the commit that mounts the reader, before its scroller is known.
    paintedBeforeScrollerRef.current = scroller === null;
    if (!pageSlug || !scroller) return;
    const arrived = paintedSlugRef.current !== pageSlug;
    paintedSlugRef.current = pageSlug;
    const landing = landingRef.current?.slug === pageSlug ? landingRef.current : null;
    if (landing) landingRef.current = null;
    else if (!arrived) return;
    // Called from a layout effect: the scroll is placed before the new page first paints.
    landingCleanupRef.current?.();
    const layer = pageBodyRef.current;
    let undo: (() => void) | null = null;
    if (!landing) scroller.scrollTop = 0;
    else if ("top" in landing) scroller.scrollTop = landing.top;
    else if (layer) undo = landAtLine(scroller, layer, landing, reducedMotion);
    landingCleanupRef.current = () => undo?.();
  }, [articleScrollRef, landingRef, pageBodyRef, pageSlug, reducedMotion]);
  const onBodyPainted = useCallback((body: { titled: boolean } | null, citations: ReadonlyMap<string, number>) => {
    painted.set(body === null ? null : citations);
    if (body !== null) standWherePageLands();
  }, [painted, standWherePageLands]);
  useLayoutEffect(() => {
    if (paintedBeforeScrollerRef.current) standWherePageLands();
  });
  const openSourceAt = useCallback((path: string, anchor?: string) => {
    skipReaderFocusRef.current = true;
    choose({ kind: "source", path, anchor });
  }, [choose, skipReaderFocusRef]);
  return (
    <div
      data-testid="library-document-column"
      className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !selected && "hidden")}
    >
    {opened?.kind === "report" ? (
      <DocReadingPane
        data-testid="library-report-pane"
        scrollRef={reportSpy.articleScrollRef}
        outline={
          reportHeadings.length >= 2
            ? {
                headings: reportHeadings,
                activeHeadingSlug: reportSpy.activeHeadingSlug,
                onHeadingClick: handleReportHeadingNavigate,
              }
            : null
        }
        backToTop={reportBackToTop}
      >
        <LibraryCheckReport
          structural={model.structural}
          findings={findings}
          candidates={openCandidates}
          lastLint={model.log.lastLint}
          busy={busy || turnRunning}
          running={lintRunning}
          onLint={agent.route === "agent" ? handleLint : null}
          lintBlockedReason={agentOnlyReason}
          agentMissing={nativeVaultRootPath !== null && agent.route === "unavailable"}
          onJumpToSection={handleReportHeadingNavigate}
          advisoryOpen={reportAdvisoryOpen}
          onAdvisoryOpenChange={setReportAdvisoryOpen}
          onFix={agent.route === "agent" ? handleFix : null}
          onPropose={agent.route === "agent" && hasOntology ? handlePropose : null}
          onOpenPage={(slug) => choose({ kind: "wiki", slug })}
          onOpenSource={(path) => choose({ kind: "source", path })}
          pageTitle={wikiPageTitle}
          fixedKeys={fixedKeys}
          checkRun={checkRun}
          folder={checkFolder}
          onStopCheck={workRuns.stop}
          onOpenConversation={agent.runtime && nativeVaultRootPath ? () => agent.setOpen(true) : undefined}
          conversationOpen={agent.open}
          t={t}
        />
      </DocReadingPane>
    ) : null}
    {selectedWikiDoc ? (
      <DocReadingPane
        data-testid="library-reading-pane"
        scrollRef={articleScrollRef}
        outline={
          shouldShowOutlineRail(outlineHeadings.length)
            ? {
                headings: outlineHeadings,
                activeHeadingSlug,
                onHeadingClick: handleHeadingNavigate,
              }
            : null
        }
        backToTop={backToTop}
      >
        <WikiPageHeader
          doc={selectedWikiDoc}
          originals={selectedOriginals}
          onOpenSource={(path) => choose({ kind: "source", path })}
          onReveal={nativeVaultRootPath ? () => revealFile(`${selectedWikiDoc.slug}.md`) : null}
          revealLabel={t("start.reveal", { fileManager })}
          trailBack={trailBack}
          sourceChanged={reader.selectedSourceChanged}
          compactTop={selectedAnswer !== null}
          missingOriginalNamedBelow={
            selectedAnswer === null &&
            wikiProblems.some((problem) => problem.code === "citation-target-missing")
          }
          t={t}
        />
        {selectedAnswer ? null : (
          <WikiTemplateProblems
            problems={wikiProblems}
            file={`${selectedWikiDoc.slug}.md`}
            doors={wikiProblemDoors}
            fix={steadyFix}
            context={problemContext}
            t={t}
          />
        )}
        {selectedAnswer ? <RetainedAnswerContext
          refreshButtonRef={answerRefreshButtonRef}
          observation={answerObservation(selectedAnswer.frontmatter, knownOriginalPaths, model.hashes)}
          phase={turnRunning ? 'running' : answerRefresh.phase}
          historyState={answerHistory.state}
          older={!retainedAnswers.some((answer) => answer.slug === selectedAnswer.slug)}
          onRefresh={agent.route === 'agent' && nativeVaultRootPath ? () => { void answerRefresh.begin(selectedAnswer.slug); } : null}
          agentDoor={agentDoor}
          historyBlocked={answerHistoryUnreadable(selectedAnswer.slug, selectedAnswer.frontmatter)}
          error={answerRefresh.error} t={t} /> : null}
        <div
          ref={pageBodyRef}
          className="relative isolate data-[selecting=true]:[&>:not([data-testid=library-selection-ask])_*]:text-[color:var(--color-text-quaternary)]"
        >
          <DocsVaultViewer
            key={selectedWikiDoc.slug}
            doc={selectedWikiDoc}
            vaultSlugs={vaultSlugs}
            onNavigate={onOpenLinkedPage}
            getDocContent={getDocContent}
            resolveImage={resolveImage}
            knownOriginalPaths={knownOriginalPaths}
            namedSourcePath={selectedOriginals.length === 1 ? selectedOriginals[0]!.path : undefined}
            compactTop={selectedAnswer !== null}
            onSourceNavigate={openSourceAt}
            linkTargets={linkTargets}
            onConceptNavigate={onOpenConcept}
            onCitationPress={onCitationPress}
            markSourceLines
            onBodyPainted={onBodyPainted}
          />
          {agent.route === "agent" ? (
            <SelectionAsk
              containerRef={pageBodyRef}
              disabled={agent.runtime === null}
              onAsk={(selection, question, customQuestion) => {
                pendingAskRef.current = {
                  question: question === "custom" ? (customQuestion ?? "").trim() : t(`ask.${question}`),
                  askedOn: selectedWikiDoc.slug,
                };
                agent.start(
                  buildAskBrief({
                    selection,
                    pageSlug: selectedWikiDoc.slug,
                    question,
                    customQuestion,
                    locale,
                    vaultRoot: nativeVaultRootPath ?? "",
                  }),
                  "ask",
                );
              }}
              t={t}
            />
          ) : null}
        </div>
        {neighbours ? (
          <WikiPageFoot
            painted={painted}
            originals={selectedOriginals}
            isPresent={(path) => knownOriginalPaths.has(path)}
            linkedFrom={neighbours.linkedFrom}
            concepts={neighbours.concepts}
            onOpenSource={(path) => choose({ kind: "source", path })}
            onOpenPage={(slug) => choose({ kind: "wiki", slug })}
            onOpenConcept={onOpenConcept}
            t={t}
          />
        ) : null}
        <WikiCitationPopover
          key={selectedWikiDoc.slug}
          ref={citationPopoverRef}
          rootPath={nativeVaultRootPath}
          recordedHash={recordedHash}
          listedBytes={listedBytes}
          canReveal={nativeVaultRootPath !== null}
          onOpenSource={openSourceAt}
          onReveal={revealFile}
          t={t}
        />
        {selectedAnswer ? (
          <>
            <WikiTemplateProblems
              problems={wikiProblems}
              file={`${selectedWikiDoc.slug}.md`}
              doors={wikiProblemDoors}
              context={problemContext}
              t={t}
            />
            <RetainedAnswerFooter
              onHome={() => { choose(null); setHomeSurface("questions"); }}
              onPrevious={answerHistory.previous && answerHistory.exists ? () => choose({ kind: 'wiki', slug: answerHistory.previous! }) : null}
              t={t}
            />
          </>
        ) : null}
      </DocReadingPane>
    ) : selectedSource ? (
      <div key={selectedSource.path} data-testid="library-source-pane" className="min-h-0 flex-1 overflow-auto">
        <SourceReader
          row={selectedSource}
          anchor={opened?.kind === "source" ? opened.anchor ?? null : null}
          rootPath={nativeVaultRootPath}
          asked={model.asked}
          writeUps={selectedSource.writeUps ?? EMPTY_WRITE_UPS}
          writing={{
            onWrite: () => compileSources([selectedSource]),
            busy,
            blocked: compileBlocked,
            transfer: compileTransfer,
            needsAgent: compileBlocked !== null && agentDoor,
            fileManager,
          }}
          added={addedBand}
          earlierSources={knownOriginalPaths}
          onReveal={() => revealFile(selectedSource.path)}
          revealLabel={t("start.reveal", { fileManager })}
          onOpenSource={(path) => choose({ kind: "source", path })}
          onOpenWiki={(slug) => choose({ kind: "wiki", slug })}
          locale={locale}
          t={t}
        />
      </div>
    ) : null}
    </div>
  );
}

const EMPTY_WRITE_UPS: never[] = [];
