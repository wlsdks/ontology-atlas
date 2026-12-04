import type { ReactNode } from 'react';
import { Armchair, Building2, Target } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type {
  ChartGoal,
  ChartHolding,
  ChartSeat,
  OverviewDocument,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, controlClass } from '@/shared/ui';

import { HOLDS } from '../../model/holding-marks';
import { useMeetingBrief } from '../../model/use-meeting-brief';
import { MeetingBriefSections, type BriefLineTarget } from '../MeetingBriefSections';
import { HATCH, useChartPress } from './chart-press-context';
import { HoldGlyph } from './hold-glyph';
import { MARK } from './HoldingMarks';
import { PastDueMark, useEndedWords } from './SeatTile';
import { StanceGlyph } from './StanceMark';

const ROW = cn(controlClass({ shape: 'row', size: 'sm' }), 'min-w-0 gap-2 text-left');
const KICKER = 'flex items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]';
const HEADING = 'flex items-baseline gap-1.5 px-2 pb-1 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]';

/** One legend line: the sample mark, then its name. */
function LegendRow({ sample, children }: { sample: ReactNode; children: ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-3 text-body leading-body text-[color:var(--color-text-secondary)]">
      <span aria-hidden className="flex w-9 flex-none items-center justify-center">{sample}</span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** The panel at rest: what the page is, one line on pressing, and what each mark means. */
export function ChartRestPanel() {
  const t = useTranslations('organization');
  const swatch = 'h-3.5 w-7 rounded-micro border';
  return (
    <div data-testid="organization-chart-panel" data-panel="rest" className="flex min-w-0 flex-col gap-5 pb-6">
      <div className="flex flex-col gap-1">
        <p className={KICKER}><Building2 size={12} strokeWidth={1.75} aria-hidden />{t('view.chart')}</p>
        <h2 className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('chart.restTitle')}</h2>
        <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('chart.restLine')}</p>
      </div>
      <ul data-testid="organization-chart-legend" className="flex flex-col gap-2.5">
        {HOLDS.map((hold) => (
          <LegendRow key={hold} sample={<span className={cn(MARK, 'border-transparent bg-[color:var(--color-overlay-2)]')}><HoldGlyph hold={hold} size={11} /></span>}>
            {t(`chart.holds.${hold}`)}
          </LegendRow>
        ))}
        <LegendRow sample={<span className={cn(MARK, 'border-[color:var(--color-organization-tension-a42)] bg-[color:var(--color-organization-tension-a12)] font-[var(--font-weight-strong)] text-[color:var(--color-organization-tension)]')}>≠</span>}>
          {t('chart.legend.differs')}
        </LegendRow>
        <LegendRow sample={<span className={cn(swatch, 'border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] outline-2 outline-offset-2 outline-dotted outline-[color:var(--color-text-tertiary)]')} />}>{t('chart.legend.paperOnly')}</LegendRow>
        <LegendRow sample={<span className={cn(swatch, 'border-dashed border-[color:var(--color-border-strong)]', HATCH)} />}>{t('chart.legend.ended')}</LegendRow>
        <LegendRow sample={<span className={cn(swatch, 'border-dashed border-[color:var(--color-text-tertiary)]')} />}>{t('chart.legend.noHolder')}</LegendRow>
        <LegendRow sample={<PastDueMark days={7} />}>{t('chart.legend.pastDue')}</LegendRow>
        <LegendRow sample={(
          <span className="inline-flex items-center gap-1.5">
            <StanceGlyph mark={{ stance: 'wants', secondhand: false }} />
            <StanceGlyph mark={{ stance: 'opposes', secondhand: false }} />
          </span>
        )}>
          {t('chart.legend.stances')}
        </LegendRow>
      </ul>
    </div>
  );
}

