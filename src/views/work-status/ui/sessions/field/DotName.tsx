import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { readFieldNames } from '@/shared/lib/work-status/tauri-work-status-field';

import { fitPath } from '../fit-words';
import { pointOf, type FieldGeometry } from './field-geometry';

/** The names of the grey dot under the pointer, asked for then and kept no longer than it is there. */
export function DotName({ root, geometry, dot, width }: { root: string; geometry: FieldGeometry; dot: number; width: number }) {
  const t = useTranslations('workStatus.field');
  const [names, setNames] = useState<readonly string[]>([]);
  const { generation } = geometry;
  useEffect(() => {
    let isHere = true;
    void readFieldNames(root, generation, dot).then(reply => {
      // A dot whose names did not come stays unnamed; the app log holds why.
      if (isHere && reply.kind === 'ok' && reply.value) setNames(reply.value);
    });
    return () => {
      isHere = false;
    };
  }, [root, generation, dot]);
  if (names.length === 0) return null;
  const { x, y } = pointOf(geometry, dot);
  const isRight = x > width / 2;
  return (
    <span
      role="tooltip"
      data-testid="field-dot-name"
      className="motion-swap-in absolute flex h-6 max-w-100 items-center gap-2 whitespace-nowrap rounded-chip border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] px-2 font-mono text-label leading-label text-[color:var(--color-text-primary)]"
      style={{ top: y < 34 ? y + 10 : y - 34, ...(isRight ? { right: width - x - 8 } : { left: x - 8 }) }}
    >
      {fitPath(names[0]!, 46)}
      {names.length > 1 ? <span className="font-sans text-[color:var(--color-text-tertiary)]">{t('moreFiles', { count: names.length - 1 })}</span> : null}
    </span>
  );
}
