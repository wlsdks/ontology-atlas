import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { UndoCannotTell, UndoHeldBack, UndoShownText } from '@/shared/lib/agent-undo';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui';
import { ChangedLines } from '@/shared/ui/changed-lines/changed-lines';
import { linesBetween } from '@/shared/ui/changed-lines/lines-between';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** Letters a row of the box holds; only the height of parts not drawn yet reads it. */
const COLUMNS = 44;
const NOTE = 'text-label leading-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]';
const WHY_NOT_SHOWN = { 'too-long': 'tooLong', 'not-text': 'notText', 'not-kept': 'notKept' } as const;

type Unshown = keyof typeof WHY_NOT_SHOWN;
const unshownOf = ({ kind }: UndoShownText): Unshown | null => (kind === 'text' || kind === 'no-file' ? null : kind);
const textOf = (shown: UndoShownText): string | null => (shown.kind === 'text' ? shown.text : null);

/**
 * Files that changed while the agent worked, nobody knows by whom. No undo of a request takes them: each has its
 * own press, which stands under the two texts it decides between and nowhere else.
 */
export function CannotTellFiles({ files, blocked, undoing, heldBackWords, onUndo }: {
  files: readonly UndoCannotTell[];
  blocked: boolean;
  undoing: string | null;
  heldBackWords: (why: UndoHeldBack) => string;
  onUndo: (id: string) => void;
}) {
  const t = useTranslations('agentUndo.cannotTell');
  if (files.length === 0) return null;
  return (
    <section aria-label={t('heading')} data-testid="agent-undo-cannot-tell" className="flex flex-col gap-1 border-t border-[color:var(--color-divider)] pt-2">
      <p className="text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)] [word-break:keep-all]">{t('heading')}</p>
      <p className={NOTE}>{t('why')}</p>
      <ul className="flex list-none flex-col">
        {files.map((file) => <File key={file.id} file={file} blocked={blocked} isUndoing={undoing === file.id} heldBackWords={heldBackWords} onUndo={() => onUndo(file.id)} />)}
      </ul>
    </section>
  );
}

function File({ file, blocked, isUndoing, heldBackWords, onUndo }: {
  file: UndoCannotTell;
  blocked: boolean;
  isUndoing: boolean;
  heldBackWords: (why: UndoHeldBack) => string;
  onUndo: () => void;
}) {
  const t = useTranslations('agentUndo');
  const [isOpen, setIsOpen] = useState(false);
  const state = file.undone ? t('undone') : file.heldBack ? heldBackWords(file.heldBack) : null;
  return (
    <li data-testid="agent-undo-cannot-tell-file" data-undone={file.undone ? 'true' : 'false'} className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        title={file.path}
        className={controlClass({ shape: 'link', tone: 'default', hoverInk: 'strong', className: 'min-w-0 gap-2 self-stretch text-left tracking-label' })}
      >
        <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn('shrink-0 text-[color:var(--color-text-tertiary)]', isOpen && 'rotate-90')} />
        <span className={cn('min-w-0 truncate', file.undone && 'line-through')}>{file.path}</span>
        {state ? <span className="shrink-0 text-[color:var(--color-text-tertiary)]">{state}</span> : null}
      </button>
      {isOpen ? <TwoTexts file={file} blocked={blocked} isUndoing={isUndoing} onUndo={onUndo} /> : null}
    </li>
  );
}

function TwoTexts({ file, blocked, isUndoing, onUndo }: { file: UndoCannotTell; blocked: boolean; isUndoing: boolean; onUndo: () => void }) {
  const t = useTranslations('agentUndo');
  const [before, after] = [textOf(file.before), textOf(file.after)];
  const lines = useMemo(() => linesBetween({ before, after: after ?? '' }), [after, before]);
  const labels = useMemo(() => ({ removed: t('cannotTell.earlierLine'), added: t('cannotTell.nowLine') }), [t]);
  const unshown = unshownOf(file.before) ?? unshownOf(file.after);
  if (unshown) return <p data-testid="agent-undo-cannot-tell-unshown" className={cn(NOTE, 'pb-2 pl-6')}>{t(`cannotTell.${WHY_NOT_SHOWN[unshown]}`)}</p>;
  return (
    <div className="flex flex-col gap-2 pb-2">
      <p className={cn(NOTE, 'pl-6')}>{t(before === null ? 'cannotTell.wasNoFile' : after === null ? 'cannotTell.isNoFile' : 'cannotTell.legend')}</p>
      {lines.length > 0 ? (
        <div className="-mx-3 max-h-64 overflow-y-auto [--git-code-gutter:1.5rem]">
          <ChangedLines lines={lines} labels={labels} columns={COLUMNS} />
        </div>
      ) : null}
      {file.undone ? null : (
        <button
          type="button"
          data-testid="agent-undo-cannot-tell-button"
          disabled={blocked || file.heldBack !== null}
          onClick={onUndo}
          className={controlClass({ shape: 'chip', size: 'sm', tone: 'secondary', hoverInk: 'strong', hoverBorder: 'strong', className: 'self-end tracking-label' })}
        >
          {isUndoing ? t('undoing') : t(before === null ? 'cannotTell.remove' : 'cannotTell.putBack')}
        </button>
      )}
    </div>
  );
}
