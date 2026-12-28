import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { ShowFile, TicketOpenOutput } from '@/shared/contract/tickets';
import { fileManager } from '@/shared/lib/desktop-shell/file-manager';
import { showTicketFile } from '@/shared/lib/tickets/tauri-tickets';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { Button } from '@/shared/ui';

import { OpenedHead } from './OpenedHead';

type Read = Extract<TicketOpenOutput, { kind: 'damaged' | 'newer' }>;

/** A ticket whose file cannot be shown as one: the file as it stands, and the ways to it. */
export function Unreadable({ number, read, root, onReadAgain }: { number: string; read: Read; root: string; onReadAgain: () => void }) {
  const t = useTranslations('tickets.unreadable');
  const [hasFailed, setFailed] = useState(false);
  const show = (how: ShowFile) => void showTicketFile(root, number, how).then((shown) => setFailed(!shown));
  return (
    <>
      <OpenedHead title={t('title', { ticket: number })} lede={t(read.kind)} action={read.kind === 'damaged' ? <Button size="sm" variant="outline" data-testid="ticket-read-again" onClick={onReadAgain}>{t('again')}</Button> : null} />
      <section data-testid="ticket-unreadable" className="mt-4.5 rounded-panel bg-[color:var(--color-frame)] px-6 pb-6 pt-4.5 shadow-[inset_0_1px_0_var(--color-overlay-3)]">
        <div className="flex items-center gap-2">
          <span title={read.path} className="min-w-0 flex-1 truncate font-mono text-code leading-code text-[color:var(--color-text-secondary)]">{displayFolderPath(read.path)}</span>
          <Button size="xs" variant="ghost" onClick={() => show('in-folder')} className="text-[color:var(--color-text-secondary)]">{t('inFolder', { fileManager: fileManager() })}</Button>
          <Button size="xs" variant="fill" onClick={() => show('as-text')}>{t('open')}</Button>
        </div>
        {hasFailed ? <p role="alert" className="mt-2 text-body leading-body text-[color:var(--color-danger-text)]">{t('notShown')}</p> : null}
        {read.kind === 'damaged' ? (
          <>
            <pre tabIndex={0} aria-label={t('text')} className="atlas-scroll-quiet mt-3.5 max-h-[60cqh] min-h-40 overflow-auto whitespace-pre-wrap break-words rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] px-4 py-3 font-mono text-code leading-code text-[color:var(--color-text-secondary)] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]">{read.text}</pre>
            {read.isCut ? <p className="mt-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('cut')}</p> : null}
          </>
        ) : null}
      </section>
    </>
  );
}
