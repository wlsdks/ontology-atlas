import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject, type Dispatch, type SetStateAction } from "react";
import { useTranslations } from "use-intl";
import { FolderOpen } from "lucide-react";
import { showDocument, type LibrarySourceRow } from "@/entities/docs-vault";
import { useLocalVaultActions, useLocalVaultState } from "@/entities/vault-session";
import {
  buildAskBrief,
  COMPILE_BATCH_SIZE,
  answerHistoryUnreadable,
  type LibraryUiModel,
  type WikiTemplateProblem,
  type TakeBackImport,
} from "@/features/library";
import { DocReadingPane, useBackToTop, shouldShowOutlineRail } from "@/widgets/doc-reading-pane";
import {
  DocsVaultEditor, DocsVaultViewer, DocumentActions, readWholeNotes, useWaitingDraft, type useDocumentEditing,
} from "@/widgets/docs-vault";
import type { AnswerReview } from "@/shared/lib/open-vault/library-protocol";
import { recordedInstantMs } from "@/shared/lib/library/recorded-date";
import { cn } from "@/shared/lib/cn";
import { CitationPopover, type CitationPopoverHandle, type ReaderCitation } from "@/shared/ui/citation/citation-popover";
import { IconButton } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { isAboutProperties, pageBandContent, problemNote } from "../../model/reader/page-band";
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
import { AnswerBand } from "../questions/AnswerBand";
import { AnswerFoot, AnswerHistoryNote } from "../questions/AnswerFoot";
import type { AnswerLink } from "../questions/EarlierAnswers";
import { drawnHeadings, NO_HEADINGS, type DrawnHeading } from "../../model/questions/drawn-headings";
import { useOpenAnswer } from "../../model/questions/use-open-answer";
import type { LibrarySelection, LibraryHomeSurface } from "../../model/library-selection";
import type { useLibraryReader } from "../../model/reader/use-library-reader";
import { addedToWrite, type AddedSource } from "../../model/sources/use-just-added";
import type { useLibrarySources } from "../../model/sources/use-library-sources";
import type { useLibraryTurns } from "../../model/turns/use-library-turns";
import type { useWikiTemplateProblems } from "../../model/reader/use-wiki-template-problems";

