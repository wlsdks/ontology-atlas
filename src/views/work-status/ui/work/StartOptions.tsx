import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { ChosenStart, NewTaskChoices } from '@/shared/contract/new-tasks';
import { useNewTaskChoices } from '@/shared/lib/started-work/new-task-choices';
import type { StartedWorkRefusal, StartingPoint, StartPreview } from '@/shared/lib/started-work/started-work-link';
import { pickNewTaskPlace } from '@/shared/lib/started-work/tauri-started-work-link';
import { homeShort } from '@/shared/lib/work-status/home-short';
import { Input } from '@/shared/ui/fields/input';
import { Select } from '@/shared/ui/fields/select';

import type { StartBox as Box } from '../../model/work/work-desk';
import { useAge } from '../sessions/use-age';
import { FolderPath } from '../ask/FolderPath';
import { KeepOffer } from './KeepOffer';

export interface StartOptionsProps {
  id: string;
  box: Box;
  project: { path: string; name: string };
  /** `null` where the folder takes no new one: then only that can be told, and changed. */
  would: Extract<StartPreview, { is: 'would' }> | null;
  goneFolder: string | null;
  isNameAtFault: boolean;
  nowMs: number;
  onEdit: (patch: Partial<Pick<Box, 'branch' | 'startsFrom' | 'place'>>) => void;
  onSays: (why: 'notKept' | 'notUndone' | StartedWorkRefusal | null) => void;
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 min-w-0 items-center gap-3">
      <dt className="w-20 flex-none text-[color:var(--color-text-secondary)]">{name}</dt>
      <dd className="flex min-w-0 flex-1 items-center gap-3 text-[color:var(--color-text-primary)]">{children}</dd>
    </div>
  );
}

/** What this one task starts with. Right of each value that was changed stands the offer to keep it for the project. */
export function StartOptions({ id, box, project, would, goneFolder, isNameAtFault, nowMs, onEdit, onSays }: StartOptionsProps) {
  const t = useTranslations('workStatus.startWork');
  const told = useNewTaskChoices(project.path);
  // A file that cannot be read takes nothing, so there nothing is offered.
  const choices = told?.kind === 'read' ? told.settings : null;
  const canKeep = choices?.file === 'read';
  const offer = { project, onNotKept: onSays };

  const { branch } = box;
  const prefix = branch === null || !would || isNameAtFault ? '' : would.branch.slice(0, would.branch.lastIndexOf('/') + 1);
  return (
    <dl id={id} data-testid="work-box-options" className="mx-4.5 mt-3 grid grid-cols-1 gap-1.5 border-y border-[color:var(--color-divider)] py-3 text-body leading-body">
      <Row name={t('branch')}>
        <Input
          aria-label={t('branch')}
          aria-invalid={isNameAtFault || undefined}
          data-testid="work-box-branch-field"
          size="sm"
          value={branch ?? ''}
          placeholder={would?.branch ?? box.branchElsewhere ?? undefined}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(event) => onEdit({ branch: event.target.value === '' ? null : event.target.value })}
          // It gives way before any word beside it does.
          className="w-66 min-w-50 shrink-[9999]"
        />
        {canKeep ? (
          <KeepOffer key={branch} {...offer} settingId="new-task-prefix" prefix={prefix} setting={{ kind: 'prefix', to: prefix }} isNew={prefix !== '' && prefix !== choices.prefix} />
        ) : null}
      </Row>
      {would ? <From from={would.from} nowMs={nowMs} box={box} choices={choices} offer={canKeep ? offer : null} onEdit={onEdit} /> : null}
      <Folder folder={would?.folder ?? goneFolder ?? ''} box={box} choices={choices} offer={canKeep ? offer : null} onEdit={onEdit} onSays={onSays} project={project} />
      {would?.leftOut === 'ignoredFiles' ? <Row name={t('missing')}>{t('missingWhat')}</Row> : null}
    </dl>
  );
}

type Offer = Pick<Parameters<typeof KeepOffer>[0], 'project' | 'onNotKept'>;
type PartProps = Pick<StartOptionsProps, 'box' | 'onEdit'> & { choices: NewTaskChoices | null; offer: Offer | null };

