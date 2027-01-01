import { useEffect, useRef } from 'react';
import { Undo2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { plainFileName } from '@/shared/lib/code-line-pieces';
import { Button } from '@/shared/ui';
import { useSaidBackWords } from '@/widgets/git-repository';

import { lastNameOf } from '../../../model/work/file-names';
import { FOCUS_CLASS } from '../work-classes';
import type { useTaskUndo } from './use-task-undo';

const ROW_CLASS = 'flex min-h-8 w-full flex-none items-center gap-2 rounded-chip px-2.5 text-left text-body leading-body text-[color:var(--color-text-secondary)]';

/** Under a task's changed files: the undo of what its agent changed, and once that is done the way back. */
export function UndoRow({ undo: { takeBack, of }, hasFiles }: { undo: ReturnType<typeof useTaskUndo>; /** Something the task changed is listed over it. */ hasFiles: boolean }) {
  const t = useTranslations('workStatus.startWork.pane');
  const words = useSaidBackWords();
  const button = useRef<HTMLButtonElement>(null);
  const { said } = takeBack;
  useEffect(() => {
    // The press that undid it left with its window, and the row it came from with the undo.
    if (said && document.activeElement === document.body) button.current?.focus({ preventScroll: true });
  }, [said]);
  const lines = said ? [...words.lacks(said), ...words.staged(said)] : [];
  const files = of?.files ?? [];
  const back = said && !said.bringsBack && said.ids.length > 0 ? { files: said.files, ids: said.ids } : files.length === 0 && of?.undone ? { files: of.undone.files, ids: [of.undone.id] } : null;
  const isAnswered = back !== null || lines.length > 0;
  const offersUndo = back === null && files.length > 0 && hasFiles;
  if (!isAnswered && !offersUndo) return null;
  return (
    <div data-testid="work-undo" className="flex-none">
      {isAnswered ? (
        <div role="status" className={ROW_CLASS}>
          <Undo2 size={13} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
          <span data-testid="work-undone" className="min-w-0 flex-1 truncate tabular-nums">{words.title(back ? { files: back.files, bringsBack: false } : said!)}</span>
          {back ? <Button ref={button} size="xs" variant="ghost" data-testid="work-bring-back" className={cn('-mr-1.5', FOCUS_CLASS)} onClick={() => takeBack.ask({ picked: back.ids, bringsBack: true, hasOwnFolder: false })}>{words.bringBack}</Button> : null}
        </div>
      ) : null}
      {lines.length > 0 ? <div role="alert" data-testid="work-undo-says" className="pb-1.5 pl-[31px] pr-2.5 text-body leading-body break-keep text-[color:var(--color-text-secondary)] wrap-anywhere">{lines.map((line) => <p key={line}>{line}</p>)}</div> : null}
      {offersUndo ? (
        <button ref={button} type="button" data-testid="work-undo-changes" onClick={() => takeBack.ask({ picked: of!.requests, bringsBack: false, hasOwnFolder: false })} className={cn(ROW_CLASS, 'transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
          <Undo2 size={13} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
          <span className="flex-none">{t('undo')}</span>
          <span title={files.length === 1 ? plainFileName(files[0]!) : undefined} className="ml-auto min-w-0 truncate pl-2 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{files.length === 1 ? plainFileName(lastNameOf(files[0]!)) : t('undoFiles', { count: files.length })}</span>
        </button>
      ) : null}
    </div>
  );
}
