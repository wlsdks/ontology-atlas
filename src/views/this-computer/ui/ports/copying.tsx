import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import { PORT_FACE } from './row-parts';

/** One for the whole view, so that only the last copy says so. */
export interface Copier {
  copied: string | null;
  copy: (text: string) => void;
}

export function useCopier(): Copier {
  const { state, copy } = useCopyFeedback();
  const [text, setText] = useState('');
  return {
    copied: state === 'copied' ? text : null,
    copy: (next) => {
      setText(next);
      void copy(next);
    },
  };
}

/** A port to take along: a press copies its number. */
export function NumberChip({ port, copier, className }: { port: number; copier: Copier; className?: string }) {
  const t = useTranslations('thisComputer.ports');
  const text = String(port);
  const Icon = copier.copied === text ? Check : Copy;
  return (
    <Button size="sm" variant="fill" data-testid="ports-chip" data-port={port} aria-label={`${t('copy')} ${text}`} onClick={() => copier.copy(text)} className={cn('relative min-w-21.5', className)}>
      <span className={PORT_FACE}>{text}</span>
      <Icon aria-hidden className="size-3.5 text-[color:var(--color-text-secondary)]" />
    </Button>
  );
}

/** `label` says what is copied to who hears the page. */
export function CopyButton({ text, copier, variant = 'fill', label }: { text: string; copier: Copier; variant?: 'fill' | 'primary'; label?: string }) {
  const t = useTranslations('thisComputer.ports');
  const isCopied = copier.copied === text;
  return (
    <Button size="sm" variant={variant} data-testid="ports-copy" aria-label={`${label ?? t('copy')} ${text}`} onClick={() => copier.copy(text)} className="min-w-19">
      <span className="grid place-items-center">
        <span className={cn('col-start-1 row-start-1', isCopied && 'invisible')}>{label ?? t('copy')}</span>
        {isCopied ? <Check aria-hidden className="col-start-1 row-start-1 size-4" /> : null}
      </span>
    </Button>
  );
}
