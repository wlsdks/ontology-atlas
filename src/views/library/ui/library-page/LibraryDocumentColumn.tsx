import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject, type Dispatch, type SetStateAction } from "react";
import { useTranslations } from "use-intl";
import { FolderOpen } from "lucide-react";
import type { LibrarySourceRow } from "@/entities/docs-vault";
import { useLocalVaultActions, useLocalVaultState } from "@/entities/vault-session";
import {
  buildAskBrief,
  COMPILE_BATCH_SIZE,
  answerHistoryUnreadable,
  answerObservation,
  answerSummary,
  type LibraryUiModel,
  type WikiTemplateProblem,
} from "@/features/library";
import { DocReadingPane, useBackToTop, shouldShowOutlineRail } from "@/widgets/doc-reading-pane";
import {
  DocsVaultEditor, DocsVaultViewer, DocumentActions, readWholeNotes, useWaitingDraft, type useDocumentEditing,
} from "@/widgets/docs-vault";
import { recordedInstantMs } from "@/shared/lib/library/recorded-date";
import { cn } from "@/shared/lib/cn";
import { CitationPopover, type CitationPopoverHandle, type ReaderCitation } from "@/shared/ui/citation/citation-popover";
import { IconButton } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { pageBandContent, problemNote } from "../../model/reader/page-band";
import { workRuns } from "@/features/work-run";
import { useLibraryAgent } from "../../lib/agent/use-library-agent";
import { useAnswerRefresh } from "../../lib/questions/use-answer-refresh";
import { LibraryCheckReport } from "../check-report/LibraryCheckReport";
import { WikiLog } from "../wiki-log/WikiLog";
import { SelectionAsk } from "../questions/SelectionAsk";
import { SourceReader } from "../sources/SourceReader";
import { WikiPageHeader } from "../wiki/WikiPageHeader";
import { WikiPageBand } from "../wiki/WikiPageBand";
import { WikiPageFoot, createPaintedBody } from "../wiki/WikiPageFoot";
import { wikiDayText } from "../../model/index-column/wiki-day-text";
import { changedSinceWritten } from "../../model/reader/wiki-reader-facts";
import { landAtLine, type ReaderLanding } from "../../model/reader/reader-landing";
import { useKeptReadingPlace } from "../../model/reader/reading-place";
import { ReplacedAnswerContext, RetainedAnswerContext, RetainedAnswerFooter, type AnswerLink } from "../questions/RetainedAnswerContext";
import type { LibrarySelection, LibraryHomeSurface } from "../../model/library-selection";
import type { useLibraryReader } from "../../model/reader/use-library-reader";
import { addedToWrite, type AddedSource } from "../../model/sources/use-just-added";
import type { useLibrarySources } from "../../model/sources/use-library-sources";
import type { useLibraryTurns } from "../../model/turns/use-library-turns";
import type { useWikiTemplateProblems } from "../../model/reader/use-wiki-template-problems";

