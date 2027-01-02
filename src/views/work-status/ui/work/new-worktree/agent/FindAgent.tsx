import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { TaskAgent } from '@/shared/lib/started-work/task-agents';
import { TaskAgentMark, useTaskAgentName } from '@/widgets/work-monitor';
import { controlClass } from '@/shared/ui/control-class';
import type { ListedAgent } from './use-listed-agents';

/** Twelve rows and a part of the next, which says that there is more. */
const MOST_HEIGHT = 480;
const HEAD_HEIGHT = 41;

interface FoundAgent {
  id: string;
  name: string;
  mark: ReactNode;
  /** It can take a task once it is installed. */
  isStartable: boolean;
}

const namedLike = (typed: string) => {
  const words = typed.trim().toLowerCase();
  return ({ name }: FoundAgent) => name.toLowerCase().includes(words);
};

export interface FindAgentProps {
  /** Those a task can be given to that are not on this computer. */
  missing: readonly TaskAgent[];
  listed: readonly ListedAgent[];
  typed: string;
  onType: (typed: string) => void;
  onBack: () => void;
  onOpen: (id: string) => void;
  /** What is left of the window. */
  maxHeight: number;
}

/** All other agents, found by their names. */
export function FindAgent({ missing, listed, typed, onType, onBack, onOpen, maxHeight }: FindAgentProps) {
  const t = useTranslations('workStatus.otherAgents');
  const nameOfAgent = useTaskAgentName();
  const listId = useId();
  const box = useRef<HTMLUListElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const rows = [
    ...missing.map((agent): FoundAgent => ({ id: agent, name: nameOfAgent(agent), mark: <TaskAgentMark program={agent} size="control" />, isStartable: true })),
    ...listed.map(({ id, name, icon }): FoundAgent => ({ id, name, mark: <MakerMark src={icon} size="control" />, isStartable: false })),
  ].filter(namedLike(typed));
  const resting = typed.trim() === '' ? -1 : 0;
  const active = pointed !== null && pointed < rows.length ? pointed : rows.length === 0 ? -1 : resting;
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (active >= 0) box.current?.querySelector(`#${CSS.escape(`${listId}-${active}`)}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, listId]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    const answers: Record<string, () => void> = {
      ArrowDown: () => setPointed(Math.min(active + 1, rows.length - 1)),
      ArrowUp: () => setPointed(Math.max(active - 1, 0)),
      Enter: () => rows[active] && onOpen(rows[active].id),
    };
    const answer = answers[event.key];
    if (!answer) return;
    event.preventDefault();
    answer();
  };
  const isHeading = (index: number) => index === 0 || rows[index - 1]!.isStartable !== rows[index]!.isStartable;
  return (
    <div>
      <div className="-mx-1 -mt-1 flex h-10 items-center gap-1 border-b border-[color:var(--color-divider)] px-1">
        <BackButton label={t('back')} onBack={onBack} />
        <input
          ref={field}
          role="combobox"
          aria-label={t('find')}
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={active < 0 ? undefined : `${listId}-${active}`}
          aria-autocomplete="list"
          placeholder={t('find')}
          data-testid="new-worktree-agent-name"
          value={typed}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={({ target }) => {
            setPointed(null);
            onType(target.value);
          }}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-body leading-body text-[color:var(--color-text-primary)] outline-none placeholder:text-[color:var(--color-text-tertiary)]"
        />
      </div>
      <p role="status" className={rows.length === 0 ? 'px-2.5 py-3 text-body leading-body text-[color:var(--color-text-secondary)]' : 'sr-only'}>{rows.length === 0 ? t('none') : t('count', { count: rows.length })}</p>
      <ul
        ref={box}
        id={listId}
        role="listbox"
        aria-label={t('others')}
        style={{ maxHeight: Math.min(MOST_HEIGHT, maxHeight - HEAD_HEIGHT) }}
        // A press on a row keeps the caret where the name is typed.
        onMouseDown={(event) => event.preventDefault()}
        className={cn('-mx-1 -mb-1 overflow-y-auto overscroll-contain rounded-b-card px-1 pb-1', rows.length === 0 && 'hidden')}
      >
        {rows.map((row, index) => [
          isHeading(index) ? <li key={`heading-${row.isStartable}`} role="presentation" className="px-2.5 pb-1 pt-2.5 text-label font-[var(--font-weight-emphasis)] leading-label text-[color:var(--color-text-secondary)]">{t(row.isStartable ? 'canBeInstalled' : 'byHandOnly')}</li> : null,
          <li
            key={row.id}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === active}
            data-testid="new-worktree-found-agent"
            data-agent={row.id}
            onMouseMove={index === active ? undefined : () => setPointed(index)}
            onClick={() => onOpen(row.id)}
            className={cn('flex h-9 cursor-pointer items-center gap-2.5 rounded-chip px-2.5 text-body leading-body text-[color:var(--color-text-primary)]', index === active && 'bg-[color:var(--color-overlay-2)]')}
          >
            {row.mark}
            <span className="min-w-0 flex-1 truncate">{row.name}</span>
          </li>,
        ])}
      </ul>
    </div>
  );
}

export function BackButton({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} data-testid="new-worktree-agent-back" onClick={onBack} className={controlClass({ shape: 'chip', size: 'md', scope: 'app', tone: 'secondary', hoverSurface: 'lift', className: 'size-8 flex-none justify-center border-transparent px-0' })}>
      <ChevronLeft size={ICON_SIZE.lg} aria-hidden />
    </button>
  );
}
