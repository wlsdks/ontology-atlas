import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { newestStepOf } from '@/shared/lib/work-status/signals/running-board';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { Button } from '@/shared/ui';
import { WorkingText } from '@/shared/ui/agent-dock/working-text';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { StepLine } from '@/shared/ui/step-line/step-line';
import { sessionColour, SessionTile, useAgeWords, type Command, type SessionFacts } from '@/widgets/work-monitor';

import { FOCUS, Row, type RowProps } from './Row';

/** What a step's words have beside a session, in characters. */
const STEP_ROOM = 26;

export type Lit = Pick<RowProps, 'reach' | 'onLight'>;

export function useSince() {
  const words = useAgeWords();
  return (sinceMs: number, nowMs: number) => words(stepAgeOf(sinceMs, nowMs, 'active').text);
}

function Doing({ of, isLead, nowMs }: { of: SessionFacts; isLead: boolean; nowMs: number }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const since = useSince();
  const { session: { agent }, quietSinceMs } = of;
  if (isLead) return <span data-testid="computer-heaviest" className="text-[color:var(--color-text-primary)]">{own('heaviest')}</span>;
  if (agent.group === 'needsYou') return <span className="text-[color:var(--color-status-warning)]">{t('group.needsYou')}</span>;
  if (agent.state === 'failed') return <span className="text-[color:var(--workshop-act-text)]">{t('state.failed')}</span>;
  if (quietSinceMs !== null) return own('quietFor', { age: since(quietSinceMs, nowMs) });
  const newest = newestStepOf(agent);
  if (newest?.running) return newest.kind ? own(`kind.${newest.kind}`) : <StepLine step={newest.step} room={STEP_ROOM} ink="secondary" />;
  return <WorkingText working words={t('group.working')} />;
}

function CommandRow({ command: { step, kind }, nowMs, ...rest }: { command: Command; nowMs: number; lights: string; ink: string } & Lit) {
  const own = useTranslations('thisComputer');
  const since = useSince();
  const whole = step.line.full ?? step.line.words.join(' ');
  return (
    <Row {...rest} id={`${rest.lights}:${step.startedAtMs}`} size="part" isStill testId="computer-command" uses={null}
      name={<span title={whole} className="block truncate">{kind ? own(`kind.${kind}`) : <StepLine step={step} room={34} ink="secondary" />}</span>}
      does={own('runningFor', { age: since(step.startedAtMs, nowMs) })} />
  );
}

/** One session: what it does, what it holds and, unfolded, what it runs. */
export function SessionRow({ of, isLead, isOpen, onToggle, onOpenSession, nowMs, lights, ...lit }: {
  of: SessionFacts;
  isLead: boolean;
  isOpen: boolean;
  onToggle: () => void;
  onOpenSession: () => void;
  nowMs: number;
  lights: string;
} & Lit) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const parts = useId();
  const { session, uses, kinds, commands } = of;
  const colour = sessionColour(session.hue);
  const partInk = `color-mix(in srgb, ${colour} var(--work-part-tint-strong), var(--color-canvas))`;
  // One kind alone would only say the session's own figures again.
  const hasParts = kinds.length > 1 || commands.length > 0;
  return (
    <>
      <Row {...lit} lights={lights} id={session.key} size="session" testId="computer-session" uses={uses} ink={colour}
        sign={<SessionTile number={session.number} hue={session.hue} size={24} />}
        name={hasParts
          ? <button type="button" data-testid="computer-unfold" aria-expanded={isOpen} aria-controls={parts} title={session.name} onClick={onToggle} className={cn('-mx-1 block h-7 max-w-full truncate rounded-chip px-1 text-left', FOCUS)}>{session.name}</button>
          : <span title={session.name} className="block truncate">{session.name}</span>}
        does={<Doing of={of} isLead={isLead} nowMs={nowMs} />}
        action={(
          <Button size="sm" variant="fill" data-testid="computer-open-session" aria-label={`${own('openSession')}: ${session.name}`} onClick={onOpenSession}
            className={cn('whitespace-nowrap', !isLead && 'opacity-0 transition-opacity duration-[var(--motion-fast)] focus-visible:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100')}>
            {own('openSession')}
          </Button>
        )} />
      {hasParts ? (
        <RowDisclosure open={isOpen} id={parts} className="-mx-2.5 px-2.5">
          {kinds.map(({ key, group, uses: held }) => {
            const name = group.tool === 'agent' ? t(`tool.${session.agent.tool}`) : t(`load.tool.${group.tool}`);
            return <Row key={key} {...lit} lights={lights} id={`${session.key}:${key}`} size="part" isStill testId="computer-kind" uses={held} ink={partInk} name={<span className="block truncate">{name}</span>} />;
          })}
          {commands.map((command, index) => <CommandRow key={`${command.step.startedAtMs}:${index}`} {...lit} lights={lights} ink={partInk} command={command} nowMs={nowMs} />)}
        </RowDisclosure>
      ) : null}
    </>
  );
}
