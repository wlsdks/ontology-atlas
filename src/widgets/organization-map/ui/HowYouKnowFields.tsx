import { useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { basisChoices } from '@/shared/lib/organization/hand-statement';
import type { HandBasis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { RadioDot, radioRowClass } from '@/shared/ui/fields/radio-row';

import { TypeGlyphSvg } from './TypeGlyphSvg';

/** A role of the folder a person can have been told by. */
export interface HandRole {
  slug: string;
  title: string;
}

const HAND_LIST_ROW = cn(controlClass({ shape: 'row', size: 'sm', hoverSurface: 'lift' }), 'min-w-0 gap-2 rounded-chip px-2 text-left');
const HAND_LIST_ROW_CHECKED = 'bg-[color:var(--color-indigo-a16)] text-[color:var(--color-text-primary)]';
export const HAND_LEGEND = 'text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]';

/**
 * "How you know", as every form that states something by hand asks it: I was told (then by which
 * of the folder's roles, searched and chosen from a list) or I saw it; never "written". With no
 * role in the folder only "I saw it" is offered, as text. `beside` sits next to the role list while
 * "told" is chosen (the Map's relation form puts its date there). Test ids start with `testId`.
 */
export function HowYouKnowFields({
  roles,
  basis,
  by,
  onBasis,
  onBy,
  basisAlert,
  byAlert,
  beside,
  testId,
}: {
  roles: readonly HandRole[];
  basis: HandBasis | null;
  by: string | null;
  onBasis: (basis: HandBasis) => void;
  onBy: (slug: string) => void;
  /** A refusal about the basis, shown under it. */
  basisAlert?: ReactNode;
  /** A refusal about the speaker, shown under the role list. */
  byAlert?: ReactNode;
  beside?: ReactNode;
  testId: string;
}) {
  const t = useTranslations('organization');
  const choices = basisChoices(roles.length);
  const [query, setQuery] = useState('');
  const shownRoles = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? roles.filter((role) => role.title.toLowerCase().includes(needle)) : roles;
  }, [query, roles]);
  const basisGroup = useRovingRadioGroup<HandBasis | null>({ value: basis, values: choices, onChange: (next) => next && onBasis(next) });
  const roleGroup = useRovingRadioGroup({
    value: by ?? '',
    values: shownRoles.map((role) => role.slug),
    onChange: onBy,
  });

  return (
    <>
      <section className="flex flex-col gap-2" aria-label={t('map.hand.howYouKnow')}>
        <h3 className={HAND_LEGEND}>{t('map.hand.howYouKnow')}</h3>
        {choices.length > 1 ? (
          <div {...basisGroup.groupProps} aria-label={t('map.hand.howYouKnow')} data-testid={`${testId}-basis`} className="grid auto-cols-fr grid-flow-col gap-1.5">
            {choices.map((choice, index) => (
              <button key={choice} type="button" {...basisGroup.itemProps(index)} data-testid={`${testId}-basis-${choice}`} className={radioRowClass(basis === choice, 'px-3 py-2')}>
                <span className="min-w-0 flex-1 text-body leading-body">{choice === 'said' ? t('map.hand.told') : t('map.hand.saw')}</span>
                <RadioDot checked={basis === choice} />
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <p data-testid={`${testId}-basis-only`} className="text-body leading-body text-[color:var(--color-text-primary)]">{t('map.hand.saw')}</p>
            <p data-testid={`${testId}-no-roles`} className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('map.hand.noRoles')}</p>
          </div>
        )}
        {basisAlert}
      </section>

      {basis === 'said' ? (
        <div className={cn('grid gap-4', beside && 'grid-cols-[minmax(0,1fr)_auto]')}>
          <section className="flex min-w-0 flex-col gap-2" aria-label={t('map.hand.byWhom')}>
            <h3 className={HAND_LEGEND}>{t('map.hand.byWhom')}</h3>
            <Input
              size="sm"
              aria-label={t('map.hand.searchRoles')}
              placeholder={t('map.hand.searchRoles')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              data-testid={`${testId}-role-search`}
              className="w-full"
            />
            {shownRoles.length > 0 ? (
              <div {...roleGroup.groupProps} aria-label={t('map.hand.byWhom')} className="atlas-scroll-quiet -mx-2 flex max-h-40 flex-col overflow-y-auto">
                {shownRoles.map((role, index) => (
                  <button
                    key={role.slug}
                    type="button"
                    {...roleGroup.itemProps(index)}
                    data-testid={`${testId}-role`}
                    data-slug={role.slug}
                    className={cn(HAND_LIST_ROW, by === role.slug && HAND_LIST_ROW_CHECKED)}
                  >
                    <TypeGlyphSvg type="role" size={12} className="flex-none text-[color:var(--color-text-tertiary)]" />
                    <span className="min-w-0 flex-1 truncate text-body leading-body">{role.title}</span>
                    <RadioDot checked={by === role.slug} />
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('map.hand.noRoleMatch')}</p>
            )}
            {byAlert}
          </section>
          {beside}
        </div>
      ) : null}
    </>
  );
}
