import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { StepLine } from '@/shared/ui/step-line/step-line';
import { sessionColour, SessionTile, useAgeWords } from '@/widgets/work-monitor';

import { UNUSED, type Command, type Place, type SessionFacts, type Uses } from '../../model/glance';
import { columnAt, type Heights, type SessionWidth } from '../../model/glance-layout';
import { Column, Ground, PRESS, SLIDE, type Inks } from './Columns';

/** A bar of this many minutes is full. */
const FULL_MINUTES = 15;
const NAME_INSIDE = 140;
/** What stands beside a command, and one letter of it, in px. */
const AGE_ROOM = 56;
const LETTER = 7.9;

const useAge = () => {
  const words = useAgeWords();
  return (sinceMs: number, nowMs: number) => words(stepAgeOf(sinceMs, nowMs, 'active').text);
};

function CommandBar({ command, top, width, ink, nowMs }: { command: Command; top: number; width: number; ink: string; nowMs: number }) {
  const t = useTranslations('thisComputer');
  const age = useAge();
  const { step, kind } = command;
  const long = Math.max(30, Math.min(1, (nowMs - step.startedAtMs) / (FULL_MINUTES * 60_000)) * width);
  // A whole command line is longer than a word: it stands where it has more room.
  const isInside = long > NAME_INSIDE && (kind !== null || long - 24 >= width - long - 10);
  const room = isInside ? long - 24 : width - long - 10;
  const whole = step.line.full ?? step.line.words.join(' ');
  return (
    <li data-testid="computer-command" title={whole} className="absolute left-0 h-8.5" style={{ top, width }}>
      <span aria-hidden className={cn('absolute inset-y-0 left-0 rounded-chip', SLIDE)} style={{ width: long, background: ink }} />
      <span className={cn('absolute inset-y-0 flex min-w-0 items-center gap-2', SLIDE)} style={{ left: isInside ? 12 : long + 10, width: room }}>
        {kind ? <span className="flex-none text-[color:var(--color-text-primary)]">{t(`kind.${kind}`)}</span> : <span aria-hidden className="min-w-0"><StepLine step={step} room={Math.max(6, Math.floor((room - AGE_ROOM) / LETTER))} ink="primary" /></span>}
        <span className="sr-only">{whole}</span>
        <b className="flex-none font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{age(step.startedAtMs, nowMs)}</b>
      </span>
    </li>
  );
}

export interface SessionColumnsProps {
  of: SessionFacts;
  at: SessionWidth;
  places: readonly Place[];
  heights: Heights;
  nowMs: number;
  saysOf: (name: string, uses: Uses) => string;
  onOpenSession: () => void;
  onUnfold: () => void;
}

/** One session: what it runs as columns in its colour, and the commands it left running; folded, its totals and why it rests. */
export function SessionColumns({ of, at, places, heights, nowMs, saysOf, onOpenSession, onUnfold }: SessionColumnsProps) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const age = useAge();
  const { session, total, kinds, commands, moreCommands, quietSinceMs } = of;
  const { full, sessionsGround: ground } = heights;
  const hue = sessionColour(session.hue);
  const inks: Inks = { cores: hue, gb: `color-mix(in srgb, ${hue} var(--work-part-tint-strong), var(--color-canvas))` };
  const kindName = (tool: SessionFacts['kinds'][number]['group']['tool']) => (tool === 'agent' ? t(`tool.${session.agent.tool}`) : t(`load.tool.${tool}`));
  const rests = commands.length > 0 ? own('commandCount', { count: commands.length + moreCommands })
    : quietSinceMs !== null ? own('quietFor', { age: age(quietSinceMs, nowMs) }) : t(session.agent.ask === null ? 'group.working' : 'group.needsYou');
  const says = total ? saysOf(session.name, total) : session.name;
  return (
    <section data-testid="computer-session" data-session={session.key} data-open={at.isOpen} aria-label={session.name} className={cn('absolute inset-y-0', SLIDE)} style={{ left: at.left, width: at.width }}>
      <h2 className={cn('absolute inset-x-0 top-4 flex h-7 items-center gap-2.5', !at.isOpen && 'justify-center')} title={session.name}>
        <SessionTile number={session.number} hue={session.hue} size={24} />
        {at.isOpen ? <span className="truncate text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{session.name}</span> : null}
      </h2>
      {at.isOpen ? places.map(({ key }, index) => {
        const kind = kinds.find((each) => each.key === key);
        if (!kind) return null;
        const { left, unit, bar } = columnAt(at.width, places.length, index);
        const name = kindName(kind.group.tool);
        return (
          <Column key={key} id={`${session.key}:${key}`} left={left} width={unit} bar={bar} ground={ground} full={full} uses={kind.uses} inks={inks} says={saysOf(name, kind.uses)} onPress={onOpenSession}>
            {kind.group.tool === 'agent' && session.agent.tool !== 'atlas' ? <AgentMark tool={session.agent.tool} size="title" /> : <span className="truncate">{name}</span>}
          </Column>
        );
      }) : (
        <>
          <Column id={session.key} left={0} width={at.width} bar={columnAt(at.width, 1, 0).bar} ground={ground} full={full} uses={total ?? UNUSED} inks={inks} says={says}>
            <span className="truncate text-[color:var(--color-text-secondary)]">{rests}</span>
          </Column>
          <p className="absolute inset-x-0 line-clamp-3 text-center break-words text-[color:var(--color-text-primary)]" style={{ top: ground + 48 }}>{session.name}</p>
          <button type="button" data-testid="computer-unfold" aria-expanded={false} aria-label={`${session.name}, ${rests}`} title={says} onClick={onUnfold} className={cn('absolute inset-x-0 bottom-3 top-3 rounded-chip', PRESS)} />
        </>
      )}
      <Ground left={0} top={ground} width={at.width} />
      {at.isOpen && commands.length > 0 ? (
        <div className={cn('absolute inset-x-0', SLIDE)} style={{ top: ground + 58 }}>
          <h3 className="flex h-6 items-center gap-2 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
            {own('commands')}
            {moreCommands > 0 ? <span className="font-normal text-[color:var(--color-text-secondary)]">{commands.length + moreCommands}</span> : null}
          </h3>
          <ul>
            {commands.map((command, index) => <CommandBar key={`${command.step.startedAtMs}:${index}`} command={command} top={28 + index * 40} width={at.width} ink={`color-mix(in srgb, ${hue} var(--work-part-tint), var(--color-canvas))`} nowMs={nowMs} />)}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
