import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button, CloseButton, Dialog, DialogBody } from '@/shared/ui';

import { PREVIEW_LINES } from '../../lib/improve-format';
import { clipLine } from './conflict-text';

const CODE =
  'whitespace-pre-wrap rounded-chip bg-[color:var(--color-overlay-1)] px-3 py-2 [overflow-wrap:anywhere] font-mono text-label text-[color:var(--color-text-primary)]';

function Lines({ lines, label, className }: { lines: readonly string[]; label: string; className?: string }) {
  return (
    <pre role="group" aria-label={label} className={cn(CODE, className)}>
      {lines.map((line, index) => (
        <span key={index} className="block">{line === '' ? ' ' : clipLine(line)}</span>
      ))}
    </pre>
  );
}

/**
 * One side's lines at one place: at most `PREVIEW_LINES`, and past that Show all, which opens every
 * line the read kept in a dialog with its own single scroll. `more` counts the lines it did not
 * keep. Escape hands focus back to Show all.
 */
export function ConflictExcerpt({ label, title, lines, more }: { label: string; title: string; lines: readonly string[]; more: number }) {
  const t = useTranslations('harness');
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const total = lines.length + more;
  const shown = Math.min(lines.length, PREVIEW_LINES);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="break-words text-label text-[color:var(--color-text-tertiary)]">{label}</p>
      {lines.length > 0 ? <Lines lines={lines.slice(0, PREVIEW_LINES)} label={label} /> : null}
      {total === 0 || shown < total ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-label tabular-nums text-[color:var(--color-text-tertiary)]">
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
              <h2 id={titleId} className="min-w-0 break-all font-mono text-body text-[color:var(--color-text-primary)]">{title}</h2>
              <p className="text-label text-[color:var(--color-text-tertiary)]">
                {label}
                {more > 0 ? ` · ${t('preview.firstLines', { shown: lines.length, total })}` : ''}
              </p>
            </div>
            <CloseButton label={t('close')} onClick={() => setOpen(false)} />
          </div>
          <DialogBody>{open ? <Lines lines={lines} label={label} /> : null}</DialogBody>
        </Dialog>
      ) : null}
    </div>
  );
}
