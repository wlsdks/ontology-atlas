import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';

import { controlClass } from '@/shared/ui/control-class';
import { CloseButton, Dialog, DialogBody } from '@/shared/ui';

/** What the app sent for a request the conversation shows as one line: a quiet link, read in a centred dialog. */
export function SentRequest({ text }: { text: string }) {
  const t = useTranslations('acpChat');
  const [open, setOpen] = useState(false);
  const titleId = useId();
  return (
    <>
      <button
        type="button"
        data-testid="acp-chat-request-full"
        onClick={() => setOpen(true)}
        className={controlClass({ shape: 'link', size: 'md', tone: 'muted', hoverInk: 'secondary', className: 'mt-1 self-end' })}
      >
        {t('sentRequest')}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} labelledBy={titleId} size="md" testId="acp-chat-request-dialog">
        <div className="flex max-h-[min(70vh,36rem)] flex-col">
          <div className="flex items-start gap-3">
            <h2 id={titleId} className="min-w-0 flex-1 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {t('sentRequest')}
            </h2>
            <CloseButton label={t('thoughts.close')} onClick={() => setOpen(false)} className="-mt-1 -mr-1 flex-none" />
          </div>
          <DialogBody className="mt-4 pr-1">
            <p className="whitespace-pre-wrap break-words font-mono text-caption leading-caption text-[color:var(--color-text-secondary)]">{text}</p>
          </DialogBody>
        </div>
      </Dialog>
    </>
  );
}