export function LibraryDocumentColumn({
  t, locale, nativeVaultRootPath, selected, setHomeSurface, skipReaderFocusRef,
  turnRunning, lintRunning, choose, busy, model, knownOriginalPaths, agent,
  answerRefresh, answerReviews, onUseAnswer, compileSources, reader, sources, turns, agentDoor, templateProblems,
  reducedMotion, landingRef, writing, onOpenLinkedPage, onOpenConcept, trailBack, addedBand, importUndo, chatBeside,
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
  /** The saved answers that ask to be looked at again, by slug. */
  answerReviews: ReadonlyMap<string, AnswerReview>;
  /** Puts the waiting new answer in the place of the saved one. */
  onUseAnswer: (slug: string) => void;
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
  importUndo: TakeBackImport | null;
  /** The conversation stands beside the page, with the Stop of what it runs. */
  chatBeside: boolean;
}) {
  const {
    opened, draftScope, selectedWikiDoc, pageIsGone, selectedOriginals, selectedSource,
    selectedAnswer, answerStanding, articleScrollRef, activeHeadingSlug,
    backToTop, reportSpy, reportBackToTop, reportAdvisoryOpen, setReportAdvisoryOpen,
    handleReportHeadingNavigate, outlineHeadings, handleHeadingNavigate, vaultSlugs, getDocContent,
    resolveImage, linkTargets, neighbours, recordedHash, changedSources,
  } = reader;
  const [nowMs] = useState(() => Date.now());
  const logScrollRef = useRef<HTMLDivElement | null>(null);
  const logBackToTop = useBackToTop(logScrollRef, opened?.kind === "log" ? "library:log" : null);
  const { revealFile, fileManager } = sources;
  const {
    pendingAskRef, fixedKeys, handleFix, pageBodyRef, findings, openCandidates, reportHeadings,
    hasOntology, handlePropose, handleLint, compileBlocked, compileTransfer, agentOnlyReason,
    checkRun, checkFolder,
  } = turns;
  const { wikiProblems, wikiPageTitle, wikiProblemFix } = templateProblems;
  const openPage = (slug: string) => choose({ kind: "wiki", slug });
  const answerLink = (slug: string): AnswerLink => {
    const page = model.pagesBySlug.get(slug);
    const writtenAt = page?.compiledAt ? recordedInstantMs(page.compiledAt) : null;
    return {
      slug,
      says: page?.summary || page?.title || slug,
      when: wikiDayText(writtenAt, nowMs, locale, t),
    };
  };
  const openAnswer = useOpenAnswer({
    answer: selectedAnswer, replacedBy: answerStanding?.replacedBy ? answerLink(answerStanding.replacedBy) : null,
    rewrites: answerRefresh.rewrites, reviews: answerReviews, sources: model.sources, articleScrollRef, landingRef,
  });
  const { draft } = openAnswer;
  /** The page the reader draws: the open one, or the new answer waiting for it. */
  const drawnDoc = draft?.doc ?? selectedWikiDoc;
  const pageSlug = drawnDoc?.slug ?? null;
  useEffect(() => (pageSlug === null ? undefined : showDocument(pageSlug)), [pageSlug]);
  const { canEdit, editing, setEditing, openAtLine } = writing;
  useKeptReadingPlace(nativeVaultRootPath, editing ? null : pageSlug, articleScrollRef);
  const { fileHandles } = useLocalVaultState("fileHandles");
  const { createDoc, saveDoc } = useLocalVaultActions();
  const readWhole = useMemo(() => readWholeNotes(fileHandles), [fileHandles]);
  const waitingText = useWaitingDraft(draftScope, pageSlug ?? "", !editing);
  const unsavedText = canEdit ? waitingText : null;
  /** The fault the editor was opened to mend; it stays in view until a save has mended it. */
  const [mending, setMending] = useState<WikiTemplateProblem | null>(null);
  const isMendingStill = mending !== null && wikiProblems.some(({ code, line }) => code === mending.code && line === mending.line);
  const band = useMemo(() => pageBandContent({ changedSources: selectedAnswer ? NONE_CHANGED : changedSources, problems: wikiProblems, t }), [changedSources, selectedAnswer, t, wikiProblems]);
  const write = (problem: WikiTemplateProblem | null) => {
    // Closing the editor gives the page back where it was being read.
    if (pageSlug && articleScrollRef.current) landingRef.current = { slug: pageSlug, top: articleScrollRef.current.scrollTop };
    setMending(problem);
    setEditing(true, problem?.line ?? (problem && isAboutProperties(problem) ? 'fields' : null));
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
  const isDraft = draft !== null;
  // The folder answers a page's headings: it does not hold a draft, and an answer leaves its empty sections out.
  const listsAsDrawn = isDraft || selectedAnswer !== null;
  const [asDrawn, setAsDrawn] = useState<DrawnHeading[]>(NO_HEADINGS);
  // The file's hold the outline's place until the page is drawn.
  const headings = listsAsDrawn && asDrawn.length > 0 ? asDrawn : outlineHeadings;
  const onBodyPainted = useCallback((body: { titled: boolean } | null, citations: ReadonlyMap<string, number>) => {
    painted.set(body === null ? null : citations);
    if (body === null) return;
    standWherePageLands();
    setAsDrawn(listsAsDrawn ? drawnHeadings(pageBodyRef.current) : NO_HEADINGS);
  }, [listsAsDrawn, pageBodyRef, painted, standWherePageLands]);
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
  const rewriteAnswer = selectedAnswer && agent.route === "agent" && nativeVaultRootPath && !answerHistoryUnreadable(selectedAnswer.slug, selectedAnswer.frontmatter)
    ? () => void answerRefresh.begin(selectedAnswer.slug)
    : null;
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
          shouldShowOutlineRail(headings.length)
            ? {
                headings,
                activeHeadingSlug,
                onHeadingClick: handleHeadingNavigate,
              }
            : null
        }
        backToTop={backToTop}
      >
        <WikiPageHeader
          doc={drawnDoc ?? selectedWikiDoc}
          originals={draft?.originals ?? selectedOriginals}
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
          ) : draft ? null : reveal}
          trailBack={trailBack}
          isDraft={isDraft}
          earlier={draft ? null : { answers: (answerStanding?.earlier ?? []).map(answerLink), onOpen: openPage }}
          t={t}
        />
        {selectedAnswer ? null : (
          <WikiPageBand
            key={`band:${selectedWikiDoc.slug}`}
            content={band}
            onOpenSource={(path) => choose({ kind: "source", path })}
            onMend={canEdit ? write : null}
            rewrite={changedRows.length > 0 ? writingOf(changedRows) : null}
            fix={wikiProblemFix}
            onOpenChecks={() => choose({ kind: "report" })}
          />
        )}
        {selectedAnswer ? (
          <>
            <AnswerBand
              key={openAnswer.thread}
              state={openAnswer.band}
              bandRef={openAnswer.bandRef}
              onRewrite={rewriteAnswer}
              agentDoor={agentDoor}
              busy={turnRunning || answerRefresh.running !== null}
              onStop={chatBeside ? null : answerRefresh.stop}
              onUse={() => onUseAnswer(selectedAnswer.slug)}
              onKeep={() => answerRefresh.dismiss(selectedAnswer.slug)}
              onSeeSaved={openAnswer.readSaved}
              onSeeDraft={openAnswer.readDraft}
              onOpenCurrent={openPage}
              pageTitle={(slug) => model.pagesBySlug.get(slug)?.title ?? slug}
              knownOriginalPaths={knownOriginalPaths}
              onCitationPress={onCitationPress}
            />
            <AnswerHistoryNote
              problem={answerStanding?.historyProblem ?? null}
              isBlocked={!answerStanding?.replacedBy && answerHistoryUnreadable(selectedAnswer.slug, selectedAnswer.frontmatter)}
              t={t}
            />
          </>
        ) : null}
        <div
          ref={pageBodyRef}
          className="relative isolate mt-3 data-[selecting=true]:[&>:not([data-testid=library-selection-ask])_*]:text-[color:var(--color-text-quaternary)]"
        >
          <DocsVaultViewer
            // The older text stays until the newer one is ready, so an answer never goes blank on its way to another.
            key={openAnswer.thread ?? pageSlug}
            doc={drawnDoc ?? selectedWikiDoc}
            vaultSlugs={vaultSlugs}
            onNavigate={onOpenLinkedPage}
            getDocContent={getDocContent}
            resolveImage={resolveImage}
            knownOriginalPaths={knownOriginalPaths}
            titleDrawnAbove
            unsavedText={draft?.reading ?? unsavedText}
            onSourceNavigate={openSourceAt}
            linkTargets={linkTargets}
            onConceptNavigate={onOpenConcept}
            onCitationPress={onCitationPress}
            markSourceLines
            onBodyPainted={onBodyPainted}
          />
          {agent.route === "agent" && !isDraft ? (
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
            originals={draft?.originals ?? selectedOriginals}
            isPresent={(path) => knownOriginalPaths.has(path)}
            linkedFrom={draft ? NO_LINKS : neighbours.linkedFrom}
            concepts={draft ? NO_LINKS : neighbours.concepts}
            onOpenSource={(path) => choose({ kind: "source", path })}
            onOpenPage={(slug) => choose({ kind: "wiki", slug })}
            onOpenConcept={onOpenConcept}
            t={t}
          />
        ) : null}
        <CitationPopover
          key={`foot:${selectedWikiDoc.slug}`}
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
              key={`basis:${selectedWikiDoc.slug}`}
              content={draft ? null : band}
              onOpenSource={(path) => choose({ kind: "source", path })}
              onMend={null}
              rewrite={null}
              fix={null}
              onOpenChecks={() => choose({ kind: "report" })}
            />
            <AnswerFoot
              onHome={() => { choose(null); setHomeSurface("questions"); }}
              onRewrite={openAnswer.band === null && rewriteAnswer ? () => {
                // The band that follows it stands over the answer.
                if (articleScrollRef.current) articleScrollRef.current.scrollTop = 0;
                rewriteAnswer();
              } : null}
              busy={turnRunning}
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
          added={addedBand && { files: addedBand, undo: importUndo, waiting: addedToWrite(addedBand, model.sources), writing: writingOf(addedToWrite(addedBand, model.sources).slice(0, COMPILE_BATCH_SIZE)) }}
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
const NONE_CHANGED: never[] = [];
const NO_LINKS: never[] = [];
