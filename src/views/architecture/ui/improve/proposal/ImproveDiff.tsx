import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';

import { Button, CloseButton, Dialog, DialogBody } from '@/shared/ui';

import { PREVIEW_LINES } from '../../../lib/improve-format';

export interface ImproveDiffFile {
  name: string;
  lines: string[];
  testId: string;
}

const LINES_CLASS =
  'whitespace-pre-wrap rounded-chip bg-[color:var(--color-success-a12)] py-1.5 [overflow-wrap:anywhere] font-mono text-label text-[color:var(--color-text-primary)]';

/** Added lines, each marked `+` on the success tint; code wraps instead of scrolling sideways. */
function AddedLines({ lines, label, testId }: { lines: string[]; label: string; testId?: string }) {
  return (
    <pre aria-label={label} data-testid={testId} className={LINES_CLASS}>
      {lines.map((line, index) => (
        <span key={index} className="flex gap-2 px-3">
          <span aria-hidden className="select-none text-[color:var(--color-text-tertiary)]">+</span>
          <span className="min-w-0">{line === '' ? ' ' : line}</span>
        </span>
      ))}
    </pre>
  );
}

/**
 * One file's added lines: at most `PREVIEW_LINES`, and Show all past that, which opens the whole
 * text in a dialog with its own single scroll. Escape hands focus back to Show all.
 */
function DiffFile({ file }: { file: ImproveDiffFile }) {
  const th = useTranslations('harness');
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const total = file.lines.length;
  const cut = total > PREVIEW_LINES;
  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-3 pb-1">
        <span className="min-w-0 break-all font-mono text-label text-[color:var(--color-text-secondary)]">{file.name}</span>
        <span className="flex flex-none items-center gap-2 text-label tabular-nums text-[color:var(--color-text-tertiary)]">
          {cut ? th('preview.firstLines', { shown: PREVIEW_LINES, total }) : th('preview.allLines', { total })}
          {cut ? (
            <Button variant="ghost" size="sm" data-testid={`${file.testId}-show-all`} onClick={() => setOpen(true)}>
              {th('preview.showAll')}
            </Button>
          ) : null}
        </span>
      </div>
      <AddedLines lines={cut ? file.lines.slice(0, PREVIEW_LINES) : file.lines} label={file.name} testId={file.testId} />
      {cut ? (
        <Dialog open={open} onClose={() => setOpen(false)} size="lg" labelledBy={titleId} testId={`${file.testId}-dialog`}>
          <div className="flex items-center justify-between gap-3 pb-3">
            <h2 id={titleId} className="min-w-0 break-all font-mono text-body text-[color:var(--color-text-primary)]">{file.name}</h2>
            <CloseButton label={th('close')} onClick={() => setOpen(false)} />
          </div>
          <DialogBody>
            <AddedLines lines={file.lines} label={file.name} />
          </DialogBody>
        </Dialog>
      ) : null}
    </div>
  );
}

/** The change a Keep writes, file by file: each name over its added lines, with no frame of its own. */
export function ImproveDiff({ files }: { files: ImproveDiffFile[] }) {
  return (
    <div data-testid="harness-improve-diff" className="flex flex-col gap-3">
      {files.map((file) => (
        <DiffFile key={file.name} file={file} />
      ))}
    </div>
  );
}
