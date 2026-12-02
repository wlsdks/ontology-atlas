import { useId, useState } from 'react';
import type { Components } from 'react-markdown';
import { useTranslations } from 'use-intl';

import type { AcpEvent } from '@/features/acp-session';
import { controlClass } from '@/shared/ui/control-class';
import { CloseButton, Dialog, DialogBody } from '@/shared/ui';

import { TranscriptEntry } from './TranscriptEntry';

interface TurnThoughtsProps {
  events: readonly Extract<AcpEvent, { kind: 'thought' }>[];
  knownSlugs?: ReadonlySet<string>;
  onHoverSlug?: (slug: string | null) => void;
  markdownComponents: Components;
}

/** A finished turn's thinking in one place: a quiet count at its end, read in full in a centred dialog. */
export function TurnThoughts({ events, knownSlugs, onHoverSlug, markdownComponents }: TurnThoughtsProps) {
  const t = useTranslations('acpChat.thoughts');
  const [open, setOpen] = useState(false);
  const titleId = useId();
  return (
    <>
      <button
        type="button"
        data-testid="acp-chat-turn-thoughts"
        onClick={() => setOpen(true)}
        className={controlClass({ shape: 'link', size: 'md', tone: 'muted', hoverInk: 'secondary', className: 'self-start' })}
      >
        {t('open', { count: events.length })}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} labelledBy={titleId} size="md" testId="acp-chat-thoughts-dialog">
        <div className="flex items-start gap-3">
          <h2 id={titleId} className="min-w-0 flex-1 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {t('title')}
          </h2>
          <CloseButton label={t('close')} onClick={() => setOpen(false)} className="-mt-1 -mr-1 flex-none" />
        </div>
        <DialogBody className="mt-4">
          <div className="grid gap-3">
            {events.map((event) => (
              <TranscriptEntry
                key={event.id}
                event={event}
                knownSlugs={knownSlugs}
                onHoverSlug={onHoverSlug}
                markdownComponents={markdownComponents}
                live={false}
                awaiting={false}
                declined={false}
              />
            ))}
          </div>
        </DialogBody>
      </Dialog>
    </>
  );
}
