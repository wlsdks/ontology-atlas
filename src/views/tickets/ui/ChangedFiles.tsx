import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { TicketFile } from '@/shared/contract/tickets';
import type { BlockScale } from '@/shared/ui/paper-ticket/block-scale';
import { FileBlocks } from '@/shared/ui/paper-ticket/file-blocks';

export const linesOf = ({ lines }: TicketFile) => (lines ? lines.added + lines.removed : 0);
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** The changed files of one place as blocks, and beside them the one that changed most by its name. `lead` stands before it. */
export function ChangedFiles({ name, files, scale, isLoud = false, lead }: { name: string; files: readonly TicketFile[]; scale: BlockScale; isLoud?: boolean; lead?: ReactNode }) {
  const t = useTranslations('tickets');
  const format = useFormatter();
  const [first] = files;
  const fileName = () => <span className="min-w-0 truncate font-mono text-code leading-body-lg">{nameOf(first!.path)}</span>;
  return (
    <div className="grid @min-[720px]/ticket:grid-cols-[minmax(0,1fr)_var(--ticket-names)] items-start gap-x-5 py-0.75">
      <FileBlocks
        label={t('filesOf', { place: name })}
        scale={scale}
        isLoud={isLoud}
        files={files.map((file) => ({
          path: file.path,
          lines: linesOf(file),
          says: (
            <>
              <span className="block break-all">{file.path}</span>
              <span className="tabular-nums">{file.lines ? t('lines', { added: format.number(file.lines.added), removed: format.number(file.lines.removed) }) : t('linesNotCounted')}{file.isCommitted ? '' : `, ${t('notCommitted')}`}</span>
            </>
          ),
        }))}
      />
      <span className="flex min-w-0 whitespace-pre text-body leading-body-lg text-[color:var(--color-text-tertiary)]">
        {lead}
        {files.length > 1 ? t.rich('moreFiles', { name: fileName, more: files.length - 1, total: files.length }) : fileName()}
      </span>
    </div>
  );
}
