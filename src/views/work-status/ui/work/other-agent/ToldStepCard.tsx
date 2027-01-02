import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { StartCommand } from '@/shared/contract/project-terminals';
import { terminalPlace } from '@/shared/lib/started-work/tauri-started-work-link';
import { useGrowingBox } from '@/shared/lib/render-timing/use-growing-box';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { StateGlyph } from '@/widgets/work-monitor';

import { BESIDE, Card, Row, WIDE } from '../left/StepFrames';
import { startableCommand } from '../terminals/use-startables';
import { openWith } from '../terminals/open-with';
import { useRoundAgeAt } from '../use-age-at';
import type { ToldStep } from './told-step';

const LEAD = <StateGlyph glyph="silent" />;

/** Its card grows in place as the agent falls still or ends, once all it holds is known, so that what stands under it moves down one time. */
export function ToldStepCard({ task, step, nowMs }: { task: string; step: ToldStep | null; nowMs: number }) {
  const checks = useChecksOf(task, step?.is === 'checks');
  const shown = step?.is === 'checks' && checks === null ? null : step;
  const { box, words } = useGrowingBox(shown?.is ?? '');
  return (
    <div ref={box} className="-mb-2 flex-none">
      <div ref={words} className={shown === null ? undefined : 'pb-2'}>{shown === null ? null : shown.is === 'checks' ? <ChecksToRun task={task} checks={checks ?? []} form="card" /> : <Unknown step={shown} nowMs={nowMs} />}</div>
    </div>
  );
}

/** The same in one line under the terminal, while the panel of the cards is folded. That its program closed the stage says itself. */
export function ToldStepRow({ task, step }: { task: string; step: ToldStep }) {
  const t = useTranslations('workStatus.otherAgents');
  const checks = useChecksOf(task, step.is === 'checks');
  if (step.is === 'checks') return <ChecksToRun task={task} checks={checks ?? []} form="row" />;
  return <Row testId="work-told" is={step.is} icon={LEAD} title={t('untold')} says={t('look.unknownInShort')} />;
}

function Unknown({ step: { is, drewAtMs, changedAtMs }, nowMs }: { step: Exclude<ToldStep, { is: 'checks' }>; nowMs: number }) {
  const t = useTranslations('workStatus.otherAgents');
  const ago = useTranslations('workStatus.age');
  const ageAt = useRoundAgeAt();
  const facts = [{ of: t('look.drew'), atMs: drewAtMs }, { of: t('look.changed'), atMs: changedAtMs }];
  const ageOf = (atMs: number) => {
    const age = ageAt(atMs, nowMs);
    return age === null ? t('look.justNow') : ago('ago', { age });
  };
  return (
    <Card testId="work-told" is={is} icon={LEAD} title={t(is === 'left' ? 'look.left' : 'untold')} says={is === 'left' ? null : t('look.unknown')}>
      <dl className="grid grid-cols-[1fr_auto] gap-y-1 pb-3 pl-9 pr-2.5 text-body leading-body tabular-nums">
        {facts.map(({ of, atMs }) => (atMs === null ? null : (
          <div key={of} className="contents">
            <dt className="text-[color:var(--color-text-secondary)]">{of}</dt>
            <dd className="text-right text-[color:var(--color-text-primary)]">{ageOf(atMs)}</dd>
          </div>
        )))}
      </dl>
    </Card>
  );
}

/** The checks the project of `task` names, none where it names none or they cannot be read; null until that is known. */
function useChecksOf(task: string, isAsked: boolean): readonly StartCommand[] | null {
  const [checks, setChecks] = useState<readonly StartCommand[] | null>(null);
  useEffect(() => {
    if (!isAsked) return;
    let isLeft = false;
    const tell = (named: readonly StartCommand[]) => void (isLeft || setChecks(named));
    void terminalPlace(task).then((place) => tell(place?.checks ?? []), () => tell([]));
    return () => void (isLeft = true);
  }, [task, isAsked]);
  return checks;
}

/** Atlas cannot see what this agent ran, so the person runs the project's checks with a press. */
function ChecksToRun({ task, checks, form }: { task: string; checks: readonly StartCommand[]; form: 'card' | 'row' }) {
  const t = useTranslations('workStatus.otherAgents.checks');
  const isRow = form === 'row';
  const run = (check: StartCommand) => (
    <Button key={check.line} variant="fill" size="sm" title={check.text} data-testid="work-told-run" className={isRow ? BESIDE : WIDE} onClick={() => void openWith(task, startableCommand(check))}>
      <Play size={ICON_SIZE.sm} aria-hidden className="text-[color:var(--color-text-secondary)]" />
      <span className="truncate font-terminal text-code">{check.line}</span>
    </Button>
  );
  if (isRow) return <Row testId="work-told" is="checks" icon={LEAD} title={t('unknown')}>{checks.slice(0, 1).map(run)}</Row>;
  return (
    <Card testId="work-told" is="checks" icon={LEAD} title={t('unknown')} says={t(checks.length > 0 ? 'run' : 'ask')}>
      {checks.length > 0 ? <div className="grid auto-cols-fr grid-flow-col gap-1.5">{checks.map(run)}</div> : null}
    </Card>
  );
}
