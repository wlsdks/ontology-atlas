import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { FolderRules, SavedRules, WhyRulesNotRead } from '@/shared/contract/new-tasks';
import { saveRules } from '@/shared/lib/started-work/saved-rules';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

const WHY_KEY = { 'leads-outside': 'leadsOutside', 'names-a-secret': 'namesASecret', 'too-large': 'tooLarge', unreadable: 'unreadable' } as const satisfies Record<WhyRulesNotRead, string>;

/** At the right end of Context's title: saves what the folder's rules are now, or says which version they are the same as. */
export function SaveRules({ project, rules }: { project: string; rules: SavedRules }) {
  const t = useTranslations('ruleVersions');
  const [isSaving, setIsSaving] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const { folder, next } = rules;
  if (folder.kind === 'nothing') return null;
  const save = async () => {
    setIsSaving(true);
    setHasFailed((await saveRules(project)) === null);
    setIsSaving(false);
  };
  if (folder.kind === 'same-as') {
    return <p role="status" data-testid="harness-rules-same" className="flex h-8 flex-none items-center text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{t('same', { number: folder.number })}</p>;
  }
  return (
    <>
      <Button variant="outline" size="sm" data-testid="harness-rules-save" className="flex-none tabular-nums" busy={isSaving} onClick={() => void save()}>{t('save', { number: next })}</Button>
      {hasFailed && !isSaving ? (
        <p role="alert" data-testid="harness-rules-not-saved" className="order-last col-span-2 flex items-start gap-2 pt-1 text-body leading-body text-[color:var(--color-text-primary)]">
          <TriangleAlert size={ICON_SIZE.lg} aria-hidden className="mt-0.5 flex-none text-[color:var(--color-danger-text)]" />
          <span className="min-w-0 wrap-anywhere"><WhyNotSaved folder={folder} /></span>
        </p>
      ) : null}
    </>
  );
}

function WhyNotSaved({ folder }: { folder: FolderRules }) {
  const t = useTranslations('ruleVersions');
  if (folder.kind !== 'not-readable') return t('saveFailed');
  const { file, line, why } = folder;
  return t(`notReadable.${WHY_KEY[why]}`, { place: line === null ? file : t('placeWithLine', { file, line }) });
}
