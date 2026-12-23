import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { useOpenWhereWaiting } from '@/features/agent-attention';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import type { Basis, OrganizationFlow, ProcessFlow } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/folder-contents';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import { Button, controlClass, FeatureStage, PageHeaderBar, WaitStage } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { FolderUnreadFilesNote, StartStage } from '@/widgets/organization-claim';
import { ORGANIZATION_TURN_SILENCE_MS, OrganizationAgentDock, OrganizationConversationDoor, useChatWidth } from '@/widgets/acp-chat-panel';
import { DiffersMark, TypeGlyphSvg } from '@/widgets/organization-map';
import { amountText, useMeasureFormat, VerdictMark, type MeasuresTranslate } from '@/widgets/organization-measure';

import type { FindFlowArrival } from '../model/find-flow-arrival';
import { arrivalWay, processBases, settleFlow, spreadFlow, walkSteps, type FlowWords, type StepPlace } from '../model/flow-geometry';
import { useFindFlow } from '../model/use-find-flow';
import { useFlowRead } from '../model/use-flow-read';
import { useKeptPane } from '../model/use-kept-pane';
import { useTextMeasure } from '../model/use-text-measure';
import { FindFlowAction } from './FindFlowAction';
import { FlowArtwork } from './FlowArtwork';
import { FlowDrawing } from './FlowDrawing';
import { FlowKey, type FlowKeyContents } from './FlowKey';
import { ProcessList } from './ProcessList';
import { StepPanel } from './StepPanel';

type FlowState = 'no-folder' | 'loading' | 'failed' | 'none' | 'ready';

/** The row names' column, which stays in view while the drawing scrolls sideways. */
const NAMES_WIDTH = 176;
const DRAWING_FOOT_PX = 24;
const TRANSFER_ID = 'flow-find-transfer';

/**
 * `/flow`: one process of an organization folder drawn left to right. Rows are the seats and units
 * that do its steps, a step is a mark in its doer's row, an arrow wears the basis it rests on, a
 * decision is a gate on the way out of a step; the key holds one account in front of the others.
 * Pressing a step opens its panel at the right inset. With more than one process a list stands at
 * the left; a work with no steps offers to find its flow in the sources, in the folder's
 * conversation docked beside the page.
 */
