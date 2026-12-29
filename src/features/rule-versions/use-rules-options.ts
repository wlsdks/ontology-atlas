import { useTranslations } from 'use-intl';

import type { SavedRules } from '@/shared/contract/new-tasks';
import type { ChosenRules } from '@/shared/lib/started-work/started-work-link';
import { usualVersionOf } from '@/shared/lib/started-work/saved-rules';
import type { SelectOption } from '@/shared/ui/fields/select';

const FOLDER = 'folder';

export const valueOfRules = (rules: ChosenRules): string => (rules.kind === 'folder' ? FOLDER : String(rules.number));
export const rulesOfValue = (value: string): ChosenRules => (value === FOLDER ? { kind: 'folder' } : { kind: 'version', number: Number(value) });

/** What `model` reads where nobody picks. */
export function usualRulesOf(rules: SavedRules, model: string | null): ChosenRules {
  const usual = usualVersionOf(rules, model);
  return usual ? { kind: 'version', number: usual.number } : { kind: 'folder' };
}

/** Every version, the newest first, and the folder's own rules last. A damaged one stands there and cannot be picked. */
export function useRulesOptions(): (rules: SavedRules, usual?: ChosenRules) => SelectOption[] {
  const t = useTranslations('ruleVersions');
  return ({ versions }, usual) => {
    const marked = usual && valueOfRules(usual);
    return [
      ...versions.map(({ number, canBeRead }) => ({
        value: String(number),
        label: t('rules', { number }),
        disabled: !canBeRead,
        description: canBeRead ? (marked === String(number) ? t('usual') : undefined) : t('damaged'),
      })),
      { value: FOLDER, label: t('folder'), description: marked === FOLDER ? t('usualFolder') : undefined },
    ];
  };
}
