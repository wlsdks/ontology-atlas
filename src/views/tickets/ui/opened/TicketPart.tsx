import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';
import { TextPress } from '@/shared/ui/controls/text-press';

export const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
export const RULE = 'border-t border-[color:var(--color-border-soft)]';
export const Authored = ({ text }: { text: string }) => <AuthoredText text={text} codeClassName="font-mono text-body" />;

/** One of the parts that stand under the paper of an opened ticket. */
export function Part({ id, title, count, children }: { id: string; title: string; count?: number; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0">
      <h3 id={id} className="mb-2 text-title leading-title font-[var(--font-weight-emphasis)]">
        {title}
        {count ? <span className="ml-2 text-body font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span> : null}
      </h3>
      {children}
    </section>
  );
}

/** Past this many lines the rest wait for a press. */
export const LINES_AT_FIRST = 4;

/** The press for the lines past the first ones, where there are any. */
export function Rest({ of: { length }, isWhole, onPress, className = cn('pt-2.5', RULE) }: { of: readonly unknown[]; isWhole: boolean; onPress: () => void; className?: string }) {
  const t = useTranslations('tickets');
  const hidden = length - LINES_AT_FIRST;
  return hidden > 0 ? (
    <div className={className}>
      <TextPress aria-expanded={isWhole} onClick={onPress}>{isWhole ? t('whyLess') : t('whyMore', { count: hidden })}</TextPress>
    </div>
  ) : null;
}