export function FlowPage() {
  const t = useTranslations('organization');
  const knownFailure = useKnownFailure();
  const tRail = useTranslations('navRail');
  const tMeasures = useTranslations('organization.measures') as unknown as MeasuresTranslate;
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const organizationFolder = isOrganizationFolder(vault.manifest);
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const read = useFlowRead(organizationFolder && !vaultLoading ? rootPath : null, vault.manifest);
  const locale = useLocale();
  const folder = useVaultSessionIdentityScope();
  const find = useFindFlow({ rootPath: organizationFolder ? rootPath : null, folder, folderName: vault.handle?.name ?? '', locale, reread: read.retry });
  useOpenWhereWaiting(find.agent.runtime ? rootPath : null, DESTINATION_ADDRESS.flow, () => find.agent.setOpen(true));
  const chatWidth = useChatWidth();
  const dockShown = find.dockReady && organizationFolder && rootPath !== null && find.agent.runtime !== null;
  const dockCoversPage = useViewportBelow(1280) && dockShown && find.agent.open;
  const reduced = usePrefersReducedMotion();

  const flow: OrganizationFlow | null = read.value;
  // The process, its pressed step, the held basis and the drawing's place wait for the person's return.
  const [chosen, setChosen] = useArrivalMemory<string | null>(rootPath && `${rootPath}:flow-process`, null);
  const process: ProcessFlow | null = flow ? flow.processes.find((entry) => entry.slug === chosen) ?? flow.processes[0] ?? null : null;
  const [asked, setAsked] = useState<string | null>(null);
  const pressFind = (work: string) => {
    setAsked(work);
    void find.press(work);
  };
  // A find that wrote the steps of a work shows that work's flow.
  const arrival = find.arrival && !find.finding ? find.arrival : null;
  useLayoutEffect(() => {
    if (arrival && arrival.steps > 0) setChosen(arrival.process);
  }, [arrival, setChosen]);

  const state: FlowState = vaultLoading
    ? 'loading'
    : mode === 'no-folder'
      ? 'no-folder'
      : read.failed
        ? 'failed'
        : !flow
          ? 'loading'
          : process ? 'ready' : 'none';

  const findAction = (work: { slug: string; title: string }, place: 'stage' | 'drawing' | 'list', testId: string) => (
    <FindFlowAction
      place={place}
      dockReady={find.dockReady}
      connecting={find.connecting}
      finding={find.finding && asked === work.slug}
      running={find.running}
      describedBy={place === 'list' ? undefined : TRANSFER_ID}
      label={place === 'list' ? `${t('flow.find')}: ${work.title}` : undefined}
      onPress={() => pressFind(work.slug)}
      testId={testId}
    />
  );
  const showList = flow !== null && (flow.processes.length > 1 || (flow.withoutSteps.length > 0 && (flow.processes.length > 0 || flow.withoutSteps.length > 1)));
  const transfer = find.dockReady ? (
    <p id={TRANSFER_ID} data-testid="flow-find-transfer" className="max-w-[26rem] text-label leading-label text-[color:var(--color-text-tertiary)]">{t('flow.transferAction', { action: t('flow.find') })} {t('transfer')}</p>
  ) : null;
  const unreadNote = <FolderUnreadFilesNote rootPath={organizationFolder && !vaultLoading ? rootPath : null} folderStamp={vault.manifest} />;
  const arrivalLine = arrival ? <FindFlowArrivalLine arrival={arrival} /> : null;

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        inert={dockCoversPage}
        data-testid="flow"
        data-flow-state={state}
        data-flow-process={state === 'ready' ? process?.slug : undefined}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar
          frame="page"
          title={tRail('flow')}
          door={dockShown ? <OrganizationConversationDoor agent={find.agent} onClose={find.dock.onClose} /> : null}
        />
        <div className="relative flex min-h-0 min-w-0 flex-1">
        {state === 'loading' ? (
          <div className="flex flex-1 items-center justify-center">
            <WaitStage mark="reading" delayed data-testid="flow-reading" title={t('flow.reading')} />
          </div>
        ) : state === 'failed' ? (
          <div className="flex flex-1 items-center justify-center">
            <WaitStage
              title={t('readFailed')}
              detail={knownFailure(read.failedReason)}
              data-failure-detail={read.failedReason ?? undefined}
              data-testid="flow-failed"
              action={(
                <Button type="button" variant="outline" className="mt-5" onClick={read.retry} data-testid="flow-read-again">
                  {t('readAgain')}
                </Button>
              )}
            />
          </div>
        ) : state === 'no-folder' ? (
          <div className="flex flex-1 items-center justify-center">
            <FeatureStage
              data-testid="flow-no-folder"
              art={() => <FlowArtwork />}
              title={t('flow.title')}
              body={t('flow.emptyBody')}
              action={<OpenVaultCta testId="flow-open-vault" />}
            />
          </div>
        ) : flow ? (
          <>
            {showList ? (
              <ProcessList flow={flow} shown={process?.slug ?? null} onShow={setChosen} findFor={(work) => findAction(work, 'list', 'flow-find-work')} />
            ) : null}
            {state === 'ready' && process ? (
              <ProcessView
                key={`${rootPath ?? ''}\u0000${process.slug}`}
                flow={process}
                rootPath={rootPath}
                manifestDocs={vault.manifest?.docs ?? null}
                reduced={reduced}
                staleAfterFailure={read.staleAfterFailure}
                header={(
                  <div className="flex flex-col items-end gap-1 text-right @max-[36rem]/flow-process:items-start @max-[36rem]/flow-process:text-left">
                    {findAction({ slug: process.slug, title: process.title }, 'drawing', 'flow-find')}
                    {transfer}
                  </div>
                )}
                arrivalLine={arrivalLine}
                unreadNote={unreadNote}
                tMeasures={tMeasures}
              />
            ) : (
              <div className="flex min-w-0 flex-1 items-center justify-center px-6">
                {flow.withoutSteps[0] ? (
                  <FeatureStage
                    data-testid="flow-none"
                    art={() => <FlowArtwork />}
                    title={t('flow.emptyTitle')}
                    body={t('flow.emptyBody')}
                    action={findAction(flow.withoutSteps[0], 'stage', 'flow-find-stage')}
                    note={<span className="flex flex-col items-center gap-2">{unreadNote}{arrivalLine}{transfer}</span>}
                  />
                ) : (
                  <div className="flex min-w-0 flex-col items-center gap-4">
                    <StartStage
                      testId="flow-none"
                      art={() => <FlowArtwork />}
                      title={t('flow.emptyTitle')}
                      rootPath={rootPath}
                      agentMissing={find.agent.route === 'unavailable'}
                      kind="work"
                    />
                    {unreadNote}
                  </div>
                )}
              </div>
            )}
          </>
        ) : null}
        </div>
      </main>
      {dockShown && find.agent.runtime && rootPath ? (
        <OrganizationAgentDock
          askDoor={DESTINATION_ADDRESS.flow}
          label={tRail('flow')}
          open={find.agent.open}
          runtime={find.agent.runtime}
          runtimes={find.agent.runtimes}
          onRuntimeChange={find.agent.setRuntimeId}
          vaultRoot={rootPath}
          mcpServers={find.agent.mcpServers}
          openingRequest={find.agent.openingRequest}
          onTurnActivityChange={find.agent.setActivity}
          {...find.dock}
          // A find this screen sent reads several sources and writes in one answer, quiet meanwhile.
          turnSilenceLimitMs={find.finding ? ORGANIZATION_TURN_SILENCE_MS : undefined}
          chatWidth={chatWidth}
        />
      ) : null}
    </div>
  );
}

