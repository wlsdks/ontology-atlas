import { useId, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';

import { FOCUS_CLASS } from '../work-classes';

/** As long as `--motion-settle`, in which a row folds, and a frame. */
const FOLDS_MS = 260;

const LINE_CLASS = 'grid w-full grid-cols-[1.25rem_minmax(0,1fr)_fit-content(58%)] items-start gap-x-2 rounded-panel px-4 py-2.25 text-left text-body-lg leading-body-lg text-[color:var(--color-text-primary)]';

/** Opens and closes in its height; what is closed is not drawn. */
function Folded({ id, isOpen, children }: { id: string; isOpen: boolean; children: ReactNode }) {
  const { mounted } = usePanelPresence(isOpen, FOLDS_MS);
  return (
    <div id={id} inert={!isOpen || undefined} className={cn('grid transition-[grid-template-rows,opacity] duration-[var(--motion-settle)] ease-[var(--motion-ease)] motion-reduce:transition-none', isOpen ? 'grid-rows-[1fr] opacity-100 starting:grid-rows-[0fr] starting:opacity-0' : 'grid-rows-[0fr] opacity-0')}>
      <div className="min-h-0 overflow-hidden">{mounted ? children : null}</div>
    </div>
  );
}

export interface RowFrameProps {
  testId: string;
  /** What it is about, at the left. */
  title: ReactNode;
  /** What came of it, at the right. */
  end?: ReactNode;
  /** What a screen reader hears of the whole row. */
  label: string;
  hint?: string;
  isOpen?: boolean;
  onPress?: () => void;
  /** `terminal`: it opens onto what the terminal showed. */
  ground?: 'terminal' | 'page';
  /** What it opens to; without it the row is only read. */
  children?: ReactNode;
}

/**
 * One line of a conversation: a thing that was said, and at the right what came of it. It opens in its place, and the
 * line and what it opens to are one block then. The rows of one run stand under one another, a thin line between them.
 */
export function RowFrame({ testId, title, end = null, label, hint, isOpen = false, onPress, ground = 'terminal', children }: RowFrameProps) {
  const id = useId();
  const parts = (
    <>
      <span className="flex h-[var(--leading-body-lg)] items-center">
        {onPress ? <ChevronRight aria-hidden size={14} className={cn('text-[color:var(--color-text-tertiary)] transition-[rotate,color] duration-[var(--motion-settle)] ease-[var(--motion-ease)] group-hover/line:text-[color:var(--color-text-primary)] motion-reduce:transition-none', isOpen && 'rotate-90')} /> : null}
      </span>
      <span className="min-w-0 break-keep text-pretty wrap-anywhere">{title}</span>
      <span className="flex min-h-[var(--leading-body-lg)] min-w-0 items-center justify-end gap-2 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{end}</span>
    </>
  );
  return (
    <div
      data-testid={testId}
      data-row
      data-open={isOpen || undefined}
      className={cn(
        'relative -mx-4 rounded-panel transition-colors duration-[var(--motion-settle)] motion-reduce:transition-none',
        'before:absolute before:inset-x-4 before:top-0 before:h-px before:bg-[color:var(--color-divider)] before:transition-opacity data-open:before:opacity-0 [[data-row][data-open]+&]:before:opacity-0',
        ground === 'terminal' ? 'data-open:bg-[color:var(--terminal-ground)]' : 'data-open:bg-[color:var(--color-overlay-2)]',
      )}
    >
      {onPress ? (
        <button type="button" aria-expanded={isOpen} aria-controls={id} aria-label={label} title={hint} onClick={onPress} className={cn('group/line', LINE_CLASS, 'transition-colors', !isOpen && 'hover:bg-[color:var(--color-overlay-1)]', FOCUS_CLASS)}>{parts}</button>
      ) : <div title={hint} className={LINE_CLASS}>{parts}</div>}
      {onPress ? <Folded id={id} isOpen={isOpen}><div className="pb-4 pl-11 pr-4 pt-0.5">{children}</div></Folded> : null}
    </div>
  );
}

/** What the person decided, at the right of what they were asked. */
export function Decided({ children }: { children: ReactNode }) {
  const t = useTranslations('talkBox');
  return (
    <>
      <span className="flex-none font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('me')}</span>
      <span className="-my-0.75 min-w-0 break-keep rounded-card bg-[color:var(--color-overlay-3)] px-3.5 py-1 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] wrap-anywhere">{children}</span>
    </>
  );
}
