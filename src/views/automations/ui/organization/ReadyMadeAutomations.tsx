import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import type { ListedAutomation } from '@/shared/lib/automations/automation-listing';
import { addReadyMadeAutomation, AUTOMATION_ALREADY_THERE } from '@/shared/lib/automations/tauri-automations';
import { Button, useToast } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { automationSentence } from '../../model/organization/automation-sentence';
import type { ChainWords } from '../../model/organization/block-words';
import { AutomationChainDrawing } from './AutomationChainDrawing';

type Judged = ListedAutomation & { answer: Extract<ListedAutomation['answer'], { state: 'judged' }> };

const isJudged = (automation: ListedAutomation): automation is Judged => automation.answer.state === 'judged';

/** Why the last add of one ready-made automation did not happen, by its name. */
type AddFailure = { name: string; already: boolean };

/**
 * A folder with no automation yet: the ready-made one that fits an organization folder drawn large,
 * the others as small chains, each with its sentence and one button that adds its file to the folder.
 */
export function ReadyMadeAutomations({ readyMade, rootPath, onAdded }: {
  readyMade: ListedAutomation[];
  rootPath: string | null;
  onAdded: (path: string) => void;
}) {
  const t = useTranslations('automations.organization');
  const toast = useToast();
  const locale = useLocale();
  const [adding, setAdding] = useState<string | null>(null);
  const [failure, setFailure] = useState<AddFailure | null>(null);
  const [fits, ...others] = readyMade.filter(isJudged);

  const add = async (automation: Judged) => {
    if (!rootPath || adding) return;
    setAdding(automation.name);
    setFailure(null);
    try {
      await addReadyMadeAutomation(rootPath, automation.name, locale);
      toast.show(t('added', { path: automation.path }), 'info');
      onAdded(automation.path);
    } catch (error) {
      setFailure({ name: automation.name, already: String(error).startsWith(AUTOMATION_ALREADY_THERE) });
    } finally {
      setAdding(null);
    }
  };
  const addProps = (automation: Judged) => ({
    automation,
    busy: adding === automation.name,
    disabled: !rootPath || (adding !== null && adding !== automation.name),
    failure: failure?.name === automation.name ? failure : null,
    onAdd: () => void add(automation),
  });

  return (
    <div data-testid="organization-automations-ready-made" className="flex min-w-0 flex-col gap-10 pt-2">
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('empty.title')}</h2>
        <p className="max-w-[var(--measure-stage-column)] break-words text-body leading-body text-[color:var(--color-text-secondary)]">{t('empty.lede')}</p>
      </div>
      {fits ? (
        <section aria-labelledby={`ready-made-${fits.name}`} data-testid="ready-made-fits" data-name={fits.name} className="flex min-w-0 flex-col gap-5">
          <h3 id={`ready-made-${fits.name}`} className="text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{fits.answer.automation.title}</h3>
          <AutomationChainDrawing automation={fits.answer.automation} layout={fits.answer.layout} size="large" label={t('chainLabel', { title: fits.answer.automation.title })} />
          <ReadyMadeSentence automation={fits} className="max-w-[var(--measure-stage-column)] text-body-lg leading-body-lg text-[color:var(--color-text-primary)]" />
          <AddAction {...addProps(fits)} saysNotRun />
        </section>
      ) : null}
      {others.length > 0 ? (
        <section aria-labelledby="ready-made-others" className="flex min-w-0 flex-col gap-4">
          <h3 id="ready-made-others" className="text-label leading-label font-[var(--font-weight-strong)] text-[color:var(--color-text-tertiary)]">{t('empty.others')}</h3>
          <ul className="grid min-w-0 grid-cols-1 gap-4 @[44rem]/automations:grid-cols-2 @[72rem]/automations:grid-cols-3">
            {others.map((automation) => (
              <li key={automation.name} data-testid="ready-made-other" data-name={automation.name}
                className="flex min-w-0 flex-col gap-4 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] p-[var(--card-pad)]">
                <h4 className="text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{automation.answer.automation.title}</h4>
                <AutomationChainDrawing automation={automation.answer.automation} layout={automation.answer.layout} size="small" label={t('chainLabel', { title: automation.answer.automation.title })} />
                <ReadyMadeSentence automation={automation} className="text-body leading-body text-[color:var(--color-text-secondary)]" />
                <div className="mt-auto"><AddAction {...addProps(automation)} /></div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function ReadyMadeSentence({ automation, className }: { automation: Judged; className: string }) {
  const t = useTranslations('automations.organization');
  const locale = useLocale();
  return <p data-testid="ready-made-sentence" className={`break-words ${className}`}>{automationSentence(t as ChainWords, locale, automation.answer.automation, automation.answer.sentence)}</p>;
}

/** The add button, with why the add failed beside it, or on the first starting point the fact that Atlas does not run it yet. */
function AddAction({ automation, busy, disabled, failure, saysNotRun = false, onAdd }: {
  automation: Judged;
  /** The first starting point says that Atlas does not run automations yet, once for the screen. */
  saysNotRun?: boolean;
  busy: boolean;
  disabled: boolean;
  failure: AddFailure | null;
  onAdd: () => void;
}) {
  const t = useTranslations('automations.organization');
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
      <Button type="button" variant="outline" disabled={disabled || busy} onClick={onAdd} data-testid="ready-made-add" className="atlas-touch-floor">
        <Plus size={ICON_SIZE.sm} aria-hidden />
        {busy ? t('adding') : t('add')}
      </Button>
      {failure ? (
        <p role="alert" data-testid="ready-made-add-failed" className="min-w-0 text-label leading-label text-[color:var(--color-status-warning)]">
          {failure.already ? t('alreadyThere', { path: automation.path }) : t('addFailed')}
        </p>
      ) : saysNotRun ? (
        <p data-testid="organization-automations-not-run" className="min-w-0 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('notRunYet')}</p>
      ) : null}
    </div>
  );
}
