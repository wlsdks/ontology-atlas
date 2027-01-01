import { useId, useState } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { CLAUDE_MODELS } from '@/features/agent-talk';
import { rulesOfValue, useRulesOptions, usualRulesOf, valueOfRules } from '@/features/rule-versions';
import type { SavedRules, SavedRulesVersion, UsualRules } from '@/shared/contract/new-tasks';
import { cn } from '@/shared/lib/cn';
import { useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { deleteRules, takeRulesFor } from '@/shared/lib/started-work/saved-rules';
import { Button, Dialog, Select } from '@/shared/ui';
import { HarnessListPane, HarnessPanes } from '@/widgets/harness-setup';

import { readTime } from '../conflicts/conflict-text';
import { SaveRules } from './SaveRules';

const NEWEST_SHOWN = 10;
const TITLE = 'text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]';
const HEADING = 'pb-2 text-label leading-label text-[color:var(--color-text-tertiary)]';
/** One row shape for both lists: a name, a fact, a press. */
const ROW = 'grid min-h-12 items-center gap-x-4 border-b border-[color:var(--color-border-soft)]';
const NAME = 'text-body-lg leading-body-lg tabular-nums text-[color:var(--color-text-primary)]';

const isFree = ({ usualOf, inUseBy }: SavedRulesVersion) => usualOf.length === 0 && inUseBy === null;

export function RuleVersionsView({ project, rules }: { project: string; rules: SavedRules }) {
  const t = useTranslations('ruleVersions');
  const tab = useTranslations('harness.views');
  const start = useTranslations('harnessStart.versions');
  const id = useId();
  const [deleting, setDeleting] = useState<number | null>(null);
  return (
    <section data-testid="harness-section" data-harness-section="versions" aria-labelledby={`${id}-title`} className="flex min-h-0 flex-1 flex-col">
      <HarnessPanes columns="single">
        <HarnessListPane className="gap-8 *:max-w-[52.5rem]">
          <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5">
            <h2 id={`${id}-title`} className={TITLE}>{rules.versions.length > 0 ? start('saved', { count: rules.versions.length }) : tab('versions')}</h2>
            <SaveRules project={project} rules={rules} />
            <p className="col-span-2 text-pretty text-body text-[color:var(--color-text-secondary)]">{t('onlyHere')} {t('guards')}</p>
          </header>
          {rules.canBeUsedHere ? <ModelList project={project} rules={rules} /> : null}
          <VersionList rules={rules} onDelete={setDeleting} />
        </HarnessListPane>
      </HarnessPanes>
      <DeleteVersion project={project} number={deleting} onClose={() => setDeleting(null)} />
    </section>
  );
}

/** The newest version before `number` that can be read, or the folder's own rules. */
function rulesBefore({ versions }: SavedRules, number: number): UsualRules {
  const before = versions.find((version) => version.canBeRead && version.number < number);
  return before ? { kind: 'version', number: before.number } : { kind: 'folder' };
}

function ModelList({ project, rules }: { project: string; rules: SavedRules }) {
  const t = useTranslations('ruleVersions');
  const id = useId();
  const optionsOf = useRulesOptions();
  const [asked, setAsked] = useState<{ model: string; value: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const take = async (model: string, usual: UsualRules) => {
    setAsked({ model, value: usual.kind === 'folder' ? 'folder' : String(usual.number) });
    const isTaken = await takeRulesFor(project, model, usual);
    setFailed(isTaken ? null : model);
    setAsked(null);
  };
  return (
    <section aria-labelledby={`${id}-models`}>
      <h3 id={`${id}-models`} className={HEADING}>{t('models')}</h3>
      <ul className="border-t border-[color:var(--color-border-soft)]">
        {CLAUDE_MODELS.map(({ id: model, name }) => {
          const usual = usualRulesOf(rules, model);
          const before = usual.kind === 'folder' ? null : rulesBefore(rules, usual.number);
          return (
            <li key={model} data-model={model} className={cn(ROW, 'grid-cols-[6rem_10rem_minmax(0,1fr)]')}>
              <span id={`${id}-${model}`} className={NAME}>{name}</span>
              <Select
                size="md"
                ariaLabelledby={`${id}-${model}`}
                disabled={asked !== null}
                value={asked?.model === model ? asked.value : valueOfRules(usual)}
                options={optionsOf(rules)}
                onChange={(value) => void take(model, rulesOfValue(value))}
              />
              {failed === model ? <p role="alert" className="text-body leading-body text-[color:var(--color-danger-text)]">{t('notSet')}</p>
                : before ? (
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid="rule-versions-back"
                    disabled={asked !== null}
                    className="justify-self-start tabular-nums"
                    aria-label={before.kind === 'folder' ? t('goBack.folderNamed', { model: name }) : t('goBack.named', { model: name, number: before.number })}
                    // The second press of a double click would go back once more.
                    onClick={({ detail }) => { if (detail < 2) void take(model, before); }}
                  >
                    {before.kind === 'folder' ? t('goBack.folder') : t('goBack.press', { number: before.number })}
                  </Button>
                ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function VersionList({ rules: { versions, folder }, onDelete }: { rules: SavedRules; onDelete: (number: number) => void }) {
  const t = useTranslations('ruleVersions');
  const format = useFormatter();
  const id = useId();
  const [isAll, setIsAll] = useState(false);
  const shown = versions.filter((version, index) => isAll || index < NEWEST_SHOWN || !isFree(version));
  const usersOf = ({ usualOf, inUseBy }: SavedRulesVersion) =>
    [...usualOf.map((model) => CLAUDE_MODELS.find(({ id: known }) => known === model)?.name ?? model), ...(inUseBy === null ? [] : [`“${inUseBy}”`])].join(', ');
  return (
    <section aria-labelledby={`${id}-saved`}>
      <div className={cn(HEADING, 'grid grid-cols-[6rem_10rem_minmax(0,1fr)] gap-x-4')}>
        <h3 id={`${id}-saved`} className="col-span-2">{t('saved')}</h3>
        {versions.every(isFree) ? null : <span aria-hidden>{t('usedBy')}</span>}
      </div>
      <ul className="border-t border-[color:var(--color-border-soft)]">
        {shown.map((version) => {
          const { number, savedAtMs, canBeRead, inUseBy } = version;
          return (
            <li key={number} data-version={number} className={cn(ROW, 'grid-cols-[6rem_10rem_minmax(0,1fr)_auto]')}>
              <span className={NAME}>v{number}</span>
              <span className="text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{readTime(format, savedAtMs, new Date())}</span>
              {canBeRead ? (
                <span className="truncate text-body leading-body text-[color:var(--color-text-secondary)]" title={inUseBy ?? undefined}>
                  {isFree(version) ? null : <span className="sr-only">{t('usedBy')} </span>}
                  {usersOf(version)}
                </span>
              ) : <span className="truncate text-body leading-body text-[color:var(--color-danger-text)]">{t('damaged')}</span>}
              {isFree(version) ? <Button variant="ghost" size="sm" data-testid="rule-versions-delete" aria-label={t('delete.ask', { number })} className="-mr-3.5 text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)]" onClick={() => onDelete(number)}>{t('delete.press')}</Button> : null}
            </li>
          );
        })}
      </ul>
      {shown.length < versions.length ? <Button variant="ghost" size="sm" data-testid="rule-versions-more" className="mt-2 -ml-3.5 tabular-nums text-[color:var(--color-text-secondary)]" onClick={() => setIsAll(true)}>{t('more', { count: versions.length - shown.length })}</Button> : null}
      {versions.length === 1 && folder.kind === 'same-as' ? <p className="pt-3 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('onlyOne', { number: versions[0]!.number })}</p> : null}
    </section>
  );
}

function DeleteVersion({ project, number, onClose }: { project: string; number: number | null; onClose: () => void }) {
  const id = useId();
  const held = useHeldValue(number, number);
  return (
    <Dialog open={number !== null} onClose={onClose} role="alertdialog" size="sm" labelledBy={id} testId="rule-versions-delete-ask" initialFocus="container">
      {held === null ? null : <DeleteBody key={held} titleId={id} project={project} number={held} onClose={onClose} />}
    </Dialog>
  );
}

function DeleteBody({ titleId, project, number, onClose }: { titleId: string; project: string; number: number; onClose: () => void }) {
  const t = useTranslations('ruleVersions.delete');
  const [isDeleting, setIsDeleting] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const confirm = async () => {
    setIsDeleting(true);
    const isGone = await deleteRules(project, number);
    setIsDeleting(false);
    if (isGone) onClose();
    else setHasFailed(true);
  };
  return (
    <>
      <h2 id={titleId} className={TITLE}>{t('ask', { number })}</h2>
      <p className="mt-2 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{t('body')}</p>
      {hasFailed ? <p role="alert" className="mt-2 break-keep text-body leading-body text-[color:var(--color-danger-text)]">{t('failed', { number })}</p> : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
        <Button variant="danger" data-confirm-step busy={isDeleting} onClick={() => void confirm()}>{t('press')}</Button>
      </div>
    </>
  );
}
