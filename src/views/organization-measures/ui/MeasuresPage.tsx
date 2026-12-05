import { Plus } from 'lucide-react';
import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { cn } from '@/shared/lib/cn';
import type { MeasureReading, OrganizationMeasures } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/vault-shape';
import { Button, controlClass, FeatureStage, PageHeaderBar, WaitStage } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import { amountText, cautionLines, MEASURE_SIGNIFICANT_DIGITS, verdictSentence, type MeasureFormat, type MeasuresTranslate } from '../model/measure-words';
import { folderRoles } from '../model/folder-roles';
import { listedMeasures, measureKey, readingIdentity, readingIndexOf, shownMeasure, type ReadingIdentity } from '../model/measure-selection';
import { useAddValue, type AddedValue } from '../model/use-add-value';
import { todayStamp, useMeasuresRead } from '../model/use-measures-read';
import { AddValueDialog, type AddValueTarget } from './AddValueDialog';
import { MeasureList } from './MeasureList';
import { MeasuresArtwork } from './MeasuresArtwork';
import { ReadingPanel } from './ReadingPanel';
import { RunChart, type RunChartWords } from './RunChart';
import { VerdictMark } from './VerdictMark';

type MeasuresState = 'no-folder' | 'loading' | 'reading' | 'failed' | 'no-goal' | 'no-measure' | 'rows';

/**
 * `/measures`: for each goal of an organization folder, whether its number has moved and how far
 * the comparison can be trusted. The list of measures stands at the left, the selected one's run
 * chart at the right; the first is selected on arrival. The folder is read on arrival and after its
 * files change; a re-read keeps what was read.
 */
