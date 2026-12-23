import { Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { useOpenWhereWaiting } from '@/features/agent-attention';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import type { MeasuresSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import type { MeasureReading, OrganizationMeasures } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/folder-contents';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import { Button, controlClass, FeatureStage, PageHeaderBar, WaitStage } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_FRAME, PAGE_LEDE, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import { ORGANIZATION_TURN_SILENCE_MS, OrganizationAgentDock, OrganizationConversationDoor, useChatWidth } from '@/widgets/acp-chat-panel';
import { StartStage, UnreadFilesNote, useFolderProblems } from '@/widgets/organization-claim';
import { amountText, cautionLines, useMeasureFormat, verdictSentence, VerdictMark, type MeasuresTranslate } from '@/widgets/organization-measure';

import { findMeasuresPlace } from '../model/find-arrival';

import { folderRoles } from '@/shared/lib/organization/folder-roles';
import { listedMeasures, measureKey, readingIdentity, readingIndexOf, shownMeasure, type ReadingIdentity } from '../model/measure-selection';
import { useAddValue, type AddedValue } from '../model/use-add-value';
import { useFindMeasures } from '../model/use-find-measures';
import { useMeasuresRead } from '../model/use-measures-read';
import { AddValueDialog, type AddValueTarget } from './AddValueDialog';
import { FindArrivalLine } from './FindArrivalLine';
import { FindMeasuresAction } from './FindMeasuresAction';
import { MeasureList } from './MeasureList';
import { MeasuresArtwork } from './MeasuresArtwork';
import { ReadingPanel } from './ReadingPanel';
import { RunChart, type RunChartWords } from './RunChart';
import { SetTargetDialog, type SetTargetTarget } from './SetTargetDialog';

type MeasuresState = 'no-folder' | 'loading' | 'reading' | 'failed' | 'no-goal' | 'no-measure' | 'rows';

const HEADER_TRANSFER_ID = 'measures-find-transfer';

/**
 * `/measures`: for each goal of an organization folder, whether its number has moved and how far
 * the comparison can be trusted. The list of measures stands at the left, the selected one's run
 * chart at the right; the first is selected on arrival. The folder is read on arrival and after its
 * files change; a re-read keeps what was read. "Find measures in the sources" sends an agent turn in
 * the folder's conversation, docked beside the page.
 */
export function MeasuresPage({ search }: { search: MeasuresSearch }) {
  const t = useTranslations('organization');
  const knownFailure = useKnownFailure();
  const tMeasures = useTranslations('organization.measures') as unknown as MeasuresTranslate;
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const organizationFolder = isOrganizationFolder(vault.manifest);
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const read = useMeasuresRead(organizationFolder && !vaultLoading ? rootPath : null, vault.manifest);
  const today = todayStamp();
  const locale = useLocale();
  const folder = useVaultSessionIdentityScope();
  const find = useFindMeasures({ rootPath: organizationFolder ? rootPath : null, folder, folderName: vault.handle?.name ?? '', locale, reread: read.retry });
  useOpenWhereWaiting(find.agent.runtime ? rootPath : null, DESTINATION_ADDRESS.measures, () => find.agent.setOpen(true));
  const chatWidth = useChatWidth();
  const dockShown = find.dockReady && organizationFolder && rootPath !== null && find.agent.runtime !== null;
  const dockCoversPage = useViewportBelow(1280) && dockShown && find.agent.open;

  const format = useMeasureFormat();
  const amount = useCallback((value: number, unit: string | null) => amountText(tMeasures, format, value, unit), [format, tMeasures]);

  const listed = useMemo(() => (read.value ? listedMeasures(read.value) : []), [read.value]);
  // The measure and the page's place wait for the person's return, by Back or by the menu.
  const [kept, setChosen] = useArrivalMemory<string | null>(rootPath && `${rootPath}:measures-measure`, null);
  // Another screen (a goal's measures in Organization) names one measure to open on arrival: read
  // once the measures hold it, then dropped from the address, so a reload keeps the selection free.
  const replaceSearch = useReplaceSearch<MeasuresSearch>();
  const arrivingKey = search.goal && search.measure ? measureKey(search.goal, search.measure) : null;
  const arrival = arrivingKey && listed.some((entry) => entry.key === arrivingKey) ? arrivingKey : null;
  const chosen = arrival ?? kept;
  useEffect(() => {
    if (!arrival) return;
    setChosen(arrival);
    replaceSearch((previous) => ({ ...previous, goal: undefined, measure: undefined }));
  }, [arrival, replaceSearch, setChosen]);
  // An address that names a measure lands on it, not where the page was left.
  const [namedOnArrival] = useState(arrivingKey !== null);
  const pageScroll = useKeptScroll(rootPath && `${rootPath}:measures`, undefined, useCallback(() => namedOnArrival, [namedOnArrival]));
  const shown = shownMeasure(listed, chosen);
  // The reading pressed, by what it is, for the measure it belongs to; another measure shows none,
  // and a re-read that drops it closes it. It waits for the person's return beside its measure.
  const [pressed, setPressed] = useArrivalMemory<{ key: string; reading: ReadingIdentity } | null>(rootPath && `${rootPath}:measures-reading`, null);
  // Pressed by keyboard here, so the reading takes the focus; never on a return.
  const [viaKeyboard, setViaKeyboard] = useState(false);
  const pressedIndex = shown && pressed?.key === shown.key ? readingIndexOf(shown.measure.readings, pressed.reading) : null;
  const pressedReading = pressedIndex !== null ? shown?.measure.readings[pressedIndex] ?? null : null;
  const press = (key: string, reading: MeasureReading | undefined, via: 'pointer' | 'keyboard') => {
    if (!reading) return;
    setPressed({ key, reading: readingIdentity(reading) });
    setViaKeyboard(via === 'keyboard');
  };
  const valuesRef = useRef<HTMLUListElement | null>(null);
  // Escape lets the reading go and hands the focus back to its row in the list of values.
  const closeReading = (returnFocus: boolean) => {
    const index = pressedIndex;
    setPressed(null);
    if (!returnFocus || index === null) return;
    const rows = valuesRef.current?.querySelectorAll<HTMLElement>('[data-testid="measure-value-row"]');
    rows?.[index]?.focus();
  };
  const letGoOnEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || pressedReading === null) return;
    event.stopPropagation();
    const within = event.target instanceof Node && Boolean(valuesRef.current?.parentElement?.contains(event.target));
    closeReading(within || viaKeyboard);
  };
  const select = useCallback((key: string) => {
    setChosen(key);
    setPressed(null);
  }, [setChosen, setPressed]);
  // Adding a value by hand: the form's target while it is open, the folder's roles it offers, and
  // once written the new value selected with its reading open.
  const [adding, setAdding] = useState<AddValueTarget | null>(null);
  // Setting a target by hand for a measure with none: the form's measure while it is open.
  const [targeting, setTargeting] = useState<SetTargetTarget | null>(null);
  const problems = useFolderProblems(organizationFolder && !vaultLoading ? rootPath : null, vault.manifest);
  const roles = useMemo(() => folderRoles(vault.manifest?.docs ?? [], locale, problems), [locale, problems, vault.manifest]);
  const showAdded = (answer: OrganizationMeasures | null, added: AddedValue) => {
    const key = measureKey(added.goal, added.name);
    const reading = answer?.goals.find((goal) => goal.slug === added.goal)?.measures.find((measure) => measure.name === added.name)?.readings.find((entry) => entry.source === added.note);
    setChosen(key);
    setPressed(reading ? { key, reading: readingIdentity(reading) } : null);
    setViaKeyboard(false);
    setAdding(null);
    setTargeting(null);
  };
  const hand = useAddValue({ rootPath, reread: read.reread, onAdded: showAdded });
  const chartWords: RunChartWords = useMemo(() => ({ day: format.date, number: format.number, baseline: t('measures.baseline'), today: t('measures.today') }), [format, t]);

  const state: MeasuresState = vaultLoading
    ? 'loading'
    : mode === 'no-folder'
      ? 'no-folder'
      : read.failed
        ? 'failed'
        : !read.value
          ? 'reading'
          : listed.length > 0 ? 'rows' : read.value.goalsWithout.length > 0 ? 'no-measure' : 'no-goal';
  const place = findMeasuresPlace(state);
  // The header's action has no room for what leaves the computer: the line stands under the action,
  // at the page's right edge beside the lede, opens with the action's own name, and the action names
  // it as its description.
  const headerTransfer = place === 'header' && find.dockReady;
  const findAction = place ? (
    <FindMeasuresAction
      place={place}
      dockReady={find.dockReady}
      connecting={find.connecting}
      finding={find.finding}
      running={find.running}
      describedBy={headerTransfer ? HEADER_TRANSFER_ID : undefined}
      onPress={() => void find.press()}
    />
  ) : null;
  const unreadNote = <UnreadFilesNote problems={problems} />;
  const arrivalLine = find.arrival && !find.finding ? <FindArrivalLine arrival={find.arrival} /> : null;

  return (
    <div ref={pageScroll} className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        inert={dockCoversPage}
        data-testid="measures"
        data-measures-state={state}
        data-measures-selected={state === 'rows' ? shown?.key : undefined}
        onKeyDown={letGoOnEscape}
        className="flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar
          frame="page"
          title={t('measures.title')}
          actions={place === 'header' ? findAction : null}
          door={dockShown ? <OrganizationConversationDoor agent={find.agent} onClose={find.dock.onClose} /> : null}
        />
        <div className={cn(PAGE_FRAME, state === 'rows' ? 'flex flex-1 flex-col' : PAGE_STAGE_FILL)}>
          {state === 'loading' || state === 'reading' ? (
            <WaitStage mark="reading" delayed data-testid="measures-reading" className={PAGE_WAIT_LIFT} title={t('measures.reading')} />
          ) : state === 'failed' ? (
            <WaitStage
              title={t('readFailed')}
              detail={knownFailure(read.failedReason)}
              data-failure-detail={read.failedReason ?? undefined}
              data-testid="measures-failed"
              className={PAGE_WAIT_LIFT}
              action={(
                <Button type="button" variant="outline" className="mt-5" onClick={read.retry} data-testid="measures-read-again">
                  {t('readAgain')}
                </Button>
              )}
            />
          ) : state === 'no-folder' ? (
            <FeatureStage
              data-testid="measures-no-folder"
              art={() => <MeasuresArtwork />}
              title={t('measures.title')}
              body={t('measures.purpose')}
              action={<OpenVaultCta testId="measures-open-vault" />}
            />
          ) : state === 'no-goal' ? (
            <>
              {unreadNote}
              <StartStage
                testId="measures-no-goal"
                art={() => <MeasuresArtwork />}
                title={t('measures.noGoalTitle')}
                rootPath={rootPath}
                agentMissing={find.agent.route === 'unavailable'}
                kind="goal"
              />
            </>
          ) : state === 'no-measure' && read.value ? (
            <FeatureStage
              data-testid="measures-no-measure"
              art={() => <MeasuresArtwork />}
              title={t('measures.noMeasureTitle')}
              body={(
                <span className="flex flex-col gap-3">
                  <span>{t('measures.findBody')}</span>
                  <span className="flex flex-col gap-1">
                    <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('measures.goalsWithout')}</span>
                    {read.value.goalsWithout.map((goal) => (
                      <span key={goal.slug} data-testid="measures-goal-without" className="flex items-center justify-center gap-3 text-body leading-body text-[color:var(--color-text-secondary)]">
                        {goal.title}
                        {/* A number heard today need not wait for the agent: the form takes a goal and a typed name. */}
                        <button
                          type="button"
                          disabled={rootPath === null}
                          aria-haspopup="dialog"
                          aria-label={t('measures.addValue.titleNew', { goal: goal.title })}
                          data-testid="measures-goal-add-value"
                          onClick={() => setAdding({ goal: { slug: goal.slug, title: goal.title }, measure: null })}
                          className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'accent' }), 'flex-none')}
                        >
                          {t('measures.addValue.newButton')}
                        </button>
                      </span>
                    ))}
                  </span>
                </span>
              )}
              action={findAction}
              note={(
                <span className="flex flex-col items-center gap-2">
                  {unreadNote}
                  {arrivalLine}
                  <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('transfer')}</span>
                </span>
              )}
            />
          ) : state === 'rows' && read.value ? (
            <div className="@container/measures flex min-w-0 flex-1 flex-col gap-4">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-8 gap-y-2">
                <p data-testid="measures-lede" className={`max-w-prose ${PAGE_LEDE}`}>{t('measures.lede')}</p>
                {headerTransfer ? (
                  <p id={HEADER_TRANSFER_ID} data-testid="measures-find-transfer" className="max-w-[28rem] text-label leading-label text-[color:var(--color-text-tertiary)]">
                    {t('measures.findLead', { action: t('measures.findMore') })} {t('transfer')}
                  </p>
                ) : null}
              </div>
              {unreadNote}
              {arrivalLine}
              {read.staleAfterFailure ? (
                <p data-testid="measures-kept" role="status" className="text-label leading-label text-[color:var(--color-text-tertiary)]">
                  {t('measures.readFailedKept')}
                </p>
              ) : null}
              <div className="grid min-w-0 flex-1 gap-8 @[48rem]/measures:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)]">
                <nav aria-label={t('measures.title')} className="min-w-0 @[48rem]/measures:sticky @[48rem]/measures:top-19 @[48rem]/measures:self-start">
                  <MeasureList
                    measures={read.value}
                    selected={shown?.key ?? null}
                    onSelect={select}
                    onAddMeasure={rootPath === null ? undefined : (goal) => setAdding({ goal, measure: null })}
                    today={today}
                    amount={amount}
                  />
                </nav>
                <section aria-labelledby="measure-name" className="flex min-w-0 flex-col gap-4">
                  {shown ? (
                    <header className="flex min-w-0 flex-col gap-1">
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <h2 id="measure-name" data-testid="measure-name" className="min-w-0 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                          {shown.measure.name}
                        </h2>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={rootPath === null}
                          aria-haspopup="dialog"
                          data-testid="measure-add-value"
                          onClick={() => setAdding({ goal: shown.goal, measure: { name: shown.measure.name, unit: shown.measure.unit } })}
                          className="flex-none gap-2"
                        >
                          <Plus size={ICON_SIZE.sm} aria-hidden />
                          {t('measures.addValue.button')}
                        </Button>
                      </div>
                      {shown.measure.counted ? (
                        <p data-testid="measure-counted" className="text-body leading-body text-[color:var(--color-text-secondary)]">
                          <span className="text-[color:var(--color-text-tertiary)]">{t('measures.counted')}: </span>
                          {shown.measure.counted}
                        </p>
                      ) : null}
                      {shown.measure.target ? (
                        <p data-testid="measure-target" className="flex min-w-0 flex-wrap gap-x-3 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
                          <span>
                            {t(shown.measure.target.bound === 'at_least' ? 'measures.targetAtLeast' : 'measures.targetAtMost', {
                              amount: amount(shown.measure.target.value, shown.measure.unit),
                            })}
                          </span>
                          {shown.measure.target.judged ? <span>{t('measures.judged', { date: format.date(shown.measure.target.judged) })}</span> : null}
                        </p>
                      ) : null}
                    </header>
                  ) : null}
                  {shown ? (
                    <RunChart
                      measure={shown.measure}
                      today={today}
                      drawKey={shown.key}
                      selected={pressedIndex}
                      onPress={(index) => press(shown.key, shown.measure.readings[index], 'pointer')}
                      words={chartWords}
                      label={t('measures.chart', { name: shown.measure.name })}
                    />
                  ) : null}
                  {shown && shown.measure.readings.length > 0 ? (
                    <ul
                      ref={valuesRef}
                      aria-label={t('measures.valuesOf', { name: shown.measure.name })}
                      data-testid="measure-values"
                      className="sr-only focus-within:not-sr-only focus-within:flex focus-within:flex-wrap focus-within:gap-1"
                    >
                      {shown.measure.readings.map((reading, index) => (
                        <li key={`${reading.when}-${index}`}>
                          <button
                            type="button"
                            data-testid="measure-value-row"
                            data-index={index}
                            aria-pressed={pressedIndex === index}
                            onClick={() => press(shown.key, reading, 'keyboard')}
                            className="rounded-chip px-2 py-1 text-label leading-label tabular-nums text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-1)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] aria-pressed:bg-[color:var(--color-overlay-2)]"
                          >
                            {t('measures.valueRow', { amount: amount(reading.value, shown.measure.unit), date: format.date(reading.when), basis: t(reading.basis) })}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {shown ? (
                    <div data-testid="measure-judgement" className="flex min-w-0 flex-col gap-2">
                      <p data-testid="measure-verdict" data-verdict={shown.measure.verdict.kind} className="flex min-w-0 items-start gap-2 text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">
                        <span className="flex h-[var(--leading-body-lg)] flex-none items-center"><VerdictMark kind={shown.measure.verdict.kind} size={16} /></span>
                        <span className="min-w-0">
                          {verdictSentence(tMeasures, format, shown.measure)}
                          {/* A target heard in a meeting need not wait for an agent: one quiet action beside "no target". */}
                          {shown.measure.target === null ? (
                            <>
                              {' '}
                              <button
                                type="button"
                                disabled={rootPath === null}
                                aria-haspopup="dialog"
                                data-testid="measure-set-target"
                                onClick={() => setTargeting({ goal: shown.goal, measure: { name: shown.measure.name, unit: shown.measure.unit } })}
                                className={cn(controlClass({ shape: 'link', size: 'md', tone: 'accent' }), 'align-baseline')}
                              >
                                {t('measures.setTarget.button')}
                              </button>
                            </>
                          ) : null}
                        </span>
                      </p>
                      {cautionLines(tMeasures, format, shown.measure).length > 0 ? (
                        <ul data-testid="measure-cautions" className="flex min-w-0 flex-col gap-1 pl-6">
                          {cautionLines(tMeasures, format, shown.measure).map((line, index) => (
                            <li key={index} data-testid="measure-caution" className="text-body leading-body text-[color:var(--color-text-secondary)]">{line}</li>
                          ))}
                        </ul>
                      ) : null}
                  {shown && pressedReading && pressedIndex !== null ? (
                    <ReadingPanel
                      key={`${shown.key}-${pressedReading.when}-${pressedReading.value}-${pressedReading.source}`}
                      reading={pressedReading}
                      amount={amount(pressedReading.value, shown.measure.unit)}
                      date={format.date(pressedReading.when)}
                      goalSlug={shown.goal.slug}
                      takeFocus={viaKeyboard}
                      onClose={() => closeReading(viaKeyboard)}
                      handUndo={hand.last && hand.last.note === pressedReading.source ? () => void hand.undo(hand.last!.receipt) : undefined}
                    />
                  ) : null}
                    </div>
                  ) : null}
                </section>
              </div>
            </div>
          ) : null}
        </div>
        {targeting ? (
          <SetTargetDialog
            target={targeting}
            roles={roles}
            onSubmit={hand.setTarget}
            onClose={() => setTargeting(null)}
          />
        ) : null}
        {adding ? (
          <AddValueDialog
            target={adding}
            roles={roles}
            today={today}
            onSubmit={hand.addValue}
            onClose={() => setAdding(null)}
          />
        ) : null}
      </main>
      {dockShown && find.agent.runtime && rootPath ? (
        <OrganizationAgentDock
          askDoor={DESTINATION_ADDRESS.measures}
          label={t('measures.title')}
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
