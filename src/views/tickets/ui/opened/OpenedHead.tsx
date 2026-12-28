import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { PAGE_TITLE } from '@/shared/ui/tokens/page-frame';

/** The title of what is open, the words it was asked in, and its one press. */
export function OpenedHead({ title, asked, whose, lede, action }: { title: string; asked?: string; whose?: string; lede?: string; action?: ReactNode }) {
  const t = useTranslations('tickets');
  const isTitleAlone = !asked || asked.trim() === title.trim();
  return (
    <header className="flex items-start justify-between gap-6">
      <div className="min-w-0">
        <h2 className={cn(PAGE_TITLE, 'break-words font-[var(--font-weight-emphasis)]')}>{title}</h2>
        {isTitleAlone ? null : (
          <p className="mt-1.5 max-w-[56.25rem] whitespace-pre-line break-words text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
            {t('quote', { words: asked })}
            <span className="ml-2.5 inline-block whitespace-nowrap text-body text-[color:var(--color-text-quaternary)]">{whose}</span>
          </p>
        )}
        {lede ? <p className="mt-1.5 max-w-[56.25rem] break-words text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{lede}</p> : null}
      </div>
      {action ? <div className="flex flex-none gap-2">{action}</div> : null}
    </header>
  );
}
