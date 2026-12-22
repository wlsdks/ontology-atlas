import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { Disclosure } from '../controls/disclosure';

/**
 * The machine's own words under a failure's sentence, whole and closed until pressed; nothing when
 * there are none. Catalogue sentences name it by this label ("open Details").
 */
export function FailureDetails({ raw, className }: { raw: string | null | undefined; className?: string }) {
  const t = useTranslations('acpChat.trouble');
  if (!raw?.trim()) return null;
  return (
    <div data-testid="failure-details" className={cn('min-w-0 text-[color:var(--color-text-tertiary)]', className)}>
      <Disclosure summary={t('details')}>
        <pre className="mt-1 whitespace-pre-wrap font-mono text-caption leading-caption [overflow-wrap:anywhere]">{raw}</pre>
      </Disclosure>
    </div>
  );
}
