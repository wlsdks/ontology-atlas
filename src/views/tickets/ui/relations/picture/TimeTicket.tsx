import { memo, type CSSProperties } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { TicketStanding } from '@/shared/lib/tickets/ticket-standing';

import * as px from '../../../model/relations/picture/measures';
import type { Form } from '../../../model/relations/picture/paper';
import { StandingMark } from '../../Standing';
import { TicketPaper } from './TicketPaper';

/** How a ticket stands out from the others. */
export type Emphasis = 'quiet' | 'rest' | 'dim' | 'lit' | 'pressed';

const PAPER: Readonly<Record<Emphasis, string>> = {
  quiet: '[--paper:var(--ticket-paper-quiet)] [--stub:var(--ticket-paper-quiet-stub)]',
  rest: '[--paper:var(--ticket-paper-rest)] [--stub:var(--ticket-paper-rest-stub)]',
  dim: '[--paper:var(--ticket-paper-dim)] [--stub:var(--ticket-paper-dim-stub)]',
  lit: '[--paper:var(--ticket-paper-rest)] [--stub:var(--ticket-paper-rest-stub)]',
  pressed: '[--paper:var(--ticket-paper-pressed)] [--stub:var(--ticket-paper-pressed-stub)]',
};
const HOVER = 'hover:[--paper:var(--ticket-paper-hover)] hover:[--stub:var(--ticket-paper-hover-stub)] data-[pointed]:[--paper:var(--ticket-paper-hover)] data-[pointed]:[--stub:var(--ticket-paper-hover-stub)]';
/** Full ink, a step back, and as far back as words can go and still be read. */
const TITLE: Readonly<Record<Emphasis, string>> = {
  quiet: 'text-[color:var(--color-text-tertiary)]',
  rest: 'text-[color:var(--color-text-primary)]',
  dim: 'text-[color:var(--color-text-quaternary)]',
  lit: 'text-[color:var(--color-text-primary)]',
  pressed: 'text-[color:var(--color-text-primary)]',
};
const NUMBER: Readonly<Record<Emphasis, string>> = { ...TITLE, rest: 'text-[color:var(--color-text-secondary)]' };

const TOOK: Readonly<Record<Emphasis, string>> = { ...TITLE, rest: 'text-[color:var(--color-text-tertiary)]', lit: 'text-[color:var(--color-text-tertiary)]', pressed: 'text-[color:var(--color-text-secondary)]' };

export interface TimeTicketProps {
  number: string;
  title: string;
  /** The whole of what the picture shows of it. */
  name: string;
  form: Form;
  x: number;
  y: number;
  width: number;
  height: number;
  paperPx: number;
  stubPx: number;
  titleLines: number;
  tabs: number;
  isVacant?: boolean;
  /** Its two papers are still one. */
  isWhole: boolean;
  /** Said on it while it is not over, with since when where that fits. */
  standing: TicketStanding | null;
  since: string | null;
  /** How long it took, in one unit, where its stub has the room. */
  took: string | null;
  /** What the pressed ticket and this one changed of each other, which stands in the place of `took`. */
  lines: string | null;
  emphasis: Emphasis;
  isPointed: boolean;
  isStop: boolean;
}

/** One ticket at its place in the picture. What a press or a key does to it, the list says. */
export const TimeTicket = memo(function TimeTicket({ number, title, name, form, x, y, width, height, paperPx, stubPx, titleLines, tabs, isVacant = false, isWhole, standing, since, took, lines, emphasis, isPointed, isStop }: TimeTicketProps) {
  // By `left` and `top`: WebKit keeps the words in sight by where a moved ticket would be without its `translate`.
  const place: CSSProperties = { left: x, top: y, width, height };
  const isPressed = emphasis === 'pressed';
  return (
    <li className="contents">
      <button
        type="button"
        data-in-time={number}
        data-form={form}
        data-emphasis={emphasis}
        data-pointed={isPointed || undefined}
        aria-expanded={isPressed}
        aria-label={name}
        title={form === 'slim' ? `${number}, ${title}` : undefined}
        tabIndex={isStop ? 0 : -1}
        style={place}
        className={cn('group/ticket absolute block text-left outline-none group-data-arriving/picture:transition-[left,top,width,height] group-data-arriving/picture:duration-[var(--motion-slow)]', PAPER[emphasis], isPressed ? null : HOVER)}
      >
        <TicketPaper form={form} width={width} height={height} paperPx={paperPx} stubPx={stubPx} isWhole={isWhole} isVacant={isVacant} tabs={tabs} isDim={emphasis === 'dim'} />
        {form === 'slim' ? null : (
          <span aria-hidden className="absolute inset-x-0 top-0 block" style={{ height: paperPx }}>
            {/* While a high one passes the top of the window its title stays in sight. */}
            <span className={cn('sticky top-0 flex', form === 'narrow' && 'flex-col')}>
              <span className={cn('flex-none text-label leading-body tabular-nums transition-colors', NUMBER[emphasis], form === 'wide' ? 'pt-1 text-center' : 'flex h-6 gap-2.5 pl-2.25 pt-0.5')} style={form === 'wide' ? { width: stubPx } : undefined}>
                {number}
                {lines ? <span className={cn('font-[var(--font-weight-emphasis)] text-[color:var(--color-growth-point)]', form === 'wide' && 'block')}>{lines}</span> : took ? <span data-took className={cn(form === 'wide' && 'block', TOOK[emphasis])}>{took}</span> : null}
              </span>
              <span className={cn('min-w-0 flex-1 text-body leading-body transition-colors', TITLE[emphasis], form === 'wide' ? 'pr-2.5 pt-1' : 'px-2.25 pt-1.25')} style={form === 'wide' ? { paddingLeft: 9 + (isWhole ? 0 : px.TEAR_PX) } : { marginTop: isWhole ? 0 : px.TEAR_PX }}>
                <span className="line-clamp-(--title-lines) break-keep [overflow-wrap:anywhere]" style={{ '--title-lines': titleLines } as CSSProperties}>{title}</span>
                {standing ? <State standing={standing} since={since} isDim={emphasis === 'dim'} /> : null}
              </span>
            </span>
          </span>
        )}
      </button>
    </li>
  );
});

function State({ standing, since, isDim }: { standing: TicketStanding; since: string | null; isDim: boolean }) {
  const t = useTranslations('tickets.standing');
  return (
    <span className={cn('flex items-center gap-1.75 whitespace-nowrap', isDim ? null : 'text-[color:var(--color-text-secondary)]')}>
      <span className={cn('flex flex-none', isDim && 'opacity-35')}><StandingMark standing={standing} /></span>
      {t(standing)}{since ? ` ${since}` : null}
    </span>
  );
}
