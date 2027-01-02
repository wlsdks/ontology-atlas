import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { CLAUDE_MODELS } from '@/features/agent-talk';
import { rulesOfValue, useRulesOptions, usualRulesOf, valueOfRules } from '@/features/rule-versions';
import type { SavedRules } from '@/shared/contract/new-tasks';
import { Select } from '@/shared/ui/fields/select';
import { menuRule } from '@/shared/ui/surfaces/menu-surface';

import type { WorktreeForm } from '../use-worktree-form';

/** The model of the person's own settings, which Atlas does not name to Claude Code. */
const OWN_MODEL = '';
/** What the choices are drawn from while the versions cannot be read. */
export const UNREAD_RULES: SavedRules = { versions: [], next: 1, folder: { kind: 'nothing' }, canBeUsedHere: true };
const NOT_READ = 'not-read';

/** Which model this task runs on, and which rules it reads: the usual ones of that model until others are picked. */
export function ModelAndRules({ form: { box, edit }, saved }: { form: WorktreeForm; saved: SavedRules }) {
  const t = useTranslations('ruleVersions');
  const lineId = useId();
  const optionsOf = useRulesOptions();
  const usual = usualRulesOf(saved, box.model);
  const lost = saved === UNREAD_RULES && box.rules?.kind !== 'folder' ? { value: NOT_READ, label: box.rules ? t('rules', { number: box.rules.number }) : t('damaged'), description: box.rules ? t('damaged') : undefined, disabled: true } : null;
  const missesUsual = box.model === null && box.rules === null && saved.versions.some(({ usualOf }) => usualOf.length > 0);
  return (
    <>
      <div role="separator" className={menuRule('app')} />
      <div className="grid grid-cols-2 gap-2 px-1.5 pt-1.5">
        <Select
          size="md"
          data-testid="new-worktree-model"
          ariaLabel={t('model')}
          value={box.model ?? OWN_MODEL}
          options={[{ value: OWN_MODEL, label: t('ownModel') }, ...CLAUDE_MODELS.map(({ id, name }) => ({ value: id, label: name }))]}
          onChange={(model) => edit({ model: model === OWN_MODEL ? null : model, rules: null })}
        />
        <Select
          size="md"
          data-testid="new-worktree-rules"
          ariaLabel={t('rulesOf')}
          ariaDescribedby={lineId}
          value={lost?.value ?? valueOfRules(box.rules ?? usual)}
          options={[...(lost ? [lost] : []), ...optionsOf(saved, usual)]}
          onChange={(value) => edit({ rules: rulesOfValue(value) })}
        />
      </div>
      <p id={lineId} data-testid="new-worktree-rules-note" className="break-keep px-2.5 pb-1.5 pt-2 text-label leading-label text-[color:var(--color-text-tertiary)]">{t(missesUsual ? 'pickModel' : 'guards')}</p>
    </>
  );
}
