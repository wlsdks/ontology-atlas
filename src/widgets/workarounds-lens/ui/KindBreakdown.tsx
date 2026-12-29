import { useTranslations } from 'use-intl';

import type { WorkaroundKind } from '../model/lens-model';

const KIND_INK: Readonly<Record<WorkaroundKind, string>> = {
  lint: 'bg-[color:var(--map-panel-power-on)]',
  errors: 'bg-[color:var(--map-panel-text-tertiary)]',
  timing: 'bg-[color:var(--map-panel-power-off)]',
};

// eslint-disable-next-line no-restricted-syntax -- an 8px swatch at the ramp's smallest step (4px) is a dot, and the key's marks are squares
const SHARE_CORNER = 'rounded-[2px]';

/** One line a reader may have met in their own code. Code, so no language translates it. */
const KIND_EXAMPLE: Readonly<Record<WorkaroundKind, string>> = {
  lint: '// eslint-disable-next-line',
  errors: '.catch(() => null)',
  timing: 'requestAnimationFrame(focus)',
};

/** What kinds of code were counted: their shares as one bar, then each with its count and an example. */
export function KindBreakdown({ totals }: { totals: readonly { kind: WorkaroundKind; count: number }[] }) {
  const t = useTranslations('topology.workarounds');
  return (
    <>
      <div aria-hidden className="flex h-2 gap-0.5">
        {totals.map(({ kind, count }) => (
          <span key={kind} data-testid="workarounds-kind-share" className={`min-w-0.5 ${SHARE_CORNER} ${KIND_INK[kind]}`} style={{ flex: `${count} 1 0` }} />
        ))}
      </div>
      <ul className="flex flex-col gap-2 pt-1">
        {totals.map(({ kind, count }) => (
          <li key={kind} data-testid="workarounds-kind" data-kind={kind} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-2">
            <span aria-hidden className={`size-2 ${SHARE_CORNER} ${KIND_INK[kind]}`} />
            <span className="text-body text-[color:var(--map-panel-text-primary)]">{t(`kind.${kind}`)}</span>
            <span className="font-mono text-label tabular-nums text-[color:var(--map-panel-text-secondary)]">{t('codeCount', { count })}</span>
            <code className="col-start-2 truncate font-mono text-caption text-[color:var(--map-panel-text-tertiary)] [font-variant-ligatures:none]">{KIND_EXAMPLE[kind]}</code>
          </li>
        ))}
      </ul>
    </>
  );
}