/** What a seat or a unit holds, by kind, each row pressing that holding on the chart. */
function HoldingList({ holds }: { holds: readonly ChartHolding[] }) {
  const t = useTranslations('organization');
  const { press } = useChartPress();
  return (
    <>
      {HOLDS.map((hold) => {
        const rows = holds.filter((holding) => holding.hold === hold);
        if (rows.length === 0) return null;
        return (
          <section key={hold} data-testid="organization-chart-panel-holds" data-hold={hold} className="flex min-w-0 flex-col gap-1">
            <h3 className={HEADING}>
              {t(`chart.holds.${hold}`)}
              <span className="tabular-nums text-[color:var(--color-text-tertiary)]">{rows.length}</span>
            </h3>
            {rows.map((holding) => (
              <button key={holding.slug} type="button" onClick={() => press({ kind: 'holding', slug: holding.slug })} className={cn(ROW, 'flex-col items-stretch gap-0.5')}>
                <span className="flex min-w-0 items-center gap-1.5">
                  <HoldGlyph hold={hold} />
                  <span className="min-w-0 truncate text-[color:var(--color-text-primary)]">{holding.title}</span>
                  {holding.differs ? <span className="ml-auto flex-none text-label leading-label font-[var(--font-weight-strong)] text-[color:var(--color-organization-tension)]">≠ {t('chart.legend.differs')}</span> : null}
                </span>
                {holding.others.length > 0 || holding.paperOnly.length > 0 ? (
                  <span className="flex min-w-0 flex-wrap gap-x-2 pl-5 text-label leading-label text-[color:var(--color-text-tertiary)]">
                    {holding.others.map((other) => <span key={other.slug}>{other.title}</span>)}
                    {holding.paperOnly.map((other) => <span key={other.slug} className="line-through">{other.title}</span>)}
                  </span>
                ) : null}
              </button>
            ))}
          </section>
        );
      })}
    </>
  );
}

/**
 * A pressed seat: who sits there and in which room, Add to the meeting, what it holds, then the
 * sections of Before a meeting for that seat alone.
 */
export function SeatPanel({
  seat,
  unitTitle,
  rootPath,
  turnRunning,
  documents,
  titleOf,
  relationLabel,
  answerLabel,
  onOpenLine,
  onAddToMeeting,
}: {
  seat: ChartSeat;
  unitTitle: string | null;
  rootPath: string;
  turnRunning: boolean;
  documents: ReadonlyMap<string, OverviewDocument>;
  titleOf: (slug: string) => string;
  relationLabel: (says: string) => string;
  answerLabel: (says: string, answer: string) => string;
  onOpenLine: (target: BriefLineTarget) => void;
  onAddToMeeting: (slug: string) => void;
}) {
  const t = useTranslations('organization');
  const endedWords = useEndedWords();
  const { brief } = useMeetingBrief(rootPath, [seat.slug], turnRunning);
  const shownBrief = brief && brief.room.length === 1 && brief.room[0] === seat.slug ? brief : null;
  return (
    <div data-testid="organization-chart-panel" data-panel="seat" data-slug={seat.slug} className="flex min-w-0 flex-col gap-6 pb-6">
      <div className="flex min-w-0 flex-col gap-1">
        <p className={KICKER}><Armchair size={12} strokeWidth={1.75} aria-hidden />{t('types.role')}</p>
        <h2 data-testid="organization-chart-panel-title" className="break-words text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{seat.title}</h2>
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-body leading-body text-[color:var(--color-text-tertiary)]">
          <span>{seat.ended !== null ? endedWords(seat.ended) : seat.holder ?? t('chart.noHolder')}</span>
          {unitTitle ? <span className="inline-flex items-center gap-1"><Building2 size={12} strokeWidth={1.75} aria-hidden />{unitTitle}</span> : null}
          {seat.pastDue ? <PastDueMark days={seat.pastDue.daysLate} /> : null}
        </p>
        <Button variant="outline" size="sm" data-testid="organization-chart-add-to-meeting" onClick={() => onAddToMeeting(seat.slug)} className="atlas-touch-floor mt-2 self-start">
          {t('chart.addToMeeting')}
        </Button>
      </div>
      {seat.holds.length > 0 ? <div className="flex min-w-0 flex-col gap-4"><HoldingList holds={seat.holds} /></div> : null}
      {shownBrief ? (
        <div className="@container/brief min-w-0">
          <MeetingBriefSections
            brief={shownBrief}
            seats={shownBrief.seats}
            seatHeading={false}
            documents={documents}
            titleOf={titleOf}
            relationLabel={relationLabel}
            answerLabel={answerLabel}
            onOpenLine={onOpenLine}
          />
        </div>
      ) : null}
    </div>
  );
}

