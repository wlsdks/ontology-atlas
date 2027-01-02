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

/** So many of the files that stay are named. */
const NAMED = 3;

const SAYS_CLASS = 'pb-1.5 pl-[31px] pr-2.5 text-body leading-body break-keep wrap-anywhere';

/** Under a task's changed files: the undo of what its agent changed, and once that is done the way back; and why it leaves a file alone. */
export function UndoRow({ undo: { takeBack, requests, of, back }, listed }: { undo: ReturnType<typeof useTaskUndo>; /** What the task changed, as it stands over this. */ listed: readonly string[] }) {
  const t = useTranslations('workStatus.startWork.pane');
  const tGit = useTranslations('atlasGit.agents');
  const words = useSaidBackWords(requests);
  const button = useRef<HTMLButtonElement>(null);
  const { said } = takeBack;
  useEffect(() => {
    // The press that undid it left with its window, and the row it came from with the undo.
    if (said && document.activeElement === document.body) button.current?.focus({ preventScroll: true });
  }, [said]);
  const lines = said ? [...words.lacks(said), ...words.staged(said)] : [];
  const files = of?.files ?? [];
  const hasFiles = listed.length > 0;
  const isAnswered = back !== null || lines.length > 0;
  const isJustUndone = said !== null && !said.bringsBack && said.ids.length > 0;
  const offersUndo = !isJustUndone && files.length > 0 && hasFiles;
  const unsure = of?.unsure.filter((path) => listed.includes(path)) ?? [];
  const stays = [
    ...(hasFiles && of ? words.alsoWritten(of.alsoWritten) : []),
    ...(unsure.length > 0 ? [tGit('unsureFiles', { count: unsure.length, names: unsure.slice(0, NAMED).map(plainFileName).join(', ') })] : []),
  ];
  if (!isAnswered && !offersUndo && stays.length === 0) return null;
  return (
    <div data-testid="work-undo" className="flex-none">
      {isAnswered ? (
        <div role="status" className={ROW_CLASS}>
          <Undo2 size={13} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
          <span data-testid="work-undone" className="min-w-0 flex-1 truncate tabular-nums">{words.title(back ? { files: back.files, bringsBack: false } : said!)}</span>
          {back ? <Button ref={button} size="xs" variant="ghost" data-testid="work-bring-back" className={cn('-mr-1.5', FOCUS_CLASS)} onClick={() => takeBack.ask({ picked: back.ids, bringsBack: true, hasOwnFolder: false })}>{words.bringBack}</Button> : null}
        </div>
      ) : null}
      {lines.length > 0 ? <div role="alert" data-testid="work-undo-says" className={cn(SAYS_CLASS, 'text-[color:var(--color-text-secondary)]')}>{lines.map((line) => <p key={line}>{line}</p>)}</div> : null}
      {offersUndo ? (
        <button ref={back ? undefined : button} type="button" data-testid="work-undo-changes" onClick={() => takeBack.ask({ picked: of!.requests, bringsBack: false, hasOwnFolder: false })} className={cn(ROW_CLASS, 'transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
          <Undo2 size={13} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
          <span className="flex-none">{t('undo')}</span>
          <span title={files.length === 1 ? plainFileName(files[0]!) : undefined} className="ml-auto min-w-0 truncate pl-2 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{files.length === 1 ? plainFileName(lastNameOf(files[0]!)) : t('undoFiles', { count: files.length })}</span>
        </button>
      ) : null}
      {stays.length > 0 ? <div data-testid="work-undo-stays" className={cn(SAYS_CLASS, 'pt-1 pl-2.5 text-[color:var(--color-text-tertiary)]')}>{stays.map((line) => <p key={line}>{line}</p>)}</div> : null}
    </div>
  );
}
