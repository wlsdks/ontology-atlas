import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { ABILITY_IDS, type Ability, type AbilityId } from '../model/abilities';

const HEAD = 'pb-2 text-label leading-label font-normal text-[color:var(--color-text-tertiary)]';
const ROW = 'h-11 border-t border-[color:var(--color-divider)]';

/** The rows' places alone, while the year is read. */
export function StillRows() {
  return (
    <div aria-hidden className="pt-6">
      {ABILITY_IDS.map((id) => (
        <div key={id} className={cn(ROW, 'flex items-center')}>
          <span className="h-2 w-2/5 rounded-full bg-[color:var(--color-overlay-2)]" />
        </div>
      ))}
    </div>
  );
}

/** An ability a row: what is counted, the first record and the best. */
export function AbilityRows({ abilities, marked, onMark, figureOf, timesOf }: { abilities: readonly Ability[]; marked: AbilityId | null; onMark: (id: AbilityId | null) => void; figureOf: (id: AbilityId, value: number) => string; timesOf: (ability: Ability) => string }) {
  const t = useTranslations('myConstellation');
  return (
    <table data-testid="ability-rows" className="w-full border-collapse text-body leading-body">
      <thead>
        <tr>
          <th scope="col" className={cn(HEAD, 'text-left')}>
            <span className="sr-only">{t('columns.ability')}</span>
          </th>
          <th scope="col" className={cn(HEAD, 'text-left')}>
            <span className="sr-only">{t('columns.counted')}</span>
          </th>
          <th scope="col" className={cn(HEAD, 'text-right')}>{t('columns.first')}</th>
          <th scope="col" className={cn(HEAD, 'pr-3 text-right')}>{t('columns.best')}</th>
        </tr>
      </thead>
      <tbody>
        {abilities.map((ability) => (
          <tr
            key={ability.id}
            tabIndex={0}
            data-ability={ability.id}
            data-marked={marked === ability.id || undefined}
            onPointerEnter={() => onMark(ability.id)}
            onPointerLeave={() => onMark(null)}
            onFocus={() => onMark(ability.id)}
            onBlur={() => onMark(null)}
            className={cn(ROW, 'transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--color-indigo-accent)]', marked === ability.id && 'bg-[color:var(--color-overlay-1)]')}
          >
            <th scope="row" className="pr-4 pl-3 text-left whitespace-nowrap font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
              {t(`abilities.${ability.id}.name`)}
            </th>
            <td className="text-[color:var(--color-text-tertiary)]">{t(`abilities.${ability.id}.counted`)}</td>
            <td className="pl-4 text-right whitespace-nowrap tabular-nums text-[color:var(--color-text-tertiary)]">{figureOf(ability.id, ability.first)}</td>
            <td className="pr-3 pl-6 text-right whitespace-nowrap tabular-nums font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
              {figureOf(ability.id, ability.best)}
              <span className="sr-only">, {timesOf(ability)}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
