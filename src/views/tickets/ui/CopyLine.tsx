import { useState } from 'react';
import { Copy } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { copyText } from '@/shared/lib/clipboard/copy-text';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

/** Words to say to an agent, or a command for a terminal, with the press that copies them. */
export function CopyLine({ text, isCommand = false, isLead = false, className }: { text: string; isCommand?: boolean; isLead?: boolean; className?: string }) {
  const t = useTranslations('tickets.copy');
  const [came, setCame] = useState<'copied' | 'failed' | null>(null);
  return (
    <div className={cn('flex items-center justify-between gap-3 rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] py-1.25 pl-3.5 pr-1.5', className)}>
      <span className={cn('min-w-0 break-words text-[color:var(--color-text-secondary)]', isCommand ? 'font-mono text-code leading-code' : 'text-body-lg leading-body-lg')}>{text}</span>
      <Button variant={isLead ? 'primary' : 'fill'} size={isLead ? 'sm' : 'xs'} data-testid="ticket-copy" onClick={() => void copyText(text).then((copied) => setCame(copied ? 'copied' : 'failed'))} onBlur={() => setCame(null)}>
        <Copy aria-hidden size={14} />
        <span aria-live="polite">{t(came ?? 'copy')}</span>
      </Button>
    </div>
  );
}
