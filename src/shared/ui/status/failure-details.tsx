import { cn } from '@/shared/lib/cn';

import { Disclosure } from '../controls/disclosure';

/**
 * The machine's own words under a failure's sentence, whole and closed until pressed; nothing when
 * there are none. Catalogue sentences send the reader to it by name ("open Details"), so every caller
 * passes `agentTalk.trouble.details` as the label.
 */
export function FailureDetails({ label, raw, className }: { label: string; raw: string | null | undefined; className?: string }) {
  if (!raw?.trim()) return null;
  return (
    <div data-testid="failure-details" className={cn('min-w-0 text-[color:var(--color-text-tertiary)]', className)}>
      <Disclosure summary={label}>
        <pre className="mt-1 whitespace-pre-wrap font-mono text-caption leading-caption [overflow-wrap:anywhere]">{raw}</pre>
      </Disclosure>
    </div>
  );
}
