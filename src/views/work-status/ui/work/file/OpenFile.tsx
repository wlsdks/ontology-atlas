import { useEffect, useId, useLayoutEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { plainFileName } from '@/shared/lib/code-line-pieces';
import { FileLines, lineOnTop, linesIn, numberOf, sumOfRows, type TopLine } from '@/widgets/work-monitor';

import { linesOf } from '../../../model/work/changed-parts';
import { fileKeyAct } from '../../../model/work/open-file';
import { FOCUS_CLASS } from '../work-classes';
import { FileHead } from './FileHead';
import { FileSentence } from './FileSentence';
import { MoreBelow } from './MoreBelow';
import { useCover } from './use-cover';
import { useLineNotes } from './use-line-notes';
import type { OpenFileView } from './use-open-file';

const NOTHING_CHANGED = { added: 0, removed: 0 };

/** The rows drawn in `body`, from the top; each stands at a line, a fold at its first. */
const rowsIn = (body: HTMLElement) => [...body.querySelectorAll<HTMLElement>('[data-line]')];

/** One changed file, over the top of the agent's terminal, over its conversation, or above a stage that has neither. */
export function OpenFile({ view, isInTalk = false }: { view: OpenFileView; isInTalk?: boolean }) {
  const t = useTranslations('workStatus.startWork.file');
  const { shown, found, textRef, opened, listed } = view;
  const terminal = isInTalk ? null : view.terminal;
  const { answer, path } = shown;
  const file = answer.is === 'text' ? answer.file : null;
  const rows = file?.shows.kind === 'rows' ? file.shows.rows : null;
  const boxRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const keysId = useId();
  const notes = useLineNotes({ shown, rows, opened, textRef, bodyRef });
  const { blocks } = notes;
  const sum = useMemo(() => (rows ? sumOfRows(rows) : listed ? linesOf(listed) : NOTHING_CHANGED), [rows, listed]);
  const how = file?.how ?? listed?.how ?? null;
  const cover = useCover(terminal, { keep: view.keep, mayTakeAll: view.mayTakeAll, reads: answer, grows: notes.grows }, boxRef, bodyRef, view.onCover);

  const topNow = (): TopLine | null => {
    const [text, body] = [textRef.current, bodyRef.current];
    if (!text || !body || !rows) return null;
    const edge = text.getBoundingClientRect().top;
    const top = rowsIn(body).find((row) => row.getBoundingClientRect().bottom > edge + 1);
    const line = top && linesIn(rows).find((each) => numberOf(each) === Number(top.dataset.line) && (top.dataset.change === undefined || each.change === top.dataset.change));
    return line ? { before: line.before, after: line.after, text: line.text } : null;
  };
  // Another text begins at its first line, or at the one that was on top.
  const drawn = useRef<unknown>(null);
  useLayoutEffect(() => {
    const [text, body] = [textRef.current, bodyRef.current];
    if (!text || !body || drawn.current === answer) return;
    drawn.current = answer;
    text.scrollTop = 0;
    const top = rows && view.topOf();
    const line = top && lineOnTop(linesIn(rows), top);
    if (!line || rowsIn(body)[0]?.dataset.line === String(numberOf(line))) return;
    const isAt = (row: HTMLElement) => Number(row.dataset.line) === numberOf(line) && (row.dataset.change ?? line.change) === line.change;
    // A line inside a fold is as near as the fold, the last row that begins before it.
    const row = rowsIn(body).find(isAt) ?? rowsIn(body).findLast((each) => Number(each.dataset.line) <= numberOf(line));
    if (row) text.scrollTop = row.getBoundingClientRect().top - text.getBoundingClientRect().top;
  });
  const { onTop, wantedNote, onNoteShown } = view;
  // After the effect above, which puts another text at its top.
  useLayoutEffect(() => {
    if (wantedNote === null || !rows) return;
    notes.goTo(wantedNote);
    onNoteShown();
  });
  const keepTop = useRef(() => undefined as void);
  useEffect(() => {
    keepTop.current = () => {
      const top = topNow();
      if (top) onTop(top);
    };
  });

  const said = [plainFileName(path), sum.added > 0 ? t('linesAdded', { count: sum.added }) : '', sum.removed > 0 ? t(sum.added > 0 ? 'linesRemoved' : 'linesRemovedAlone', { count: sum.removed }) : ''].filter(Boolean).join(', ');
  // A press on its head is a press in the file, though nothing there takes the keyboard.
  const holdKeyboard = () => {
    if (!boxRef.current?.contains(document.activeElement)) textRef.current?.focus({ preventScroll: true });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const isInField = (event.target as Element).matches('textarea');
    if (view.onSendNotes && fileKeyAct(event) === 'send' && !isImeComposing(event)) {
      event.preventDefault();
      event.stopPropagation();
      if (isInField) textRef.current?.focus({ preventScroll: true });
      view.onSendNotes();
    } else if (!isInField && !notes.onKeyDown(event)) view.onKeyDown(event);
  };
  return (
    <div data-open-file onClick={holdKeyboard} onMouseDownCapture={notes.onPressBegins} onKeyDown={onKeyDown} className={cn('flex min-h-0 flex-none flex-col', isInTalk ? 'pointer-events-none h-full overflow-hidden py-4 px-4' : terminal ? 'pointer-events-none absolute inset-x-0 top-0 z-1 bg-[color:var(--color-canvas)]' : 'max-h-[calc(100%-14.5rem)]', terminal && !cover?.isWhole && 'pb-2.5')}>
      <article ref={boxRef} data-testid="work-open-file" data-path={path} style={cover ? { height: cover.height } : undefined} className={cn('pointer-events-auto flex min-h-0 flex-col', isInTalk ? 'relative z-1 overflow-hidden rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-canvas)] shadow-[var(--shadow-elevation-1)] ring-16 ring-[color:var(--color-elevated)]' : 'bg-[color:var(--color-elevated)]')}>
        <FileHead path={path} sum={sum} how={how} found={found} hasKeyboard={view.hasKeyboard} hasOthers={view.hasOthers} notesAre={notes.is} canSend={view.onSendNotes !== null} onAnswer={view.onAnswer} onShowNew={() => view.onReadAgain(topNow())} onClose={view.onClose} />
        <div
          ref={textRef}
          role="region"
          tabIndex={0}
          aria-label={said}
          aria-describedby={keysId}
          data-testid="work-file-text"
          onScroll={() => keepTop.current()}
          style={cover ? { height: cover.text } : undefined}
          className={cn('min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain [overflow-anchor:none] [scrollbar-width:none]', cover && 'flex-none', FOCUS_CLASS)}
        >
          <div ref={bodyRef} {...notes.presses} className="font-terminal text-terminal leading-terminal [font-variant-ligatures:none] [tab-size:2]">
            {how?.kind === 'renamed' && file ? (
              <p data-testid="work-file-before" className="flex h-9 items-center gap-2.5 pl-16.75 pr-4.5 font-sans text-label leading-label text-[color:var(--color-text-tertiary)]">
                {t('before')}
                <span title={plainFileName(how.before)} className="min-w-0 truncate font-terminal text-code leading-code text-[color:var(--color-text-secondary)]">{plainFileName(how.before)}</span>
              </p>
            ) : null}
            {blocks ? <FileLines blocks={blocks} isWhole={how?.kind === 'new' || how?.kind === 'deleted'} notes={notes.onLines} onOpenFold={view.onOpenFold} /> : <FileSentence answer={answer} onAgain={() => view.onReadAgain(null)} />}
          </div>
        </div>
        <MoreBelow key={path} textRef={textRef} bodyRef={bodyRef} />
        <p role="status" data-testid="work-file-marked" className="sr-only">{notes.says}</p>
        <p id={keysId} hidden>{t('keys')}</p>
      </article>
      {/* The conversation goes under the card in a fade, never through the middle of a letter. */}
      {isInTalk ? <div aria-hidden className="-mx-4 -mb-14 h-14 flex-none bg-linear-to-b from-[color:var(--color-elevated)] from-40% to-transparent" /> : null}
    </div>
  );
}