export function LibraryDocumentColumn({
  t, locale, nativeVaultRootPath, selected, setHomeSurface, skipReaderFocusRef,
  turnRunning, lintRunning, choose, busy, model, knownOriginalPaths, agent,
  answerRefresh, compileSources, reader, sources, turns, agentDoor, templateProblems,
  reducedMotion, landingRef, writing, onOpenLinkedPage, onOpenConcept, trailBack, addedBand,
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
  /** Whether the open page is read or written. */
  writing: ReturnType<typeof useDocumentEditing>;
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
    opened, draftScope, selectedWikiDoc, pageIsGone, selectedOriginals, selectedSource,
    selectedAnswer, answerStanding, answerRefreshButtonRef, articleScrollRef, activeHeadingSlug,
    backToTop, reportSpy, reportBackToTop, reportAdvisoryOpen, setReportAdvisoryOpen,
    handleReportHeadingNavigate, outlineHeadings, handleHeadingNavigate, vaultSlugs, getDocContent,
    resolveImage, linkTargets, neighbours, recordedHash, changedSources,
  } = reader;
  const logScrollRef = useRef<HTMLDivElement | null>(null);
  const logBackToTop = useBackToTop(logScrollRef, opened?.kind === "log" ? "library:log" : null);
  const { revealFile, fileManager } = sources;
  const {
    pendingAskRef, fixedKeys, handleFix, pageBodyRef, findings, openCandidates, reportHeadings,
    hasOntology, handlePropose, handleLint, compileBlocked, compileTransfer, agentOnlyReason,
    checkRun, checkFolder,
  } = turns;
  const { wikiProblems, wikiPageTitle, wikiProblemFix } = templateProblems;
  const pageSlug = selectedWikiDoc?.slug ?? null;
  const { canEdit, editing, setEditing, openAtLine } = writing;
  useKeptReadingPlace(nativeVaultRootPath, editing ? null : pageSlug, articleScrollRef);
  const { fileHandles } = useLocalVaultState("fileHandles");
  const { createDoc, saveDoc } = useLocalVaultActions();
  const readWhole = useMemo(() => readWholeNotes(fileHandles), [fileHandles]);
  const waitingText = useWaitingDraft(draftScope, pageSlug ?? "", !editing);
  const unsavedText = canEdit ? waitingText : null;
  /** The fault the editor was opened to mend; it stays in view until a save has mended it. */
  const [nowMs] = useState(() => Date.now());
  const [mending, setMending] = useState<WikiTemplateProblem | null>(null);
  const isMendingStill = mending !== null && wikiProblems.some(({ code, line }) => code === mending.code && line === mending.line);
  const band = useMemo(() => pageBandContent({ changedSources, problems: wikiProblems, t }), [changedSources, t, wikiProblems]);
  const write = (problem: WikiTemplateProblem | null) => {
    // Closing the editor gives the page back where it was being read.
    if (pageSlug && articleScrollRef.current) landingRef.current = { slug: pageSlug, top: articleScrollRef.current.scrollTop };
    setMending(problem);
    setEditing(true, problem?.line ?? null);
  };
  const citationPopoverRef = useRef<CitationPopoverHandle>(null);
  const listedBytes = useMemo(() => new Map(model.sources.map((row) => [row.path, row.bytes])), [model.sources]);
  /* Stable, so opening a popover hands the press over without rendering the page body again. */
  const onCitationPress = useCallback((citation: ReaderCitation, button: HTMLButtonElement) => {
    citationPopoverRef.current?.open(citation, button);
  }, []);
  // One painted body per page, so a page never shows the foot of the one before it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const painted = useMemo(() => createPaintedBody(), [pageSlug]);
  const footSourcesRef = useRef<HTMLElement>(null);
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
  const writingOf = (rows: readonly LibrarySourceRow[]) => ({
    onWrite: () => compileSources(rows),
    busy: busy || turnRunning,
    blocked: compileBlocked,
    transfer: compileTransfer,
    needsAgent: compileBlocked !== null && agentDoor,
    fileManager,
  });
  const changedRows = model.sources.filter((row) => changedSources.some(({ path }) => path === row.path));
  const openPage = (slug: string) => choose({ kind: "wiki", slug });
  const answerLink = (slug: string): AnswerLink => {
    const page = model.pagesBySlug.get(slug);
    const writtenAt = page?.compiledAt ? recordedInstantMs(page.compiledAt) : null;
    return {
      slug,
      says: answerSummary(page?.summary ?? "") ?? page?.title ?? slug,
      when: wikiDayText(writtenAt, nowMs, locale, t),
    };
  };
  const reveal = selectedWikiDoc && nativeVaultRootPath ? (
    <IconButton label={t("start.reveal", { fileManager })} tone="muted" hoverInk="strong" hoverSurface="lift" data-testid="library-wiki-reveal" onClick={() => revealFile(`${selectedWikiDoc.slug}.md`)} className="size-8">
      <FolderOpen size={ICON_SIZE.lg} aria-hidden />
    </IconButton>
  ) : null;
  return (
    <div
      data-testid="library-document-column"
      className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !selected && "hidden")}
    >
    {opened?.kind === "log" ? (
      <DocReadingPane data-testid="library-log-pane" scrollRef={logScrollRef} outline={null} backToTop={logBackToTop}>
        <WikiLog
          entries={model.log.entries}
          nowMs={nowMs}
          // Every page of the folder: the lists leave out an answer a newer one replaced.
          pageTitle={(slug) => model.pagesBySlug.get(slug)?.title}
          onOpenPage={(slug) => choose({ kind: "wiki", slug })}
          t={t}
        />
      </DocReadingPane>
    ) : null}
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
          onRewriteAnswer={agent.route === "agent" && nativeVaultRootPath ? (slug) => { openPage(slug); void answerRefresh.begin(slug); } : null}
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
    {selectedWikiDoc && editing && canEdit ? (
      <DocsVaultEditor
        key={`edit:${draftScope}:${selectedWikiDoc.slug}`}
        vaultScope={draftScope}
        doc={selectedWikiDoc}
        title={selectedWikiDoc.title}
        note={mending !== null && isMendingStill ? { text: problemNote(mending, t) } : null}
        openAtLine={openAtLine}
        getDocContent={readWhole}
        onSave={(slug, content, expectedText) => saveDoc(slug, content, { expectedText })}
        onSaveAsNew={pageIsGone ? createDoc : null}
        onClose={() => {
          setMending(null);
          setEditing(false);
        }}
      />
    ) : selectedWikiDoc ? (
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
          onShowSources={() => {
            const sources = footSourcesRef.current;
            sources?.focus({ preventScroll: true });
            sources?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
          }}
          actions={canEdit ? (
            <DocumentActions
              isTextWaiting={unsavedText !== null}
              onEdit={() => write(null)}
              testIds={{ row: "library-wiki-actions", unsaved: "library-wiki-unsaved", edit: "library-wiki-edit" }}
            >
              {reveal}
            </DocumentActions>
          ) : reveal}
          trailBack={trailBack}
          compactTop={selectedAnswer !== null}
          t={t}
        />
        {selectedAnswer ? null : (
          <WikiPageBand
            key={selectedWikiDoc.slug}
            content={band}
            onOpenSource={(path) => choose({ kind: "source", path })}
            onMend={canEdit ? write : null}
            rewrite={changedRows.length > 0 ? writingOf(changedRows) : null}
            fix={wikiProblemFix}
            onOpenChecks={() => choose({ kind: "report" })}
          />
        )}
        {answerStanding?.replacedBy ? <ReplacedAnswerContext current={answerLink(answerStanding.replacedBy)} onOpen={openPage} t={t} />
        : selectedAnswer ? <RetainedAnswerContext
          refreshButtonRef={answerRefreshButtonRef}
          observation={answerObservation(selectedAnswer.frontmatter, knownOriginalPaths, model.hashes)}
          phase={turnRunning ? 'running' : answerRefresh.phase}
          historyProblem={answerStanding?.historyProblem}
          earlier={(answerStanding?.earlier ?? []).map(answerLink)}
          onOpen={openPage}
          onRefresh={agent.route === 'agent' && nativeVaultRootPath ? () => { void answerRefresh.begin(selectedAnswer.slug); } : null}
          agentDoor={agentDoor}
          historyBlocked={answerHistoryUnreadable(selectedAnswer.slug, selectedAnswer.frontmatter)}
          error={answerRefresh.error} t={t} /> : null}
        <div
          ref={pageBodyRef}
          className="relative isolate mt-3 data-[selecting=true]:[&>:not([data-testid=library-selection-ask])_*]:text-[color:var(--color-text-quaternary)]"
        >
          <DocsVaultViewer
            key={selectedWikiDoc.slug}
            doc={selectedWikiDoc}
            vaultSlugs={vaultSlugs}
            onNavigate={onOpenLinkedPage}
            getDocContent={getDocContent}
            resolveImage={resolveImage}
            knownOriginalPaths={knownOriginalPaths}
            titleDrawnAbove
            unsavedText={unsavedText}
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
                const asked = question === "custom" ? (customQuestion ?? "").trim() : t(`ask.${question}`);
                pendingAskRef.current = {
                  question: asked,
                  askedOn: selectedWikiDoc.slug,
                };
                agent.start({
                  kind: "ask",
                  shown: asked,
                  text: buildAskBrief({
                    selection,
                    pageSlug: selectedWikiDoc.slug,
                    question,
                    customQuestion,
                    locale,
                    vaultRoot: nativeVaultRootPath ?? "",
                  }),
                });
              }}
              t={t}
            />
          ) : null}
        </div>
        {neighbours ? (
          <WikiPageFoot
            painted={painted}
            sourcesRef={footSourcesRef}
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
        <CitationPopover
          key={selectedWikiDoc.slug}
          ref={citationPopoverRef}
          rootPath={nativeVaultRootPath}
          isChanged={(path, hash) => changedSinceWritten(recordedHash(path), hash)}
          listedBytes={listedBytes}
          onOpenSource={openSourceAt}
          reveal={nativeVaultRootPath !== null ? { label: t("start.reveal", { fileManager }), onPress: revealFile } : null}
          t={t}
        />
        {selectedAnswer ? (
          <>
            <WikiPageBand
              key={selectedWikiDoc.slug}
              content={band}
              onOpenSource={(path) => choose({ kind: "source", path })}
              onMend={null}
              rewrite={null}
              fix={null}
              onOpenChecks={() => choose({ kind: "report" })}
            />
            <RetainedAnswerFooter
              onHome={() => { choose(null); setHomeSurface("questions"); }}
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
          writing={writingOf([selectedSource])}
          added={addedBand && { files: addedBand, waiting: addedToWrite(addedBand, model.sources), writing: writingOf(addedToWrite(addedBand, model.sources).slice(0, COMPILE_BATCH_SIZE)) }}
          earlierSources={knownOriginalPaths}
          onReveal={() => revealFile(selectedSource.path)}
          revealLabel={t("start.reveal", { fileManager })}
          onOpenSource={(path) => choose({ kind: "source", path })}
          onOpenWiki={(slug) => choose({ kind: "wiki", slug })}
          locale={locale}
          t={t}
        />
      </div>
    ) : opened ? (
      opened.kind === "report" || opened.kind === "log" ? null : <p data-testid="library-reader-opening" className="px-10 pt-10 text-body leading-body text-[color:var(--color-text-tertiary)]">{t("source.opening")}</p>
    ) : null}
    </div>
  );
}

const EMPTY_WRITE_UPS: never[] = [];
