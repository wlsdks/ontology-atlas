import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { NewTaskChoices } from '@/shared/contract/new-tasks';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { SettingId } from '@/shared/lib/settings/settings-entry';
import { pickNewTaskPlace } from '@/shared/lib/started-work/tauri-started-work-link';
import type { StartedWorkRefusal } from '@/shared/lib/started-work/started-work-link';
import { homeShort } from '@/shared/lib/work-status/home-short';
import { Input } from '@/shared/ui/fields/input';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { Select } from '@/shared/ui/fields/select';
import { SettingResetButton as ResetButton } from '@/shared/ui/settings/setting-change';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { forgetNotKept, keepShown, newTaskPreference, useNotKept, type NewTaskValue } from '../../model/new-task-values';
import type { StartExample } from '../../model/use-start-example';
import { SettingChangedMark, SettingResetButton } from '../settings-primitives';
import { NewTaskRail } from './NewTaskRail';

const AUTOMATIC = 'automatic';

/** The line in the pane's head that says why nothing can be kept while the file cannot be read. */
export const NEW_TASK_FILE_WHY = 'new-task-file-why';

/** What a step says beside its value that the person should know, with the mark of a warning. */
function Warning({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-1.5 flex items-start gap-2 text-body text-[color:var(--color-text-primary)]">
      <TriangleAlert size={ICON_SIZE.md} aria-hidden className="mt-0.75 shrink-0 text-[color:var(--color-status-warning)]" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </p>
  );
}

interface StepProps {
  settingId: SettingId;
  value: NewTaskValue;
  at: 'start' | 'middle' | 'end';
  label: string;
  /** What Start makes of the value; it holds its line before the first answer. */
  result: ReactNode;
  /** The kept value cannot be used now, and says so. */
  gone?: string | null;
  /** Why the control took back what was just chosen. */
  refused?: string | null;
  note?: string;
  choices: NewTaskChoices | null;
  control: ReactNode;
  /** The control's words may be longer than its usual width in some languages, and stay on one line. */
  isWordy?: boolean;
}

function Step({ settingId, value, at, label, result, gone, refused, note, choices, control, isWordy }: StepProps) {
  const t = useTranslations('settingsGathered');
  const cannotRead = choices !== null && choices.unreadable.includes(value);
  return (
    <div
      // A landing waits for the row that holds the project's own value.
      data-setting-id={choices ? settingId : undefined}
      data-testid={`${settingId}-row`}
      className="relative grid grid-cols-[2.25rem_minmax(0,1fr)_auto] gap-x-4 py-4.5 pl-5 pr-4"
    >
      <NewTaskRail at={at} />
      {at === 'end' ? null : <span aria-hidden className="absolute bottom-0 left-18 right-0 h-px bg-[color:var(--color-divider)]" />}
      <div className="col-start-2 min-w-0">
        <p className="flex h-5 items-center gap-2.5 text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]">
          {label}
          <SettingChangedMark settingId={settingId} />
        </p>
        <p data-testid={`${settingId}-result`} className="mt-1.5 min-h-5 select-text font-terminal text-terminal text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{result}</p>
        {gone ? <Warning>{gone}</Warning> : cannotRead ? <Warning>{t('kept.valueUnreadable')}</Warning> : null}
        {note ? <p className="mt-0.5 text-body text-[color:var(--color-text-tertiary)]">{note}</p> : null}
        {refused ? <Warning>{refused}</Warning> : null}
      </div>
      <div className="col-start-3 flex items-center gap-1 self-center">
        {cannotRead ? (
          <ResetButton settingId={settingId} label={label} preference={{ ...newTaskPreference(value), isChanged: () => true }} />
        ) : (
          <SettingResetButton settingId={settingId} label={label} />
        )}
        <div className={isWordy ? 'min-w-45' : 'w-45'}>{control}</div>
      </div>
    </div>
  );
}

const Strong = ({ children }: { children: ReactNode }) => <b className="font-[var(--font-weight-strong)]">{children}</b>;