/** A pressed room: what the unit itself holds, then the unit's ordinary detail. */
export function RoomPanel({ holds, detail }: { holds: readonly ChartHolding[]; detail: ReactNode }) {
  return (
    <div data-testid="organization-chart-panel" data-panel="room" className="flex min-w-0 flex-col gap-6">
      {detail}
      {holds.length > 0 ? <div className="flex min-w-0 flex-col gap-4 pb-6"><HoldingList holds={holds} /></div> : null}
    </div>
  );
}

/** The stance shapes a goal press draws on seats and rooms, named once above the goal's detail. */
export function StanceLegend() {
  const t = useTranslations('organization');
  const rows = [
    { mark: { stance: 'wants', secondhand: false }, name: t('chart.stances.wants') },
    { mark: { stance: 'opposes', secondhand: false }, name: t('chart.stances.opposes') },
    { mark: { stance: 'wants', secondhand: true }, name: t('chart.stances.secondhand') },
    { mark: { stance: 'wantsPulling', secondhand: false }, name: t('chart.stances.wantsPulling') },
  ] as const;
  return (
    <ul data-testid="organization-chart-stance-legend" className="flex flex-wrap gap-x-4 gap-y-1.5 border-b border-[color:var(--color-border-soft)] pb-3">
      {rows.map((row) => (
        <li key={row.name} className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
          <span aria-hidden className="inline-flex items-center gap-0.5">
            <StanceGlyph mark={row.mark} />
            {row.mark.secondhand ? <StanceGlyph mark={{ stance: 'opposes', secondhand: true }} /> : null}
          </span>
          {row.name}
        </li>
      ))}
    </ul>
  );
}

/** Every goal, the ones with tension first as the command orders them; a row presses its goal. */
export function GoalsPanel({ goals }: { goals: readonly ChartGoal[] }) {
  const t = useTranslations('organization');
  const { press } = useChartPress();
  return (
    <div data-testid="organization-chart-panel" data-panel="goals" className="flex min-w-0 flex-col gap-3 pb-6">
      <h2 className="flex items-center gap-1.5 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        <Target size={16} strokeWidth={1.75} aria-hidden className="text-[color:var(--color-text-tertiary)]" />
        {t('chart.goalsCount', { count: goals.length })}
      </h2>
      <ul className="flex min-w-0 flex-col gap-0.5">
        {goals.map((goal) => (
          <li key={goal.slug}>
            <button type="button" data-testid="organization-chart-panel-goal" onClick={() => press({ kind: 'goal', slug: goal.slug })} className={cn(ROW, 'w-full items-center')}>
              <span className="min-w-0 flex-1 truncate text-[color:var(--color-text-primary)]">{goal.title}</span>
              <span className="flex flex-none items-center gap-2 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
                {goal.wantedBy.length > 0 ? <span role="img" className="inline-flex items-center gap-1" aria-label={`${t('chart.stances.wants')} ${goal.wantedBy.length}`}><StanceGlyph mark={{ stance: 'wants', secondhand: false }} />{goal.wantedBy.length}</span> : null}
                {goal.opposedBy.length > 0 ? <span role="img" className="inline-flex items-center gap-1" aria-label={`${t('chart.stances.opposes')} ${goal.opposedBy.length}`}><StanceGlyph mark={{ stance: 'opposes', secondhand: false }} />{goal.opposedBy.length}</span> : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