/** The glyph a row's head shows: units and seats only. */
const rowGlyph = (type: unknown): 'unit' | 'role' | null => (type === 'unit' || type === 'role' ? type : null);

/** The arrivals already played, by folder and process: the light runs once per arrival. */
const playedArrivals = new Set<string>();

/** One process: its name and facts floating at the top left, the drawing, the key, and the pressed step's panel. */
function ProcessView({ flow, rootPath, manifestDocs, reduced, staleAfterFailure, header, arrivalLine, unreadNote, tMeasures }: {
  flow: ProcessFlow;
  rootPath: string | null;
  manifestDocs: ReadonlyArray<{ slug: string; frontmatter?: Record<string, unknown> | null }> | null;
  reduced: boolean;
  staleAfterFailure: boolean;
  header: ReactNode;
  arrivalLine: ReactNode;
  unreadNote: ReactNode;
  tMeasures: MeasuresTranslate;
}) {
  const t = useTranslations('organization');
  const format = useMeasureFormat();
  const measure = useTextMeasure();
  const amount = useCallback((value: number, unit: string | null) => amountText(tMeasures, format, value, unit), [format, tMeasures]);
  const targetText = useCallback((measure: ProcessFlow['goals'][number]['measures'][number]) => (measure.target ? `${measure.target.bound === 'at_most' ? '≤' : '≥'} ${amount(measure.target.value, measure.unit)}` : '–'), [amount]);
  const goalWords = useCallback((goal: ProcessFlow['goals'][number]) => {
    const first = goal.measures[0];
    if (!first || first.latest === null) return goal.title;
    return t('flow.goalMeasure', { goal: goal.title, latest: amount(first.latest, first.unit), target: targetText(first) });
  }, [amount, t, targetText]);
  const goalLines = useCallback((goal: ProcessFlow['goals'][number]) => {
    const first = goal.measures[0];
    return { name: goal.title, detail: first && first.latest !== null ? t('flow.goalDetail', { latest: amount(first.latest, first.unit), target: targetText(first) }) : null };
  }, [amount, t, targetText]);
  const words: FlowWords = useMemo(() => ({
    pastDue: t('flow.pastDue'),
    due: (date) => t('due', { date: format.date(date) }),
    decides: (who) => t('flow.decides', { who }),
    goal: goalLines,
    orderNotStated: t('flow.orderNotStated'),
  }), [format, goalLines, t]);
  // The room the drawing may spread over is the body's, panel or not, so opening the panel moves nothing in it.
  const [room, setRoom] = useState(0);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setRoom(Math.max(0, Math.floor(body.clientWidth - NAMES_WIDTH))));
    observer.observe(body);
    return () => observer.disconnect();
  }, []);
  // Settled once per process and type; a resize only spreads the settled columns over the room.
  const settled = useMemo(() => settleFlow(flow, measure, words), [flow, measure, words]);
  const geometry = useMemo(() => spreadFlow(settled, room), [settled, room]);

  // The key: what is hovered or focused shows for as long as it is; what is pressed holds.
  const [hoveredBasis, setHoveredBasis] = useState<Basis | null>(null);
  const [held, setHeld] = useArrivalMemory<Basis | null>(rootPath && `${rootPath}:flow-basis:${flow.slug}`, null);
  const emphasis = hoveredBasis ?? held;
  const keyContents: FlowKeyContents = useMemo(() => ({
    bases: processBases(flow),
    hollow: flow.steps.some((step) => step.onlyWritten),
    differs: flow.steps.some((step) => step.takesDiffer) || flow.gates.some((gate) => gate.thresholdsDiffer || gate.decidedByDiffers) || flow.count.differingClaims.length > 0,
    notKnown: flow.steps.some((step) => step.noDoer),
  }), [flow]);

  const [hoveredStep, setHoveredStep] = useState<number | null>(null);
  const [pressedSlug, setPressedSlug] = useArrivalMemory<string | null>(rootPath && `${rootPath}:flow-step:${flow.slug}`, null);
  // Pressed by keyboard here, so the panel takes the focus; never on a return.
  const [viaKeyboard, setViaKeyboard] = useState(false);
  // A step that a re-read removed is not pressed.
  const pressedStep = geometry.steps.find((step) => step.slug === pressedSlug) ?? null;
  const paneRef = useRef<HTMLDivElement | null>(null);
  const paneScroll = useKeptPane(rootPath && `${rootPath}:flow:${flow.slug}`, paneRef);
  const stepsRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const focusStep = (index: number) => stepsRef.current?.querySelector<HTMLButtonElement>(`[data-index="${index}"]`)?.focus();
  const press = (index: number, via: 'pointer' | 'keyboard') => {
    const step = geometry.steps[index];
    if (!step) return;
    setPressedSlug(pressedStep?.slug === step.slug && via === 'pointer' ? null : step.slug);
    setViaKeyboard(via === 'keyboard');
  };
  const closePanel = (returnFocus: boolean) => {
    const index = pressedStep?.index ?? null;
    setPressedSlug(null);
    if (returnFocus && index !== null) focusStep(index);
  };
  // A pressed step and its gate's list stay clear of the panel: the pane scrolls sideways only when the panel would cover them.
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane || !pressedStep) return;
    const visibleRight = pane.scrollLeft + pane.clientWidth;
    const right = NAMES_WIDTH + pressedStep.extent.right + 24;
    const left = pressedStep.extent.left - 24;
    let next = pane.scrollLeft;
    if (right > visibleRight) next = pane.scrollLeft + (right - visibleRight);
    if (next > left) next = Math.max(0, left);
    if (next !== pane.scrollLeft) pane.scrollTo({ left: next, behavior: reduced ? 'auto' : 'smooth' });
  }, [pressedStep, reduced]);

  // The arrival light, once per arrival of this process; never under reduced motion.
  const arrivalKey = `${rootPath ?? ''}\u0000${flow.slug}`;
  const way = useMemo(() => arrivalWay(flow), [flow]);
  const [lightDone, setLightDone] = useState(() => reduced || playedArrivals.has(arrivalKey));
  useEffect(() => {
    playedArrivals.add(arrivalKey);
  }, [arrivalKey]);
  const lightWay = !lightDone && !reduced && way ? way : null;
  const arrived = useCallback(() => setLightDone(true), []);

  const stepName = (step: StepPlace) => {
    const doers = step.step.doers.map((doer) => doer.title).join(', ');
    // Numbered among the ordered steps only: a step no then touches says its order is not stated.
    const position = step.step.number === null ? t('flow.orderNotStated') : t('flow.stepOrdinal', { number: step.step.number, count: flow.count.ordered });
    const values = { position, title: step.step.title };
    if (doers) return t('flow.stepName', { ...values, doers });
    const processDoer = step.step.row ? flow.rows.find((row) => row?.slug === step.step.row)?.title : null;
    return processDoer ? t('flow.stepNameProcessDoer', { ...values, doer: processDoer }) : t('flow.stepNameNoDoer', values);
  };
  const walk = (from: number, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown') => focusStep(walkSteps(geometry.steps, from, key));
  const letGoOnEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    if (pressedStep) {
      event.stopPropagation();
      const within = event.target instanceof Node && Boolean(panelRef.current?.contains(event.target) || stepsRef.current?.contains(event.target));
      closePanel(within || viaKeyboard);
      return;
    }
    if (held) {
      event.stopPropagation();
      setHeld(null);
    }
  };

  const processGoals = flow.goals.filter((goal) => goal.changes.includes(flow.slug));
  const processCommitments = flow.commitments.filter((commitment) => commitment.about === flow.slug);
  const rowTypes = useMemo(() => new Map((manifestDocs ?? []).map((doc) => [doc.slug, doc.frontmatter?.type])), [manifestDocs]);

  return (
    <section
      aria-labelledby="flow-process-title"
      data-testid="flow-process-view"
      data-flow-emphasis={emphasis ?? undefined}
      data-flow-held={held ?? undefined}
      data-flow-arrival={lightWay ? 'travelling' : 'rested'}
      onKeyDown={letGoOnEscape}
      className="@container/flow-process relative flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <header className="flex min-w-0 items-start justify-between gap-6 pb-2 pl-6 pr-10 pt-5 @max-[36rem]/flow-process:flex-col @max-[36rem]/flow-process:gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 id="flow-process-title" data-testid="flow-process-title" className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{flow.title}</h2>
            <p data-testid="flow-process-facts" className="flex flex-wrap items-center gap-x-2 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
              <span>{t('flow.stepsTotal', { count: flow.count.steps })}</span>
              {flow.count.byBasis.map((entry) => (
                <span key={entry.basis}>
                  <span aria-hidden className="pr-2">·</span>
                  {t(`flow.basisCount.${entry.basis}`, { count: entry.steps })}
                </span>
              ))}
              {flow.count.differingClaims.map((claim) => (
                <span key={claim.value} className="flex items-center gap-1 text-[color:var(--organization-map-differs)]">
                  <DiffersMark />
                  {t('flow.sourceSays', { value: claim.value })}
                </span>
              ))}
            </p>
          </div>
          <p data-testid="flow-purpose" className="max-w-[44rem] text-label leading-label text-[color:var(--color-text-tertiary)]">{t('flow.purpose')}</p>
          {processGoals.length > 0 || processCommitments.length > 0 ? (
            <p className="flex flex-wrap items-center gap-2">
              {processGoals.map((goal) => (
                <span key={goal.slug} data-testid="flow-process-measure" className="flex items-center gap-1.5 rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-2 py-0.5 text-label leading-label text-[color:var(--color-text-secondary)]">
                  <TypeGlyphSvg type="goal" size={12} className="flex-none text-[color:var(--color-text-tertiary)]" />
                  {goalWords(goal)}
                  {goal.measures[0] ? <VerdictMark kind={goal.measures[0].verdict} size={12} /> : null}
                </span>
              ))}
              {processCommitments.map((commitment) => (
                <span key={commitment.slug} className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
                  {commitment.title}
                  {commitment.pastDue ? <span className="text-[color:var(--organization-map-past-due)]">{t('flow.pastDue')}</span> : null}
                </span>
              ))}
            </p>
          ) : null}
          {unreadNote}
          {arrivalLine}
          {staleAfterFailure ? <p role="status" className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('readFailed')}</p> : null}
        </div>
        {header}
      </header>
      <div ref={bodyRef} className="relative flex min-h-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={paneScroll}
        data-testid="flow-pane"
        className="atlas-scroll-quiet relative min-h-0 min-w-0 flex-1 overflow-auto"
      >
        <div className="relative flex" style={{ width: NAMES_WIDTH + geometry.width, paddingBottom: DRAWING_FOOT_PX, paddingTop: 8 }}>
          {geometry.rows.slice(1).map((row) => (
            <div key={`edge-${row.top}`} aria-hidden className="pointer-events-none absolute inset-x-0 h-px bg-[color:var(--color-border-soft)]" style={{ top: 8 + row.top }} />
          ))}
          <div className="sticky left-0 z-10 flex-none bg-[color:var(--color-canvas)]" style={{ width: NAMES_WIDTH, height: geometry.height }}>
            {geometry.rows.map((row) => (
              <div key={row.slug ?? 'not-known'} data-testid="flow-row" data-row={row.slug ?? ''} className="absolute left-6 right-3 flex -translate-y-1/2 items-center gap-2.5" style={{ top: row.markY }}>
                {row.slug ? (
                  // An empty frame reads as a checkbox: a row whose type is not known yet keeps only the space.
                  <span className={cn('flex size-6 flex-none items-center justify-center text-[color:var(--color-text-tertiary)]', rowGlyph(rowTypes.get(row.slug)) && 'rounded-chip border border-[color:var(--color-border-strong)] bg-[color:var(--color-panel)]')}>
                    {rowGlyph(rowTypes.get(row.slug)) ? <TypeGlyphSvg type={rowGlyph(rowTypes.get(row.slug))!} size={13} /> : null}
                  </span>
                ) : (
                  <svg aria-hidden width="24" height="24" viewBox="0 0 24 24" className="flex-none text-[color:var(--organization-map-stub)]">
                    <line x1="4" y1="12" x2="15" y2="12" stroke="currentColor" strokeWidth="1" />
                    <circle cx="18" cy="12" r="2.6" fill="none" stroke="currentColor" strokeWidth="1" />
                  </svg>
                )}
                <span className={cn('line-clamp-2 min-w-0 break-keep text-body leading-body [overflow-wrap:anywhere]', row.slug ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')}>
                  {row.title ?? t('map.notKnownYet')}
                </span>
              </div>
            ))}
          </div>
          <FlowDrawing
            geometry={geometry}
            emphasis={emphasis}
            selected={pressedStep?.slug ?? null}
            hovered={hoveredStep}
            onHover={setHoveredStep}
            onPress={press}
            onWalk={walk}
            stepName={stepName}
            arrival={lightWay}
            onArrived={arrived}
            stepsRef={stepsRef}
          />
        </div>
      </div>
      <FlowKey contents={keyContents} held={held} onHover={setHoveredBasis} onHold={setHeld} />
      </div>
      {/* The panel takes its own place beside the drawing, so it covers no step; the drawing scrolls instead. */}
      {pressedStep ? (
        <StepPanel
          key={pressedStep.slug}
          flow={flow}
          step={pressedStep.step}
          panelRef={panelRef}
          takeFocus={viaKeyboard}
          onClose={() => closePanel(true)}
        />
      ) : null}
      </div>
    </section>
  );
}

/** The one sentence a finished find turn ends on: the new steps of the work it asked about, and the questions it asked. */
function FindFlowArrivalLine({ arrival }: { arrival: FindFlowArrival }) {
  const t = useTranslations('organization');
  return (
    <p data-testid="flow-arrival" role="status" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-body leading-body text-[color:var(--color-text-secondary)]">
      <span>{arrival.steps > 0 ? t('flow.foundSteps', { count: arrival.steps, title: arrival.title }) : t('flow.foundNothing', { title: arrival.title })}</span>
      {arrival.questions > 0 ? (
        <Link to="/$locale/organization/" data-testid="flow-arrival-questions" className={cn(controlClass({ shape: 'link', size: 'md', tone: 'accent', hoverInk: 'strong' }), 'tabular-nums')}>
          {t('measures.questionsAsked', { count: arrival.questions })}
        </Link>
      ) : null}
    </p>
  );
}