/** A line ends only after a slash; a name longer than the line is the one thing that breaks. */
const byFolder = (path: string) => path.split(/(?<=\/)/).map((part, index) => <span key={index} className="inline-block max-w-full whitespace-pre-wrap">{part}</span>);

/** The path the example's folder has, with what the setting decides of it in bold. */
function PlaceResult({ folder, keptFolder }: { folder: string; keptFolder: string | null }) {
  const name = folder.slice(folder.lastIndexOf('/') + 1);
  const place = `${homeShort(keptFolder ?? folder.slice(0, folder.lastIndexOf('/')))}/`;
  const from = keptFolder === null ? place.lastIndexOf('/', place.length - 2) + 1 : 0;
  return <>{byFolder(place.slice(0, from))}<Strong>{byFolder(place.slice(from))}</Strong>{byFolder(name)}</>;
}

export interface NewTaskStepsProps {
  projectPath: string;
  /** `null` while it is read. */
  choices: NewTaskChoices | null;
  example: StartExample | null;
  /** The prefix as it is being typed; `null` while it stands as it is kept. */
  typed: string | null;
  onType: (typed: string | null) => void;
}

/** The three values of one project, each with what Start makes of it. */
export function NewTaskSteps({ projectPath, choices, example, typed, onType }: NewTaskStepsProps) {
  const t = useTranslations('settingsGathered.newTask');
  const kept = useTranslations('settingsGathered.kept');
  const [placeRefusal, setPlaceRefusal] = useState<StartedWorkRefusal | null>(null);
  const isPicking = useRef(false);

  const failed = useNotKept();
  const refusedOf = (value: NewTaskValue) =>
    failed?.project !== projectPath || failed.value !== value ? null : failed.isPrefixRefused ? t('prefixRefused') : kept('notSaved');

  const isLocked = choices !== null && choices.file !== 'read';
  const why = isLocked ? NEW_TASK_FILE_WHY : undefined;
  const branch = choices?.startingPoint.kept ?? null;
  const automatic = choices?.startingPoint.automatic ?? null;
  const branches = choices?.startingPoint.branches ?? [];
  // A kept branch that is gone, or stands past the end of a long list, is still what the control shows.
  const listed = branch && !branches.some(({ reference }) => reference === branch.branch.reference) ? [branch.branch, ...branches] : branches;

  const folder = choices?.place.kept ?? null;
  const pickPlace = async () => {
    // A second panel of the system would stand over the first.
    if (isPicking.current) return;
    isPicking.current = true;
    setPlaceRefusal(null);
    try {
      const picked = await pickNewTaskPlace(projectPath, t('place'));
      if (picked?.is === 'refused') setPlaceRefusal(picked.why);
      else if (picked) await keepShown('place', { kind: 'place', to: { kind: 'picked', id: picked.value.id } });
    } finally {
      isPicking.current = false;
    }
  };
  const placeRefused = placeRefusal === null ? null : placeRefusal.is === 'placeUnusable' ? t('placeGone', { folder: homeShort(placeRefusal.folder) }) : kept('notSaved');

  return (
    <>
      <Step
        settingId="new-task-starting-point"
        value="starting-point"
        at="start"
        label={t('base')}
        choices={choices}
        result={choices && (branch?.isThere || automatic) ? <Strong>{branch?.isThere ? branch.branch.name : automatic}</Strong> : null}
        gone={choices === null ? null : branch?.isThere ? null : automatic === null ? t('noCommit') : branch ? t('baseGoneUntil', { branch: branch.branch.name, fallback: automatic }) : null}
        refused={refusedOf('starting-point')}
        control={
          <Select
            size="md"
            ariaLabel={t('base')}
            ariaDescribedby={why}
            data-testid="new-task-starting-point"
            disabled={choices === null || isLocked}
            value={branch?.branch.reference ?? AUTOMATIC}
            options={[{ value: AUTOMATIC, label: t('automatic') }, ...listed.map(({ reference, name }) => ({ value: reference, label: name }))]}
            onChange={(reference) => {
              if (reference === (branch?.branch.reference ?? AUTOMATIC)) return;
              void keepShown('starting-point', { kind: 'starting-point', to: reference === AUTOMATIC ? { kind: 'automatic' } : { kind: 'branch', reference } });
            }}
          />
        }
      />
      <Step
        settingId="new-task-prefix"
        value="prefix"
        at="middle"
        label={t('prefix')}
        choices={choices}
        result={example ? <><Strong>{example.branch.slice(0, example.prefixLength)}</Strong>{example.branch.slice(example.prefixLength)}</> : null}
        refused={typed !== null && example?.isPrefixRefused ? t('prefixRefused') : refusedOf('prefix')}
        control={<PrefixField key={projectPath} keptPrefix={choices?.prefix ?? ''} isDisabled={choices === null || isLocked} describedby={why} isInvalid={typed !== null && example?.isPrefixRefused === true} typed={typed} onType={onType} />}
      />
      <Step
        settingId="new-task-place"
        value="place"
        at="end"
        label={t('place')}
        choices={choices}
        // A folder that takes nothing now has nothing in it to show.
        result={folder && folder.stands !== 'usable' ? <Strong>{homeShort(folder.folder)}</Strong> : example ? <PlaceResult folder={example.folder} keptFolder={folder?.folder ?? null} /> : folder ? <Strong>{homeShort(folder.folder)}/</Strong> : null}
        gone={folder && folder.stands !== 'usable' ? t('placeCannot') : null}
        note={t('placeNote')}
        refused={placeRefused ?? refusedOf('place')}
        isWordy
        control={
          <SegmentedControl
            size="lg"
            className="w-full [&>button]:grow [&>button]:whitespace-nowrap"
            ariaLabel={t('place')}
            testId="new-task-place"
            busy={choices === null}
            disabled={isLocked}
            ariaDescribedby={why}
            value={folder ? 'picked' : 'beside'}
            options={[
              { value: 'beside', label: t('beside') },
              { value: 'picked', label: t('otherFolder') },
            ]}
            onChange={(next) => {
              setPlaceRefusal(null);
              if (next === 'picked') void pickPlace();
              else void keepShown('place', { kind: 'place', to: { kind: 'beside' } });
            }}
            onChosenAgain={(chosen) => {
              if (chosen === 'picked') void pickPlace();
            }}
          />
        }
      />
    </>
  );
}

