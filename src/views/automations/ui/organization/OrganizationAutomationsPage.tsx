import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import type { ListedAutomation } from '@/shared/lib/automations/automation-listing';
import { cn } from '@/shared/lib/cn';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Button, PageHeaderBar, RowButton, WaitStage } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import { automationSentence } from '../../model/organization/automation-sentence';
import type { ChainWords } from '../../model/organization/block-words';
import { refusalSentence } from '../../model/organization/refusal-words';
import { useOrganizationAutomations } from '../../model/organization/use-organization-automations';
import { AutomationChainDrawing } from './AutomationChainDrawing';
import { ReadyMadeAutomations } from './ReadyMadeAutomations';

type ScreenState = 'reading' | 'failed' | 'empty' | 'list';

/** The list beside the chain from this width of the page's own column; stacked above it below. */
const COLUMNS = '@[56rem]/automations:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] @[56rem]/automations:gap-x-10';

/**
 * `/automations` in an organization folder: the folder's own `automations/<name>.md` as a list,
 * the chosen one drawn as its chain of blocks with the sentence of what it does; with none yet,
 * the ready-made ones to start from. Read only: Atlas does not run them yet, and the screen says so.
 */
export function OrganizationAutomationsPage() {
  const tPage = useTranslations('automations');
  const t = useTranslations('automations.organization');
  const vault = useLocalVaultState('handle', 'manifest');
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const read = useOrganizationAutomations(rootPath, vault.manifest, useLocale());
  const [chosen, setChosen] = useState<string | null>(null);

  const listing = read.listing;
  const state: ScreenState = read.failed ? 'failed' : !listing ? 'reading' : listing.automations.length === 0 ? 'empty' : 'list';
  const selected = listing?.automations.find((automation) => automation.path === chosen) ?? listing?.automations[0] ?? null;

  return (
    <div className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        data-testid="organization-automations"
        data-automations-state={state}
        className="flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar frame="page" title={tPage('title')} />
        <div className={cn(PAGE_FRAME, '@container/automations flex flex-col gap-6', state === 'list' || state === 'empty' ? 'pb-16' : PAGE_STAGE_FILL)}>
          <p data-testid="organization-automations-purpose" className="max-w-[var(--measure-stage-column)] break-words text-body leading-body text-[color:var(--color-text-secondary)]">{t('purpose')}</p>
          {state === 'reading' ? (
            <WaitStage mark="reading" delayed data-testid="organization-automations-reading" className={PAGE_WAIT_LIFT} title={t('reading')} />
          ) : state === 'failed' ? (
            <WaitStage
              title={t('readFailed')}
              data-testid="organization-automations-failed"
              className={PAGE_WAIT_LIFT}
              action={<Button type="button" variant="outline" className="mt-5 atlas-touch-floor" onClick={read.reread}>{t('readAgain')}</Button>}
            />
          ) : state === 'empty' ? (
            <ReadyMadeAutomations readyMade={read.readyMade} rootPath={rootPath} onAdded={(path) => { setChosen(path); read.reread(); }} />
          ) : listing && selected ? (
            <div className={cn('grid min-w-0 gap-y-8 pt-2', COLUMNS)}>
              <nav aria-labelledby="organization-automations-list" className="flex min-w-0 flex-col gap-2">
                <h2 id="organization-automations-list" className="text-label leading-label font-[var(--font-weight-strong)] text-[color:var(--color-text-tertiary)]">
                  {t('listTitle')} <span className="tabular-nums">{listing.automations.length + listing.notListed}</span>
                </h2>
                <ul className="flex min-w-0 flex-col gap-0.5" data-testid="organization-automations-list">
                  {listing.automations.map((automation) => (
                    <li key={automation.path} className="min-w-0">
                      <AutomationRow automation={automation} selected={automation.path === selected.path} onSelect={() => setChosen(automation.path)} />
                    </li>
                  ))}
                </ul>
                {listing.notListed > 0 ? (
                  <p data-testid="organization-automations-not-listed" className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('notListed', { count: listing.notListed })}</p>
                ) : null}
              </nav>
              <ChosenAutomation automation={selected} />
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}

function rowTitle(automation: ListedAutomation): string {
  return automation.answer.state === 'judged' ? automation.answer.automation.title : `${automation.name}.md`;
}

function AutomationRow({ automation, selected, onSelect }: { automation: ListedAutomation; selected: boolean; onSelect: () => void }) {
  const t = useTranslations('automations.organization');
  const unreadable = automation.answer.state !== 'judged';
  return (
    <RowButton
      size="md"
      active={selected}
      aria-current={selected ? 'true' : undefined}
      data-testid="organization-automation-row"
      data-state={automation.answer.state}
      onClick={onSelect}
      className="w-full justify-between text-left"
    >
      <span className="min-w-0 flex-1 truncate">{rowTitle(automation)}</span>
      {unreadable ? (
        <span className={badgeClass({ shape: 'tag', className: 'bg-[color:var(--color-amber-source-a12)] text-[color:var(--color-status-warning)]' })}>{t('refused')}</span>
      ) : null}
    </RowButton>
  );
}

/** The chosen automation: its chain and sentence, or why its file is not an automation. */
function ChosenAutomation({ automation }: { automation: ListedAutomation }) {
  const t = useTranslations('automations.organization');
  const locale = useLocale();
  const answer = automation.answer;
  return (
    <section aria-labelledby="organization-automation-title" data-testid="organization-automation" className="flex min-w-0 flex-col gap-5">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 id="organization-automation-title" className="break-words text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{rowTitle(automation)}</h2>
        <p className="break-all font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">{automation.path}</p>
      </div>
      {answer.state === 'judged' ? (
        <>
          <AutomationChainDrawing automation={answer.automation} layout={answer.layout} size="large" label={t('chainLabel', { title: answer.automation.title })} />
          <p data-testid="organization-automation-sentence" className="max-w-[var(--measure-stage-column)] break-words text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">
            {automationSentence(t as ChainWords, locale, answer.automation, answer.sentence)}
          </p>
          <p data-testid="organization-automations-not-run" className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('notRunYet')}</p>
        </>
      ) : answer.state === 'refused' ? (
        <div data-testid="organization-automation-refusals" className="flex min-w-0 flex-col gap-2">
          <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('refusedLead')}</p>
          <ul className="flex min-w-0 list-disc flex-col gap-1 pl-5 text-body leading-body text-[color:var(--color-text-primary)]">
            {answer.refusals.map((refusal, index) => <li key={index} className="break-words">{refusalSentence(t as ChainWords, refusal)}</li>)}
          </ul>
          {answer.more > 0 ? <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('moreRefusals', { count: answer.more })}</p> : null}
        </div>
      ) : (
        <p data-testid="organization-automation-not-read" className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('notRead')}</p>
      )}
    </section>
  );
}