export function MeasuresPage() {
  const t = useTranslations('organization');
  const tMeasures = useTranslations('organization.measures') as unknown as MeasuresTranslate;
  const intl = useFormatter();
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const organizationFolder = isOrganizationFolder(vault.manifest?.docs ?? []);
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const read = useMeasuresRead(organizationFolder && !vaultLoading ? rootPath : null, vault.manifest);
  const today = todayStamp();

  const format: MeasureFormat = useMemo(() => ({
    number: (value) => intl.number(value, { maximumSignificantDigits: MEASURE_SIGNIFICANT_DIGITS }),
    date: (stamp) => intl.dateTime(new Date(`${stamp}T00:00:00Z`), { dateStyle: 'medium', timeZone: 'UTC' }),
  }), [intl]);
  const amount = useCallback((value: number, unit: string | null) => amountText(tMeasures, format, value, unit), [format, tMeasures]);

  const listed = useMemo(() => (read.value ? listedMeasures(read.value) : []), [read.value]);
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = shownMeasure(listed, chosen);
  // The reading pressed, by what it is, for the measure it belongs to; another measure shows none,
  // and a re-read that drops it closes it.
  const [pressed, setPressed] = useState<{ key: string; reading: ReadingIdentity; via: 'pointer' | 'keyboard' } | null>(null);
  const pressedIndex = shown && pressed?.key === shown.key ? readingIndexOf(shown.measure.readings, pressed.reading) : null;
  if (pressed && pressed.key === shown?.key && pressedIndex === null) setPressed(null);
  const pressedReading = pressedIndex !== null ? shown?.measure.readings[pressedIndex] ?? null : null;
  const press = (key: string, reading: MeasureReading | undefined, via: 'pointer' | 'keyboard') => {
    if (reading) setPressed({ key, reading: readingIdentity(reading), via });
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
    closeReading(within || pressed?.via === 'keyboard');
  };
  const select = useCallback((key: string) => {
    setChosen(key);
    setPressed(null);
  }, []);
  // Adding a value by hand: the form's target while it is open, the folder's roles it offers, and
  // once written the new value selected with its reading open.
  const [adding, setAdding] = useState<AddValueTarget | null>(null);
  const roles = useMemo(() => folderRoles(vault.manifest?.docs ?? []), [vault.manifest]);
  const showAdded = (answer: OrganizationMeasures | null, added: AddedValue) => {
    const key = measureKey(added.goal, added.name);
    const reading = answer?.goals.find((goal) => goal.slug === added.goal)?.measures.find((measure) => measure.name === added.name)?.readings.find((entry) => entry.source === added.note);
    setChosen(key);
    setPressed(reading ? { key, reading: readingIdentity(reading), via: 'pointer' } : null);
    setAdding(null);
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
  const toOrganization = (
    <Link to="/$locale/organization/" data-testid="measures-to-organization" className={cn(controlClass({ shape: 'link', size: 'lg', tone: 'accent' }), 'atlas-touch-floor')}>
      {t('map.goToOrganization')}
    </Link>
  );

  return (
    <div className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        data-testid="measures"
        data-measures-state={state}
        data-measures-selected={state === 'rows' ? shown?.key : undefined}
        onKeyDown={letGoOnEscape}
        className="flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar frame="page" title={t('measures.title')} />
        <div className={cn(PAGE_FRAME, state === 'rows' ? 'flex flex-1 flex-col' : PAGE_STAGE_FILL)}>
          {state === 'loading' || state === 'reading' ? (
            <WaitStage mark="mascot" delayed data-testid="measures-reading" className={PAGE_WAIT_LIFT} title={t('measures.reading')} />
          ) : state === 'failed' ? (
            <WaitStage
              title={t('readFailed')}
              detail={read.failedReason ?? undefined}
              data-testid="measures-failed"
              className={PAGE_WAIT_LIFT}
              action={(
                <Button type="button" variant="outline" className="mt-5 atlas-touch-floor" onClick={read.retry} data-testid="measures-read-again">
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
              action={<OpenVaultCta testId="measures-open-vault" className="atlas-touch-floor atlas-touch-floor-wide" />}
            />
          ) : state === 'no-goal' ? (
            <FeatureStage
              data-testid="measures-no-goal"
              art={() => <MeasuresArtwork />}
              title={t('measures.noGoalTitle')}
              body={t('measures.noGoalBody')}
              action={toOrganization}
            />
          ) : state === 'no-measure' && read.value ? (
            <FeatureStage
              data-testid="measures-no-measure"
              art={() => <MeasuresArtwork />}
              title={t('measures.noMeasureTitle')}
              body={(
                <span className="flex flex-col gap-3">
                  <span>{t('measures.noMeasureBody')}</span>
                  <span className="flex flex-col gap-1">
                    <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('measures.goalsWithout')}</span>
                    {read.value.goalsWithout.map((goal) => (
                      <span key={goal.slug} data-testid="measures-goal-without" className="text-body leading-body text-[color:var(--color-text-secondary)]">{goal.title}</span>
                    ))}
                  </span>
                </span>
              )}
              action={toOrganization}
            />
          ) : state === 'rows' && read.value ? (
            <div className="@container/measures flex min-w-0 flex-1 flex-col gap-4">
              {read.staleAfterFailure ? (
                <p data-testid="measures-kept" role="status" className="text-label leading-label text-[color:var(--color-text-tertiary)]">
                  {t('measures.readFailedKept')}
                </p>
              ) : null}
              <div className="grid min-w-0 flex-1 gap-8 @[48rem]/measures:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)]">
                <nav aria-label={t('measures.title')} className="min-w-0 @[48rem]/measures:sticky @[48rem]/measures:top-19 @[48rem]/measures:self-start">
                  <MeasureList measures={read.value} selected={shown?.key ?? null} onSelect={select} today={today} amount={amount} />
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
                          className="atlas-touch-floor flex-none gap-2"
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
                        <span className="flex h-[var(--leading-body-lg)] flex-none items-center"><VerdictMark kind={shown.measure.verdict.kind} size={16} word={false} /></span>
                        <span className="min-w-0">{verdictSentence(tMeasures, format, shown.measure)}</span>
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
                      takeFocus={pressed?.via === 'keyboard'}
                      onClose={() => closeReading(pressed?.via === 'keyboard')}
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
    </div>
  );
}