function PrefixField({ keptPrefix, isDisabled, describedby, isInvalid, typed, onType }: { keptPrefix: string; isDisabled: boolean; describedby?: string; isInvalid: boolean; typed: string | null; onType: (typed: string | null) => void }) {
  const t = useTranslations('settingsGathered.newTask');
  /** What is being kept: Return, and then leaving the field, keep it once. */
  const sent = useRef<string | null>(null);
  const keep = async () => {
    const wanted = typed?.trim() ?? null;
    if (wanted === null || sent.current === wanted) return;
    if (wanted === keptPrefix) return onType(null);
    sent.current = wanted;
    await keepShown('prefix', { kind: 'prefix', to: wanted === '' ? null : wanted });
    if (sent.current === wanted) sent.current = null;
    // From here on the field shows what is kept: the new prefix, or the old one where it was not taken.
    onType(null);
  };
  const keepAsItLeaves = useEffectEvent(() => void keep());
  // A sheet closed by a key takes the field away without the field losing the focus first.
  useEffect(() => () => keepAsItLeaves(), []);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (event.key === 'Enter') void keep();
    if (event.key === 'Escape' && typed !== null) {
      event.preventDefault();
      event.stopPropagation();
      onType(null);
    }
  };
  return (
    <Input
      aria-label={t('prefix')}
      aria-invalid={isInvalid || undefined}
      aria-describedby={describedby}
      data-testid="new-task-prefix"
      size="md"
      value={typed ?? keptPrefix}
      placeholder={t('noPrefix')}
      disabled={isDisabled}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      onChange={(event) => {
        forgetNotKept();
        onType(event.target.value);
      }}
      onBlur={() => void keep()}
      onKeyDown={onKeyDown}
      className="[&_input]:font-terminal [&_input]:text-terminal"
    />
  );
}
