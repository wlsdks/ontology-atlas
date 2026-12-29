import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { CLAUDE_MODELS } from '@/features/agent-talk';
import type { UsualRules } from '@/shared/contract/new-tasks';
import { cn } from '@/shared/lib/cn';
import { takeRulesFor } from '@/shared/lib/started-work/saved-rules';
import { Button } from '@/shared/ui';

import { RAISED_CLASS } from '../work-classes';

/** Once, after the first task on a version that is not its model's usual one. Neither answer is the better one, so both look alike. */
export function KeepRulesAsk({ project, model, version }: { project: string; model: string; version: number }) {
  const t = useTranslations('ruleVersions');
  const [isTaking, setIsTaking] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const name = CLAUDE_MODELS.find(({ id }) => id === model)?.name ?? model;
  const answer = async (kind: Exclude<UsualRules['kind'], 'folder'>) => {
    setIsTaking(true);
    setHasFailed(!(await takeRulesFor(project, model, { kind, number: version })));
    setIsTaking(false);
  };
  const id = 'work-keep-rules-ask';
  return (
    <section aria-labelledby={id} data-testid="work-keep-rules" className={cn('flex-none rounded-panel px-4 pb-3.5 pt-3', RAISED_CLASS)}>
      <p id={id} className="break-keep text-body leading-body text-[color:var(--color-text-primary)]">{t('keepAsk', { model: name, number: version })}</p>
      {hasFailed ? <p role="alert" className="mt-1 break-keep text-body leading-body text-[color:var(--color-danger-text)]">{t('notSet')}</p> : null}
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Button size="xs" variant="fill" className="tabular-nums" data-testid="work-keep-rules-yes" disabled={isTaking} onClick={() => void answer('version')}>{t('keepYes', { number: version })}</Button>
        <Button size="xs" variant="fill" data-testid="work-keep-rules-no" disabled={isTaking} onClick={() => void answer('not-this-one')}>{t('keepNo')}</Button>
      </div>
    </section>
  );
}
