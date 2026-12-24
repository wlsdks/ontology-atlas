import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { markHidden } from '@/shared/lib/connectors/connector-hidden-character';

const LONG = 600;

/** A text a person decides on: every character of it, one that does not show as a mark, a long one in a box that scrolls. */
export function WholeText({ text, name, testId, className }: {
  text: string;
  /** What the text is the value of. */
  name?: string;
  testId?: string;
  className?: string;
}) {
  const t = useTranslations('connectors');
  const named = name === undefined ? '' : `${markHidden(name)}=`;
  const isLong = text.length > LONG;
  const code = (
    <code
      data-testid={testId}
      className={cn('min-w-0 whitespace-break-spaces break-all font-mono text-label leading-label', className)}
    >
      {isLong ? null : named}
      {markHidden(text)}
    </code>
  );
  if (!isLong) return code;
  const length = t('valueLength', { count: text.length });
  return (
    <span className="block min-w-0 flex-1">
      {named ? <code className="break-all font-mono text-label leading-label">{named}</code> : null}
      <span
        role="group"
        aria-label={length}
        tabIndex={0}
        className="block max-h-48 overflow-y-auto rounded-chip border border-[color:var(--color-border-soft)] px-2 py-1"
      >
        {code}
      </span>
      <span className="mt-1 block text-label leading-label text-[color:var(--color-text-quaternary)]">{length}</span>
    </span>
  );
}
