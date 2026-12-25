import { X } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { How } from '@/shared/contract/work-changes';
import { cn } from '@/shared/lib/cn';
import { plainFileName } from '@/shared/lib/code-line-pieces';
import { Chip, IconButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { LineSum } from '../../../model/work/changed-parts';
import type { SinceRead } from '../../../model/work/file-answer';
import { Lines } from '../Lines';
import { FOCUS_CLASS } from '../work-classes';

export interface FileHeadProps {
  path: string;
  sum: LineSum;
  how: How | null;
  found: SinceRead | null;
  hasKeyboard: boolean;
  hasOthers: boolean;
  /** Gives the terminal the keyboard, for its agent asks; `null` while there is nothing to answer. */
  onAnswer: ((byKey: boolean) => void) | null;
  onShowNew: () => void;
  onClose: (byKey: boolean) => void;
}

const BUTTON_CLASS = cn('h-6 flex-none border-[color:var(--color-border-strong)] py-0', FOCUS_CLASS);
const WORD_CLASS = 'flex-none whitespace-nowrap';

/** The open file's name and figures, what happened to it since, and how to leave it while it has the keyboard. */
export function FileHead({ path: named, sum, how, found, hasKeyboard, hasOthers, onAnswer, onShowNew, onClose }: FileHeadProps) {
  const t = useTranslations('workStatus.startWork.file');
  const pane = useTranslations('workStatus.startWork.pane');
  const path = plainFileName(named);
  const cut = path.lastIndexOf('/') + 1;
  const kind = how?.kind === 'new' ? t('new') : how?.kind === 'deleted' ? pane('deleted') : how?.kind === 'renamed' ? t('renamed') : null;
  const said = onAnswer && found === 'changedAgain' ? null : found;
  return (
    <header data-testid="work-file-head" className="flex h-10 flex-none items-center gap-2.5 pl-4.5 pr-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
      <span title={path} className="flex min-w-0 font-terminal text-code leading-code [font-variant-ligatures:none]">
        <span className="min-w-0 shrink-[999] truncate">{path.slice(0, cut)}</span>
        <span className="min-w-0 truncate text-[color:var(--color-text-primary)]">{path.slice(cut)}</span>
      </span>
      {sum.added + sum.removed > 0 ? <Lines sum={sum} /> : null}
      {kind ? <span className={WORD_CLASS}>{kind}</span> : null}
      <span role="status" data-testid="work-file-since" className={cn(WORD_CLASS, 'text-[color:var(--color-text-secondary)] empty:hidden')}>{said ? t(said) : null}</span>
      {said === 'changedAgain' ? <Chip size="sm" tone="strong" hoverSurface="lift" data-testid="work-file-show-new" onClick={onShowNew} className={BUTTON_CLASS}>{t('showNew')}</Chip> : null}
      <span className="flex-1" />
      {onAnswer ? (
        // Were the keyboard to leave the file as the press begins, the button would be gone before the press ends.
        <Chip size="sm" tone="strong" hoverSurface="lift" data-testid="work-file-answer" onMouseDown={(event) => event.preventDefault()} onClick={(event) => { event.stopPropagation(); onAnswer(event.detail === 0); }} className={BUTTON_CLASS}>{t('answer')}</Chip>
      ) : null}
      {hasKeyboard && !found && !onAnswer ? (
        <span data-testid="work-file-keys" className={cn(WORD_CLASS, 'flex gap-3.5')}>
          {hasOthers ? <span>←→ {t('otherFiles')}</span> : null}
          <span>Esc {t('closeKey')}</span>
        </span>
      ) : null}
      {/* A press by a key has no place on the screen. */}
      <IconButton size="md" tone="secondary" hoverInk="strong" hoverSurface="lift" label={t('close')} title={hasKeyboard ? `${t('close')} Esc` : t('close')} data-testid="work-file-close" onClick={({ detail }) => onClose(detail === 0)} className={FOCUS_CLASS}>
        <X size={ICON_SIZE.md} strokeWidth={2.4} aria-hidden />
      </IconButton>
    </header>
  );
}
