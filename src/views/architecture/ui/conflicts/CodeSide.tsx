import { useId, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { lineReaderOf, runsOfPieces, type CodeInk } from '@/shared/lib/code-ink/code-ink';
import { Button, CloseButton, Dialog, DialogBody } from '@/shared/ui';
import { CodeLineText } from '@/shared/ui/authored-text/code-line-text';
import { BRANCH_INK } from '@/widgets/git-repository';

import { PREVIEW_LINES } from '../../lib/improve-format';
import type { Hue } from './branch-rows';
import { changedWords } from './changed-words';
import { clipLine } from './conflict-text';

const SYNTAX: Record<CodeInk, string> = {
  comment: 'text-[color:var(--color-text-tertiary)]',
  string: 'text-[color:var(--color-code-string)]',
  keyword: 'text-[color:var(--color-code-keyword)]',
  number: 'text-[color:var(--color-code-number)]',
};

/** One side's lines of a place, numbered, with the words it changed on a ground of its branch's ink. */
function CodeLines({ path, lines, before, start, hue, label }: { path: string; lines: readonly string[]; before: readonly string[]; start: number | null; hue: Hue | null; label: string }) {
  const read = useMemo(() => {
    const reader = lineReaderOf(path);
    return changedWords(lines.map(clipLine), before.map(clipLine)).map((pieces) => {
      const text = pieces.map((piece) => piece.text).join('');
      return runsOfPieces(reader ? reader(text) : [{ text, ink: null }], pieces);
    });
  }, [path, lines, before]);
  return (
    <div role="group" aria-label={label} className="bg-[color:var(--color-overlay-2)] font-mono text-body leading-[var(--git-code-line-h)] text-[color:var(--color-text-primary)] [font-variant-ligatures:none] [tab-size:2]">
      {read.map((pieces, index) => (
        <div key={index} className="flex pr-4">
          <span aria-hidden className="w-11 shrink-0 pr-3.5 text-right tabular-nums text-[color:var(--color-text-quaternary)] select-none">
            {start === null ? null : start + index}
          </span>
          <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {pieces.map(({ piece, runs }, at) =>
              piece.isChanged && hue !== null ? (
                <mark key={at} className={cn('rounded-micro bg-current/26 box-decoration-clone py-px', BRANCH_INK[hue])}>
                  <span className="text-[color:var(--color-text-primary)]">
                    <CodeLineText line={piece.text} />
                  </span>
                </mark>
              ) : (
                runs.map((run, part) => (
                  <span key={`${at}-${part}`} className={run.ink === null ? undefined : SYNTAX[run.ink]}>
                    <CodeLineText line={run.text} />
                  </span>
                ))
              ),
            )}
            {pieces.every(({ piece }) => piece.text === '') ? <br /> : null}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * One side's lines at one place: at most `PREVIEW_LINES`, and past that Show all, which opens every line the
 * read kept in a dialog with its own scroll. `more` counts the lines it did not keep.
 */
export function CodeSide({ label, path, lines, more, before = [], start = null, hue = null }: {
  label: string;
  path: string;
  lines: readonly string[];
  more: number;
  /** The text before both sides, which tells the changed words apart. */
  before?: readonly string[];
  start?: number | null;
  hue?: Hue | null;
}) {
  const t = useTranslations('harness');
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const total = lines.length + more;
  const shown = Math.min(lines.length, PREVIEW_LINES);
  const firstLines = useMemo(() => lines.slice(0, PREVIEW_LINES), [lines]);
  const code = { path, before, start, hue, label };
  return (
    <div className="flex min-w-0 flex-col">
      {lines.length > 0 ? <CodeLines {...code} lines={firstLines} /> : null}
      {total === 0 || shown < total ? (
        <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 pt-1 pl-11 text-label tabular-nums text-[color:var(--color-text-tertiary)]">
          <span>{total === 0 ? t('preview.allLines', { total }) : t('preview.firstLines', { shown, total })}</span>
          {lines.length > PREVIEW_LINES ? (
            <Button variant="ghost" size="sm" data-testid="harness-conflicts-show-all" onClick={() => setOpen(true)}>
              {t('preview.showAll')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {lines.length > PREVIEW_LINES ? (
        <Dialog open={open} onClose={() => setOpen(false)} size="lg" labelledBy={titleId} testId="harness-conflicts-excerpt-dialog">
          <div className="flex items-start justify-between gap-3 pb-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <h2 id={titleId} className="min-w-0 break-all font-mono text-body text-[color:var(--color-text-primary)]">{path}</h2>
              <p className="text-label text-[color:var(--color-text-tertiary)]">
                {label}
                {more > 0 ? ` · ${t('preview.firstLines', { shown: lines.length, total })}` : ''}
              </p>
            </div>
            <CloseButton label={t('close')} onClick={() => setOpen(false)} />
          </div>
          <DialogBody>{open ? <CodeLines {...code} lines={lines} /> : null}</DialogBody>
        </Dialog>
      ) : null}
    </div>
  );
}
