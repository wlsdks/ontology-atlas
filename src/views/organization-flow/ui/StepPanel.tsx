import { useEffect, useRef, type ReactNode, type Ref } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { Basis, FlowStep, ProcessFlow } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { CloseButton, controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { BasisStrokeSample, DiffersMark, TypeGlyphSvg } from '@/widgets/organization-map';

import { NotKnownMark } from './FlowKey';

const HEADING = 'text-label leading-label text-[color:var(--color-text-tertiary)]';
const LINE = 'col-start-2 flex min-h-7 min-w-0 items-center gap-3 py-0.5 text-body leading-body text-[color:var(--color-text-primary)]';

/** The first basis of an answer, the one its mark draws: seen, then written, then said. */
const firstBasis = (bases: readonly Basis[]): Basis => (['seen', 'written', 'said'] as const).find((basis) => bases.includes(basis)) ?? 'written';

/**
 * The pressed step at the drawing's right inset, short and core first: its type and title, then
 * one table of what the flow says of it (who does it, what it uses, how long by each account,
 * where a case goes next and under which condition, what it needs decided), each answer with its
 * basis mark; then the way to its document in Organization.
 */
export function StepPanel({ flow, step, panelRef, takeFocus, onClose }: {
  flow: ProcessFlow;
  step: FlowStep;
  panelRef: Ref<HTMLElement>;
  /** Pressed from the keyboard: the title takes the focus, so Tab walks the panel next. */
  takeFocus: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('organization');
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (takeFocus) titleRef.current?.focus({ preventScroll: true });
  }, [takeFocus]);
  const basisWord = (basis: Basis) => (basis === 'written' ? t('map.onPaper') : t(basis));
  const titleOf = (slug: string) => flow.steps.find((entry) => entry.slug === slug)?.title ?? slug;
  const next = flow.arrows.filter((arrow) => arrow.from === step.slug);
  const gates = flow.gates.filter((entry) => entry.step === step.slug);
  // A step naming no doer drawn in a doer's row: the process's one doer, not stated for the step.
  const processDoer = step.noDoer && step.row ? flow.rows.find((row) => row?.slug === step.row)?.title ?? null : null;
  const answer = (key: string, text: ReactNode, bases: readonly Basis[]) => (
    <dd key={key} className={LINE}>
      <span className="min-w-0 flex-1 break-words">{text}</span>
      <BasisStrokeSample basis={firstBasis(bases)} />
      <span className="sr-only">{bases.map(basisWord).join(', ')}</span>
    </dd>
  );

  return (
    <aside
      ref={panelRef}
      data-testid="flow-panel"
      aria-label={step.title}
      className="relative z-20 mb-4 mr-4 mt-1 flex w-[min(24rem,45%)] flex-none flex-col overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] shadow-[var(--shadow-elevation-dock-side)]"
    >
      <header className="flex items-start gap-3 px-4 pb-2 pt-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={cn('flex items-center gap-1.5', HEADING)}>
            <TypeGlyphSvg type="work" size={12} />
            {t('types.work')}
          </span>
          <h2 ref={titleRef} tabIndex={-1} data-testid="flow-panel-title" className="text-body-lg leading-body-lg outline-hidden font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {step.title}
          </h2>
        </div>
        <CloseButton label={t('map.close')} onClick={onClose} data-testid="flow-panel-close" />
      </header>
      <div className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4">
        <dl data-testid="flow-panel-table" className="flex flex-col gap-1">
          <Row label={t('flow.doneBy')} count={Math.max(1, step.doers.length)}>
            {step.doers.length > 0
              ? step.doers.map((doer) => answer(doer.slug, doer.title, doer.bases))
              : processDoer
                ? (
                  <dd data-testid="flow-panel-process-doer" className={cn(LINE, 'flex-wrap gap-y-0.5')}>
                    <span className="min-w-0 break-words">{t('flow.doerOfProcess', { doer: processDoer })}</span>
                    <span className="flex flex-none items-center gap-1 text-label leading-label text-[color:var(--color-text-tertiary)]">
                      <NotKnownMark />
                      {t('flow.notStatedForStep')}
                    </span>
                  </dd>
                )
                : <dd className={cn(LINE, 'text-[color:var(--color-text-tertiary)]')}>{t('map.notKnownYet')}</dd>}
          </Row>
          {step.systems.length > 0 ? (
            <Row label={t('flow.uses')} count={step.systems.length}>
              {step.systems.map((system) => answer(system.slug, system.title, system.bases))}
            </Row>
          ) : null}
          {step.takes.length > 0 ? (
            <Row label={t('flow.takes')} count={step.takes.length} differs={step.takesDiffer ? t('map.differs') : null}>
              {step.takes.map((value, index) => answer(`${value.value}-${index}`, value.value, value.bases))}
            </Row>
          ) : null}
          <Row label={t('flow.next')} count={Math.max(1, next.length)}>
            {next.length === 0
              ? <dd className={cn(LINE, 'text-[color:var(--color-text-tertiary)]')}>{t('flow.nextNone')}</dd>
              : next.map((arrow) => answer(
                arrow.to,
                (
                  <>
                    {titleOf(arrow.to)}
                    {arrow.conditions.length > 0 ? <span className="text-[color:var(--color-text-tertiary)]">{` · ${arrow.conditions.map((condition) => condition.if).join(' · ')}`}</span> : null}
                  </>
                ),
                arrow.bases,
              ))}
          </Row>
          {gates.map((gate) => (
            <Row key={gate.slug} label={t('flow.needs')} count={1 + gate.thresholds.length + (gate.decidedBy.length > 0 ? 1 : 0)} differs={gate.thresholdsDiffer || gate.decidedByDiffers ? t('map.differs') : null}>
              <dd className={LINE}>
                <TypeGlyphSvg type="decision" size={12} className="flex-none text-[color:var(--color-text-tertiary)]" />
                <span className="min-w-0 flex-1 break-words">{gate.title}</span>
              </dd>
              {gate.thresholds.map((threshold, index) => answer(`threshold-${index}`, threshold.value, threshold.bases))}
              {gate.decidedBy.length > 0
                ? answer('decided-by', t('flow.decides', { who: gate.decidedBy.map((who) => who.title).join(', ') }), gate.decidedBy.flatMap((who) => who.bases))
                : null}
            </Row>
          ))}
        </dl>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 border-t border-[color:var(--color-divider)] px-4 py-3">
        <Link to="/$locale/organization/" search={{ view: 'list', document: step.slug }} data-testid="flow-panel-open-in-organization" className={controlClass({ shape: 'link', size: 'md', tone: 'accent' })}>
          {t('map.openInOrganization')}
        </Link>
      </footer>
    </aside>
  );
}

/** One row of the table: its name in a quiet column, the differs mark under it when the accounts differ, its answers beside it. */
function Row({ label, count, differs = null, children }: { label: string; count: number; differs?: string | null; children: ReactNode }) {
  return (
    <div data-testid="flow-panel-row" data-differs={differs ? true : undefined} className="grid grid-cols-[7rem_minmax(0,1fr)] content-start gap-x-3">
      <dt style={{ gridRow: `1 / span ${Math.max(1, count)}` }} className="col-start-1 flex min-w-0 flex-col py-1.5">
        <span className={cn('truncate text-label leading-label', differs ? 'text-[color:var(--organization-map-differs)]' : 'text-[color:var(--color-text-tertiary)]')}>{label}</span>
        {differs ? (
          <span className="flex items-center gap-1 text-caption leading-caption text-[color:var(--organization-map-differs)]">
            <DiffersMark />
            {differs}
          </span>
        ) : null}
      </dt>
      {children}
    </div>
  );
}
