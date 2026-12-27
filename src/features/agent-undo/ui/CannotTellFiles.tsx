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
const CHIP = controlClass({ shape: 'chip', size: 'sm', tone: 'secondary', hoverInk: 'strong', hoverBorder: 'strong', className: 'shrink-0 tracking-label' });
const WHY_NOT_SHOWN = { 'too-long': 'tooLong', 'not-text': 'notText', 'not-kept': 'notKept' } as const;

type Unshown = keyof typeof WHY_NOT_SHOWN;
const unshownOf = ({ kind }: UndoShownText): Unshown | null => (kind === 'text' || kind === 'no-file' ? null : kind);
const textOf = (shown: UndoShownText): string | null => (shown.kind === 'text' ? shown.text : null);

const WHY = { 'since-a-command': 'sinceACommand', 'over-the-agents': 'overTheAgents', 'tool-without-proof': 'toolWithoutProof', 'not-heard': 'notHeard', 'not-copied': 'notCopied' } as const;
const whyOf = ({ why }: UndoCannotTell) => (why === null ? 'byAnEarlierAtlas' : WHY[why]);

/** All of them where they are few; of more, these many before a press shows the rest. */
const ALL_SHOWN_UP_TO = 6;
const SHOWN_AT_FIRST = 5;

/** By why nobody can tell, the reason of the newest first. O(files). */
function byWhy(files: readonly UndoCannotTell[]) {
  const parts = new Map<ReturnType<typeof whyOf>, UndoCannotTell[]>();
  for (const file of files.toSorted((one, other) => other.turn - one.turn)) {
    const why = whyOf(file);
    parts.set(why, [...(parts.get(why) ?? []), file]);
  }
  return parts;
}

/**
 * Files of which nobody can tell whether the agent changed them, such as all that a command wrote. The Undo of a
 * request leaves them out. Each has a press under the two texts it decides between, and all of them together one
 * that first says what else goes with it.
 */
export function CannotTellFiles({ files, blocked, undoing, heldBackWords, onUndo }: {
  files: readonly UndoCannotTell[];
  blocked: boolean;
  undoing: string | null;
  heldBackWords: (why: UndoHeldBack) => string;
  onUndo: (ids: readonly string[]) => void;
}) {
  const t = useTranslations('agentUndo.cannotTell');
  const [showsAll, setShowsAll] = useState(false);
  if (files.length === 0) return null;
  const standing = files.filter((file) => !file.undone);
  const canGoBack = standing.filter((file) => file.heldBack === null && unshownOf(file.before) === null && unshownOf(file.after) === null);
  const isWhole = showsAll || files.length <= ALL_SHOWN_UP_TO;
  let room = isWhole ? files.length : SHOWN_AT_FIRST;
  const parts = [...byWhy(files)].flatMap(([why, ofIt]) => {
    const shown = ofIt.slice(0, room);
    room -= shown.length;
    return shown.length > 0 ? [{ why, shown }] : [];
  });
  return (
    <section aria-label={t('heading', { count: standing.length })} data-testid="agent-undo-cannot-tell" className="flex flex-col gap-1.5 border-t border-[color:var(--color-divider)] pt-2">
      <AllAtOnce key={canGoBack.map(({ id }) => id).join(',')} heading={t('heading', { count: standing.length })} files={canGoBack} blocked={blocked} onUndo={onUndo} />
      {parts.map(({ why, shown }) => (
        <div key={why} className="flex flex-col">
          <p className={NOTE}>{t(`why.${why}`)}</p>
          <ul className="flex list-none flex-col">
            {shown.map((file) => <File key={file.id} file={file} blocked={blocked} isUndoing={undoing === file.id} heldBackWords={heldBackWords} onUndo={() => onUndo([file.id])} />)}
          </ul>
        </div>
      ))}
      {isWhole ? null : (
        <button type="button" data-testid="agent-undo-cannot-tell-more" onClick={() => setShowsAll(true)} className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'self-start tracking-label' })}>
          {t('showMore', { count: files.length - SHOWN_AT_FIRST })}
        </button>
      )}
    </section>
  );
}

/** What the person saved may be among them, so the first press only says what the second one does. */
function AllAtOnce({ heading, files, blocked, onUndo }: { heading: string; files: readonly UndoCannotTell[]; blocked: boolean; onUndo: (ids: readonly string[]) => void }) {
  const t = useTranslations('agentUndo.cannotTell');
  const [isAsking, setIsAsking] = useState(false);
  const made = files.filter((file) => file.before.kind === 'no-file').length;
  return (
    <>
      <div className="flex min-h-7 items-center justify-between gap-2">
        <p className="min-w-0 text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)] [word-break:keep-all]">{heading}</p>
        {files.length > 1 && !isAsking ? (
          <button type="button" data-testid="agent-undo-cannot-tell-all" disabled={blocked} onClick={() => setIsAsking(true)} className={CHIP}>{t('all', { count: files.length })}</button>
        ) : null}
      </div>
      {isAsking ? (
        <div role="group" aria-label={t('all', { count: files.length })} data-testid="agent-undo-cannot-tell-ask" className="flex flex-col gap-2 rounded-chip border border-[color:var(--color-border-strong)] px-2 py-1.5">
          <p className="text-label leading-label text-[color:var(--color-text-secondary)] [word-break:keep-all]">
            {t('allTakes', { count: files.length })}{made > 0 ? ` ${t('allRemoves', { count: made })}` : ''}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setIsAsking(false)} className={CHIP}>{t('keep')}</button>
            <button
              type="button"
              data-testid="agent-undo-cannot-tell-all-confirm"
              disabled={blocked}
              onClick={() => {
                setIsAsking(false);
                onUndo(files.map(({ id }) => id));
              }}
              className={CHIP}
            >
              {t('allConfirm', { count: files.length })}
            </button>
          </div>
        </div>
      ) : null}
    </>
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
        <span className="shrink-0 text-[color:var(--color-text-tertiary)]">{t(`change.${file.change}`)}</span>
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
