import { useState } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { Ability, AbilityId } from '../model/abilities';
import { AbilityRows } from './AbilityRows';
import { AbilityShape } from './AbilityShape';

/** Two corners make a line and one a point, so fewer than this stand as rows alone. */
const FEWEST_CORNERS = 3;

const HALVES = 'mt-4 grid items-center gap-x-14 gap-y-8 @min-[1200px]/page:grid-cols-2';
const HEADING = 'text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const QUIET = 'mt-2 text-body leading-body text-[color:var(--color-text-tertiary)]';

/** `null` while the year is read: the heading alone, since how many there are is not known. */
export function Abilities({ abilities, isArriving = false }: { abilities: readonly Ability[] | null; isArriving?: boolean }) {
  const part = isArriving ? 'motion-year-part' : undefined;
  const t = useTranslations('myConstellation');
  const format = useFormatter();
  const [marked, setMarked] = useState<AbilityId | null>(null);
  // Under ten a whole number would hide most of a gain; under one it could read as none.
  const figure = (value: number) => format.number(value, value < 1 ? { maximumSignificantDigits: 1 } : { maximumFractionDigits: value < 10 ? 1 : 0 });
  const figureOf = (id: AbilityId, value: number) =>
    id === 'longRuns' && value < 1 ? t('units.longRunsMinutes', { value: Math.max(1, Math.round(value * 60)) }) : t(`units.${id}`, { value: figure(value) });
  const timesOf = ({ ratio }: Ability) => (figure(ratio) === figure(1) ? t('abilities.sameAsFirst') : t('abilities.times', { ratio: figure(ratio) }));
  const shared = { marked, onMark: setMarked, timesOf };
  return (
    <section aria-labelledby="my-abilities" data-testid="abilities">
      <h2 id="my-abilities" className={HEADING}>{t('abilities.heading')}</h2>
      {abilities === null ? null : abilities.length === 0 ? (
        <p data-testid="abilities-not-yet" className={cn(QUIET, part)}>{t('abilities.notYet')}</p>
      ) : (
        <>
          {abilities.length >= FEWEST_CORNERS ? <p className={cn(QUIET, part)}>{t('abilities.shapeSays')}</p> : null}
          <div className={HALVES}>
            {abilities.length >= FEWEST_CORNERS ? <AbilityShape abilities={abilities} {...shared} isArriving={isArriving} /> : null}
            <div className={part}><AbilityRows abilities={abilities} {...shared} figureOf={figureOf} /></div>
          </div>
        </>
      )}
    </section>
  );
}
