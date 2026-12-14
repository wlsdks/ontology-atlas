import { type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { InfoHint } from '@/shared/ui';

/** `above` for a hint at the page's end, where a panel below would open under the tab bar. */
type HintSide = 'below' | 'above';

/** Which edge of the hint the panel hangs from, as `InfoHint` names it. */
type HintAlign = 'left' | 'right';

/**
 * One explanation behind the shared `InfoHint`, the (?) the other Harness tabs use, so the page
 * itself keeps only facts. The panel opens on hover or focus and Escape puts it away. `named`
 * writes the explanation's title beside the hint, for a section whose whole content is the
 * explanation; `above` opens the panel upward, for a hint at the page's end.
 */
export function ImproveInfo({
  title,
  testId,
  align = 'left',
  side = 'below',
  named = false,
  children,
}: {
  title: string;
  testId: string;
  align?: HintAlign;
  side?: HintSide;
  named?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('harnessImprove');
  return (
    <span data-testid={testId} className="inline-flex items-center gap-1.5 align-middle">
      {named ? <span className="text-body text-[color:var(--color-text-secondary)]">{title}</span> : null}
      <InfoHint
        label={t('info.label', { topic: title })}
        align={align}
        panelClassName={side === 'above' ? 'top-auto bottom-full mt-0 mb-2' : undefined}
      >
        <div data-testid={`${testId}-panel`} className="flex flex-col gap-2 text-label text-[color:var(--color-text-secondary)]">
          <p className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</p>
          {children}
        </div>
      </InfoHint>
    </span>
  );
}
