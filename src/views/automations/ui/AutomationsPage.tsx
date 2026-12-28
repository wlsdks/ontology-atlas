import { Plus } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import type { AutomationsSearch } from "@/shared/lib/navigation/screen-searches";
import { useEffect, useMemo, useRef, useState, useTransition, type CSSProperties } from "react";

import { OpenVaultCta } from "@/features/docs-vault-local";
import { isOntologyRoundKind, type MapCheckRun, type MapCheckSchedule, type RoundRecord, type ScheduleRecord } from "@/entities/library-round";
import { useLocalVaultState } from "@/entities/vault-session";
import type { SchedulesRunnerValue } from "@/features/library-rounds";
import { isScheduledActive, useAutomationsStage, useScheduledRuns } from "@/features/work-run";
import { useNavigate } from '@tanstack/react-router';
import { useHydrated } from "@/shared/lib/render-timing/use-hydrated";
import { cn } from "@/shared/lib/cn";
import { usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { MOTION } from "@/shared/motion";
import { SPRING, springEasing, springSettleMs } from "@/shared/motion/spring";
import { ACTIONS_AS_ICONS } from '@/shared/ui/layout/page-header-bar';
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { closeKeepingUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import { RoundsLedger } from "@/widgets/round-ledger";
import { Button, FeatureStage, PageHeaderBar, TabBar, useToast, WaitStage } from "@/shared/ui";
import { BrandPortrait } from "@/shared/ui/marks/moru/brand-portrait";

import { PAGE_FRAME_FORM, PAGE_LEDE, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from "@/shared/ui/tokens/page-frame";
import { AutomationScheduleRow } from "./AutomationScheduleRow";
import { AutomationLaneFacts, AutomationListPanel } from "./automation-list-layout";
import { AutomationHistoryHeading, AutomationRunHistory, isGap, AutomationUnrecorded, WARNING_INK } from "./AutomationRunHistory";
import { AUTOMATIONS_RUNNING_ID } from "./AutomationScheduleActions";
import { BLOCK_ICONS } from "./AutomationBlockGlyph";
import { AutomationStartList, AutomationStartRow, AutomationStarts } from "./AutomationStarts";
import { ScheduledRunStage } from "./ScheduledRunStage";
import listStyles from "./automation-list-frame.module.css";

import { AutomationBuilder } from "./AutomationBuilder";
import { chainNeedsAgent, chainStartingWith, LANE_DO_BLOCKS, MAP_CHECK_CHAIN, startingChange, type AutomationChain, type AutomationLane, type DoBlock } from "../model/automation-chain";
import { useAutomationLane } from "../model/use-automation-lane";
import { useFolderServices } from "../model/use-folder-services";
import { linesOf, runsNewestFirst } from "../model/run-order";
import { useVaultFolders } from "../model/use-vault-folders";
import { holdFor } from "@/shared/lib/scheduling/delays";

const EMPTY_RUNNER_ROUNDS: RoundRecord[] = [];
const EMPTY_MAP_CHECKS: readonly MapCheckSchedule[] = [];
const NO_MAP_CHECK_RUNS: readonly MapCheckRun[] = [];
const MAP_CHECK_SCHEDULE_PATH = ".ontology-atlas/map-check-schedule.json";

const ARRIVAL_MS = Math.max(springSettleMs(SPRING.surface), MOTION.settle.duration * 1000);

function laneOfRound(round: ScheduleRecord): AutomationLane {
  return isOntologyRoundKind(round.kind) ? "ontology" : "documents";
}

export function AutomationsPage({ runner, search }: { search: AutomationsSearch; runner: SchedulesRunnerValue | null }) {
  const t = useTranslations("automations");
  const locale = useLocale();
  const hydrated = useHydrated();
  const navigate = useNavigate({ from: '/$locale' });
  const toast = useToast();
  const reduced = usePrefersReducedMotion();
  const newButtonRef = useRef<HTMLButtonElement>(null);
  const [lane, rememberLane] = useAutomationLane(search.kind);
  const [selectedId, setSelectedId] = useState<string | null | undefined>(undefined);
  /** The builder replaces the list while it is open; `key` starts each opening fresh. */
  const [builder, setBuilder] = useState<{ round: ScheduleRecord | null; key: number; startsOn?: AutomationChain } | null>(
    () => (search.start === "map-check" ? { round: null, key: 1, startsOn: MAP_CHECK_CHAIN } : null));
  const focusNewOnReturn = useRef(false);
  /** The row that opened the builder, for the focus to come back to while the lane is still empty. */
  const startedFrom = useRef<DoBlock | null>(null);
  const startRows = useRef<Partial<Record<DoBlock, HTMLButtonElement | null>>>({});
  /** A saved automation of the other lane: the page moves to that lane and the row arrives there. */
  const [arrivingOnLane, setArrivingOnLane] = useState<{ lane: AutomationLane; id: string } | null>(null);
  const [lanePending, startLaneTransition] = useTransition();

  const allRounds = runner?.rounds ?? EMPTY_RUNNER_ROUNDS;
  const mapChecks = runner?.mapCheck.schedules ?? EMPTY_MAP_CHECKS;
  const allSchedules = useMemo((): readonly ScheduleRecord[] => [...allRounds, ...mapChecks], [allRounds, mapChecks]);
  const rounds = useMemo(() => allSchedules.filter((round) => laneOfRound(round) === lane), [allSchedules, lane]);
  const requestedRound = search.round;
  const selected = rounds.find((round) => round.id === (selectedId === undefined ? requestedRound : selectedId)) ?? null;
  const history = useLaneHistory(runner, lane, rounds, selected);
  // This screen is the stage of every scheduled run: the card stands down and results read here.
  useAutomationsStage(hydrated);
  const scheduledRuns = useScheduledRuns();
  const stagedRun = scheduledRuns.findLast(isScheduledActive) ?? null;
  const landedRunId = search.run;

  const selectLane = (nextLane: AutomationLane) => {
    rememberLane(nextLane);
    const { round: _round, start: _start, ...rest } = search;
    startLaneTransition(() => void navigate({ to: "/$locale/automations/", search: { ...rest, kind: nextLane }, resetScroll: false }));
    setSelectedId(undefined);
    setBuilder(null);
  };

  const openBuilder = (round: ScheduleRecord | null, startsOn?: AutomationChain) => {
    startedFrom.current = startsOn?.do ?? null;
    setBuilder((current) => ({ round, key: (current?.key ?? 0) + 1, startsOn }));
  };
  const closeBuilder = () => {
    focusNewOnReturn.current = true;
    setBuilder(null);
  };
  // The address asked for the blocks once: a reload after this shows the schedules.
  useEffect(() => {
    if (!search.start) return;
    const { start: _start, ...rest } = search;
    void navigate({ to: "/$locale/automations/", search: rest, replace: true, resetScroll: false });
  }, [navigate, search]);
  useEffect(() => {
    if (builder || !focusNewOnReturn.current) return;
    focusNewOnReturn.current = false;
    const row = startedFrom.current === null ? null : startRows.current[startedFrom.current];
    (row ?? newButtonRef.current)?.focus({ preventScroll: true });
  }, [builder]);

  const saveFromBuilder = async (round: ScheduleRecord) => {
    if (!runner) return false;
    const editing = builder?.round ?? null;
    const ok = editing ? await runner.update(round) : (await runner.save(round)).ok;
    if (!ok) return false;
    toast.show(t(editing ? "edited" : "saved", { name: round.name }), "success");
    if (laneOfRound(round) !== lane) {
      setArrivingOnLane({ lane: laneOfRound(round), id: round.id });
      selectLane(laneOfRound(round));
    } else if (!editing && rounds.length > 0) setSeen((current) => ({ ...current, arrived: new Set([round.id]) }));
    return true;
  };

  const ready = hydrated && (runner?.storeStatus === "ok" || runner?.storeStatus === "missing");
  const state = !hydrated || !runner ? "loading" : runner.storeStatus === "no-vault" ? "no-vault"
    : runner.storeStatus === "loading" ? "loading" : ready ? "ready" : runner.storeStatus === "unavailable" ? "unavailable" : "malformed";
  const add = () => openBuilder(null);
  const building = ready && builder !== null;
  const folders = useVaultFolders(building, locale);
  const services = useFolderServices();

  const empty = !ready || rounds.length === 0;
  const stage = usePanelPresence(empty);
  /* Empty to filled (or back) within one lane, not a tab switch or a load. */
  const [seen, setSeen] = useState<{ lane: AutomationLane; ready: boolean; empty: boolean; arrived: ReadonlySet<string> | null }>(
    { lane, ready, empty, arrived: null });
  if (seen.lane !== lane || seen.ready !== ready || seen.empty !== empty) {
    const inPlace = seen.lane === lane && seen.ready && ready;
    const arrived = inPlace && seen.empty && !empty;
    const crossed = ready && arrivingOnLane?.lane === lane ? arrivingOnLane.id : null;
    setSeen({ lane, ready, empty, arrived: crossed ? new Set([crossed]) : arrived ? new Set(rounds.map((round) => round.id)) : null });
    if (crossed) setArrivingOnLane(null);
    if (arrived) setSelectedId(null);
  }
  useEffect(() => {
    if (!seen.arrived) return;
    const timer = holdFor(() => setSeen((current) => ({ ...current, arrived: null })), ARRIVAL_MS);
    return () => timer();
  }, [seen.arrived]);
  const arrival = (id: string): { className?: string; style?: CSSProperties } => {
    if (!seen.arrived?.has(id)) return {};
    if (reduced) return { className: "motion-swap-in" };
    return {
      className: listStyles.arriving,
      style: { "--arrive-rise-duration": `${springSettleMs(SPRING.surface)}ms`, "--arrive-rise-easing": springEasing(SPRING.surface) } as CSSProperties,
    };
  };

  const loading = state === "loading";
  const staged = !loading && empty;
  const mapCheckUnread = lane === "ontology" && (runner?.mapCheck.storeStatus === "malformed" || runner?.mapCheck.storeStatus === "unavailable")
    ? t("mapCheck.unread", { file: MAP_CHECK_SCHEDULE_PATH }) : null;
  const schedulesNewer = runner?.state?.newer?.length ?? 0;
  const notices = [
    schedulesNewer > 0 ? { testId: "schedules-newer", text: t("schedulesNewer", { count: schedulesNewer }) } : null,
    mapCheckUnread ? { testId: "map-check-unread", text: mapCheckUnread } : null,
  ].flatMap((notice) => notice ?? []);
  const broken = state === "malformed" || state === "unavailable";

  const ledgerSection = history && runner ? <section data-testid="automations-run-ledger" data-history-round={selected?.id}
    aria-labelledby="automations-run-ledger-title" className="flex min-w-0 flex-col gap-3">
    {lane === "documents" && history.ran ? (
      <>
        <AutomationUnrecorded unrecorded={history.unrecorded} />
        <RoundsLedger entries={history.passes} locale={locale} titleFor={history.titleFor}
          running={runner.running && (selected ? runner.running.roundId === selected.id : rounds.some((round) => round.id === runner.running?.roundId)) ? runner.running : null}
          landedRunId={landedRunId}
          heading={<AutomationHistoryHeading name={selected?.name ?? null} onShowAll={() => setSelectedId(null)} />} />
      </>
    ) : (
      <>
        <AutomationHistoryHeading name={selected?.name ?? null} onShowAll={() => setSelectedId(null)} />
        {selected && "query" in selected && selected.query ? <p className="break-words text-body text-[color:var(--color-text-secondary)]">
          <span className="text-[color:var(--color-text-tertiary)]">{t("scopeLabel")} · </span>{selected.query}</p> : null}
        <AutomationUnrecorded unrecorded={history.unrecorded} />
        {history.ran || (history.unrecorded.length === 0 && history.newer + history.damaged === 0) ? <AutomationRunHistory key={selected?.id ?? ""} entries={history.runs} named={!selected} landedRunId={landedRunId}
          ledger={linesOf(runner.ledger)} onUndoRecheck={runner.undoRecheck} /> : null}
      </>
    )}
    {history.newer > 0 ? <p role="status" data-testid="automations-history-newer" className="break-words text-body text-[color:var(--color-text-tertiary)]">
      {t("historyNewer", { count: history.newer })}</p> : null}
    {history.damaged > 0 ? <p role="status" data-testid="automations-history-damaged" className="break-words text-body text-[color:var(--color-text-tertiary)]">
      {t("historyDamaged", { count: history.damaged })}</p> : null}
  </section> : null;

  return (
    <main id="main" tabIndex={-1} data-testid="automations" data-automations-state={state} data-automations-lane={lane}
      className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]">
      <PageHeaderBar title={t("title")}
        tabs={<TabBar placement="toolbar" ariaLabel={t("tabsAria")} activeKey={lane} onSelect={(key) => closeKeepingUnsavedText(() => selectLane(key as AutomationLane))}
          idPrefix="automations" testId="automations-tabs"
          items={[
            { key: "ontology", label: t("tabs.ontology"), testId: "automations-tab-ontology" },
            { key: "documents", label: t("tabs.documents"), testId: "automations-tab-documents" },
          ]} />}
        actions={ready && !building && !empty ? <Button ref={newButtonRef} size="sm" variant="outline" onClick={add} disabled={lanePending}
          data-testid="automations-new">
          <Plus size={ICON_SIZE.sm} aria-hidden /><span className={ACTIONS_AS_ICONS.words}>{t("builder.new")}</span>
        </Button> : null} />
      <div className={cn(PAGE_FRAME_FORM, "relative", (broken || loading) && !building ? PAGE_STAGE_FILL
        : cn("flex flex-1 flex-col pb-[var(--page-bottom-breath)]", staged && !building ? "pt-[clamp(2.5rem,9vh,6rem)] md:pt-[clamp(2.5rem,9vh,6rem)]" : "md:pt-10"))}>
        {building && runner ? (
          <section id={`automations-tabpanel-${lane}`} role="tabpanel" aria-labelledby={`automations-tab-${lane}`} className="motion-swap-in flex min-w-0 flex-1 flex-col">
            <AutomationBuilder key={builder.key} lane={lane} round={builder.round} startsOn={builder.startsOn}
              allowedHere={builder.round ? !runner.notAllowedHere.has(builder.round.id) : true}
              agent={runner.agent} inRepository={runner.inRepository}
              services={services} folders={folders}
              existingNames={allSchedules.filter((round) => round.id !== builder.round?.id).map((round) => round.name)}
              running={builder.round !== null && runner.running?.roundId === builder.round.id}
              anyRunning={runner.running !== null}
              lastFailed={builder.round !== null && lastRunFailed(runner, builder.round.id)}
              onSave={saveFromBuilder} onClose={closeBuilder}
              onShowHistory={() => {
                setSelectedId(builder.round?.id ?? null);
                setBuilder(null);
              }} />
          </section>
        ) : loading ? (
          <section id={`automations-tabpanel-${lane}`} role="tabpanel" aria-labelledby={`automations-tab-${lane}`} className="flex min-w-0 flex-1 flex-col">
            <WaitStage mark="reading" title={t("loadingTitle")} data-testid="automations-loading" aria-busy="true" delayed className={PAGE_WAIT_LIFT} />
          </section>
        ) : (
          <div data-placement={staged ? "stage" : "list"} className="relative flex min-w-0 flex-1 flex-col">
            {stage.mounted && !broken ? (
              <section id={staged ? `automations-tabpanel-${lane}` : undefined} role={staged ? "tabpanel" : undefined}
                aria-labelledby={staged ? `automations-tab-${lane}` : undefined}
                inert={stage.exiting} aria-hidden={stage.exiting || undefined}
                className={cn("flex min-w-0 flex-1 flex-col", stage.exiting && "motion-swap-out pointer-events-none absolute inset-0")}>
                <AutomationStarts testId="automations-empty-workbench" title={t("start.title")}
                  body={state === "no-vault" ? t("openFolderDescription") : t("start.body")}
                  notice={<ScheduleNotices notices={notices} className="mt-3 max-w-prose" />}>
                  {state === "no-vault" ? <OpenVaultCta testId="automations-open-vault" /> : (
                    <AutomationStartList>
                      {LANE_DO_BLOCKS[lane].map((step) => {
                        const outsideGit = step === "recheckConcepts" && runner?.inRepository === false;
                        const agent = !chainNeedsAgent(chainStartingWith(step)) ? "none" : runner?.agent === "none" ? "missing" : "used";
                        return <AutomationStartRow key={step} testId={`automation-start-${step}`} Icon={BLOCK_ICONS[step]}
                          buttonRef={(node) => { startRows.current[step] = node; }}
                          name={t(`builder.block.${step}.name`)} does={t(`builder.block.${step}.hint`)}
                          facts={outsideGit ? [t("start.onlyInGit")] : [t(`start.agent.${agent}`), t(`start.change.${startingChange(step)}`)]}
                          unavailable={outsideGit} busy={lanePending} onStart={() => openBuilder(null, chainStartingWith(step))} />;
                      })}
                    </AutomationStartList>
                  )}
                </AutomationStarts>
                {/* What ran before its schedule was removed stays, and a recheck is undone from there. */}
                {ledgerSection && staged ? <div className="mt-12">{ledgerSection}</div> : null}
              </section>
            ) : null}
            {staged && broken ? (
              <section id={`automations-tabpanel-${lane}`} role="tabpanel" aria-labelledby={`automations-tab-${lane}`} className="flex min-w-0 flex-1 flex-col">
                <FeatureStage data-testid="automations-unread" data-automations-unread={state}
                  art={() => <div className="flex justify-center"><BrandPortrait expression="curious" /></div>}
                  title={<span className="block text-balance">{t(`${state}Title`)}</span>}
                  body={<span className="break-words">{t(`${state}Description`)}</span>}
                  action={<Button variant="outline" size="lg" onClick={() => void runner?.refresh()}>{t("retry")}</Button>} />
              </section>
            ) : null}
            {!staged && runner ? (
              <div className={cn("flex min-w-0 flex-1 flex-col gap-6", seen.arrived && "motion-swap-in")}>
                <p className={`max-w-prose ${PAGE_LEDE}`}>{t("lede")}</p>
                <ScheduleNotices notices={notices} />
                {stagedRun ? <ScheduledRunStage key={stagedRun.id} run={stagedRun} /> : null}
                <section id={`automations-tabpanel-${lane}`} role="tabpanel" aria-labelledby={`automations-tab-${lane}`} className="grid min-w-0 gap-8">
                  <AutomationListPanel title={t(`${lane}.preview.title`)} count={rounds.length}
                    columns={[t(`${lane}.preview.name`), t(`${lane}.preview.cadence`), t(`${lane}.preview.last`), t("actionsColumn")]}
                    trailing={<>
                      {runner.running ? <p id={AUTOMATIONS_RUNNING_ID} role="status" className="text-body text-[color:var(--color-indigo-text-soft)]">{t("running", { name: runner.running.roundName })}</p> : null}
                    </>}>
                    {rounds.map((round, index) => <AutomationScheduleRow key={round.id} round={round} runner={runner}
                      selected={selected?.id === round.id} tabbable={selected ? selected.id === round.id : index === 0}
                      onSelect={() => setSelectedId(round.id)} onEdit={() => openBuilder(round)} arrival={arrival(round.id)} />)}
                  </AutomationListPanel>
                  {ledgerSection}
                  <AutomationLaneFacts facts={[
                    { title: t(`${lane}.facts.runs.title`), body: lane === "ontology" ? t("recheck.facts.runs") : t(`${lane}.facts.runs.body`) },
                    { title: t(`${lane}.facts.when.title`), body: t(`${lane}.facts.when.body`) },
                    { title: t(`${lane}.facts.writes.title`), body: lane === "ontology" ? t("recheck.facts.writes") : t(`${lane}.facts.writes.body`) },
                  ]} />
                </section>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </main>
  );
}

/** What keeps a schedule of this folder from being shown or run here. */
function ScheduleNotices({ notices, className }: { notices: readonly { testId: string; text: string }[]; className?: string }) {
  return notices.map(({ testId, text }) =>
    <p key={testId} role="status" data-testid={testId} className={cn(className, "break-words text-body", WARNING_INK)}>{text}</p>);
}

const NO_LINES_LEFT_OUT = { newer: 0, damaged: 0 };

function lastRunFailed({ ledger, mapCheck }: SchedulesRunnerValue, roundId: string): boolean {
  const lastCheck = runsNewestFirst(mapCheck.runs.filter((run) => run.roundId === roundId))[0];
  if (lastCheck) return lastCheck.end.startsWith("failed");
  return runsNewestFirst(linesOf(ledger).filter((entry) => entry.roundId === roundId && !entry.recheck?.undoOf))[0]?.outcome === "failed";
}

function useLaneHistory(runner: SchedulesRunnerValue | null, lane: AutomationLane, rounds: readonly ScheduleRecord[], selected: ScheduleRecord | null) {
  const vault = useLocalVaultState("manifest");
  const ledger = linesOf(runner?.ledger);
  const { newer, damaged } = runner?.ledger.status === "read" ? runner.ledger : NO_LINES_LEFT_OUT;
  // An undo line belongs to the run it undid, which shows it; it is not a run of its own.
  const laneEntries = useMemo(() => ledger.filter((entry) => (lane === "ontology") === isOntologyRoundKind(entry.kind ?? undefined) && !entry.recheck?.undoOf), [ledger, lane]);
  const checks = lane === "ontology" ? runner?.mapCheck.runs ?? NO_MAP_CHECK_RUNS : NO_MAP_CHECK_RUNS;
  const passes = useMemo(() => selected ? laneEntries.filter((entry) => entry.roundId === selected.id || entry.outcome === "asleep") : laneEntries,
    [laneEntries, selected]);
  const runs = useMemo(() => [...passes, ...(selected ? checks.filter((run) => run.roundId === selected.id) : checks)], [checks, passes, selected]);
  const pageTitles = useMemo(() => new Map((vault.manifest?.docs ?? []).map((doc) => [doc.slug, doc.title])), [vault.manifest]);
  const laneUnrecorded = rounds.flatMap((round) => {
    const heldCheck = runner?.mapCheck.unrecorded.get(round.id);
    const unrecorded = heldCheck ? { endedAt: heldCheck.run.endedAt, files: heldCheck.files } : runner?.unrecorded.get(round.id);
    return unrecorded ? [{ roundId: round.id, unrecorded }] : [];
  });
  if (!laneEntries.some((entry) => entry.outcome !== "asleep") && checks.length === 0 && laneUnrecorded.length === 0 && newer + damaged === 0) return null;
  const titleFor = (slug: string) => pageTitles.get(slug.replace(/\.md$/, "")) || slug.replace(/^wiki\//, "").replace(/\.md$/, "");
  return {
    passes,
    runs,
    newer,
    damaged,
    ran: runs.some((entry) => !isGap(entry)),
    unrecorded: laneUnrecorded.filter((item) => !selected || item.roundId === selected.id).map((item) => item.unrecorded),
    titleFor,
  };
}