const AUTOMATIC = 'automatic';
const referenceOf = (start: ChosenStart): string => (start.kind === 'automatic' ? AUTOMATIC : start.reference);

function From({ from, nowMs, box: { startsFrom, isStarting }, choices, offer, onEdit }: PartProps & { from: StartingPoint; nowMs: number }) {
  const t = useTranslations('workStatus.startWork');
  const setting = useTranslations('settingsGathered.newTask');
  const words = useFromWords(from, nowMs);
  const kept = choices?.startingPoint.kept?.branch.reference ?? AUTOMATIC;
  const chosen = startsFrom === null ? kept : referenceOf(startsFrom);
  return (
    <Row name={t('from')}>
      <span className="min-w-0 truncate" title={words}>{words}</span>
      <Select
        quiet
        size="sm"
        className="flex-none"
        ariaLabel={`${t('from')}: ${words}, ${t('keep.otherBranch')}`}
        says={t('keep.otherBranch')}
        data-testid="work-box-other-branch"
        disabled={choices === null || isStarting}
        value={chosen}
        options={[
          { value: AUTOMATIC, label: setting('automatic'), description: choices?.startingPoint.automatic ?? undefined },
          ...(choices?.startingPoint.branches ?? []).map(({ reference, name }) => ({ value: reference, label: name })),
        ]}
        onChange={(reference) => {
          if (reference !== chosen) onEdit({ startsFrom: reference === kept ? null : reference === AUTOMATIC ? { kind: 'automatic' } : { kind: 'branch', reference } });
        }}
      />
      {offer && startsFrom ? <KeepOffer key={chosen} {...offer} className="ml-auto flex-none" settingId="new-task-starting-point" setting={{ kind: 'starting-point', to: startsFrom }} isNew={chosen !== kept} /> : null}
    </Row>
  );
}

const BESIDE = 'beside';
const CHOOSE = 'choose';

function Folder({ folder, project, box: { place, isStarting }, choices, offer, onEdit, onSays }: PartProps & Pick<StartOptionsProps, 'project' | 'onSays'> & { folder: string }) {
  const t = useTranslations('workStatus.startWork');
  const setting = useTranslations('settingsGathered.newTask');
  const kept = choices?.place.kept?.folder ?? BESIDE;
  const chosen = place === null ? kept : (place.folder ?? BESIDE);
  // Of the folders picked before, only the one in use and the kept one are named; any other is picked again.
  const named = [...new Set([kept, chosen])].filter((one) => one !== BESIDE);
  const pick = async () => {
    onSays(null);
    const picked = await pickNewTaskPlace(project.path, t('chooseFolder'));
    if (picked?.is === 'refused') onSays(picked.why);
    else if (picked) onEdit({ place: picked.value.folder === kept ? null : { to: { kind: 'picked', id: picked.value.id }, folder: picked.value.folder } });
  };
  return (
    <Row name={t('folder')}>
      <FolderPath path={folder} />
      <Select
        quiet
        size="sm"
        className="flex-none"
        ariaLabel={`${t('folder')}: ${homeShort(folder)}, ${setting('otherFolder')}`}
        says={setting('otherFolder')}
        data-testid="work-box-other-folder"
        disabled={choices === null || isStarting}
        value={chosen}
        options={[
          { value: BESIDE, label: setting('beside'), description: choices?.place.beside ? homeShort(choices.place.beside) : undefined },
          ...named.map((one) => ({ value: one, label: homeShort(one) })),
          { value: CHOOSE, label: t('chooseFolder') },
        ]}
        onChange={(next) => {
          if (next === CHOOSE) void pick();
          else if (next !== chosen) onEdit({ place: next === kept ? null : { to: { kind: 'beside' }, folder: null } });
        }}
      />
      {offer && place ? <KeepOffer key={chosen} {...offer} className="ml-auto flex-none" settingId="new-task-place" setting={{ kind: 'place', to: place.to }} isNew={chosen !== kept} /> : null}
    </Row>
  );
}

function useFromWords(from: StartingPoint, nowMs: number): string {
  const t = useTranslations('workStatus.startWork');
  const { words } = useAge(from.fetchedAt ?? nowMs, nowMs);
  if (from.isRemote) return from.fetchedAt === null ? from.name : t('fetched', { base: from.name, age: words });
  return t('local', { base: from.name });
}
