import { useId, useRef, useState } from 'react';
import { Check, GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { ChosenStart } from '@/shared/contract/new-tasks';
import { useNewTaskChoices } from '@/shared/lib/started-work/new-task-choices';
import type { StartingPoint } from '@/shared/lib/started-work/started-work-link';
import { Input } from '@/shared/ui/fields/input';
import { Select } from '@/shared/ui/fields/select';
import { menuRow, menuRule } from '@/shared/ui/surfaces/menu-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { BranchName } from './BranchName';
import { BranchRows } from './BranchRows';
import { ChoicePopover } from './ChoicePopover';
import { useBranchList } from './use-branch-list';
import { useWhen } from './use-when';
import type { WorktreeForm } from './use-worktree-form';

const WIDTH = 440;
/** What stands over the rows in the popover, with its edges. */
const ABOVE_ROWS = 208;

export interface BranchChoiceProps {
  form: WorktreeForm;
  uncommittedOf?: (folder: string) => number | null;
  /** A branch was chosen, and the keys go on to the sentence. */
  onChosen: () => void;
  nowMs: number;
}

/** The branch the task stands on: a new one, whose name and start can be changed, or one that is there. */
export function BranchChoice({ form, uncommittedOf, onChosen, nowMs }: BranchChoiceProps) {
  const t = useTranslations('workStatus.startWork');
  const { box, chosen, isMaking, newName } = form;
  const says = chosen ? <BranchName name={chosen.name} className="max-w-60" /> : (
    <>
      <span className="flex-none">{t('newBranch')}</span>
      {box.branch === null ? null : <span className="max-w-48 truncate font-mono text-[color:var(--color-text-tertiary)]">{box.branch}</span>}
    </>
  );
  return (
    <ChoicePopover label={t('startOn')} icon={<GitBranch size={ICON_SIZE.lg} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />} says={says} title={chosen?.name ?? [t('newBranch'), newName].filter((word) => word !== '').join(', ')} testId="new-worktree-choose" width={WIDTH} isLocked={isMaking}>
      {(close, maxHeight) => (
        <Branches
          form={form}
          uncommittedOf={uncommittedOf}
          room={maxHeight - ABOVE_ROWS}
          nowMs={nowMs}
          onChosen={() => {
            close();
            onChosen();
          }}
        />
      )}
    </ChoicePopover>
  );
}

function Branches({ form, uncommittedOf, room, onChosen, nowMs }: BranchChoiceProps & { room: number }) {
  const t = useTranslations('workStatus.startWork');
  const { box, branches, chosen, hasNoCommit, edit } = form;
  const from = box.newBranch?.from ?? null;
  const list = useBranchList({
    branches,
    chosen: chosen?.reference ?? null,
    onChoose: (goesOnWith) => {
      edit({ goesOnWith, preview: null });
      onChosen();
    },
    onMakeNew: (branch) => {
      edit({ goesOnWith: null, branch, preview: null });
      onChosen();
    },
  });
  const all = branches.choices?.length ?? 0;
  const found = list.rows.filter(({ is }) => is === 'branch').length;
  const isSearched = list.typed.trim() !== '';
  return (
    <>
      <button
        type="button"
        data-testid="new-worktree-new"
        aria-pressed={!form.goesOn}
        disabled={hasNoCommit}
        onClick={() => {
          edit({ goesOnWith: null, preview: null });
          onChosen();
        }}
        className={menuRow('app')}
      >
        <GitBranch aria-hidden />
        <span className="min-w-0 flex-1 truncate">{t('newBranch')}</span>
        {form.goesOn ? null : <Check size={ICON_SIZE.md} aria-hidden />}
      </button>
      {hasNoCommit ? <p className="px-2.5 pb-1.5 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('noCommitName')}</p> : <NewBranch form={form} from={from} onDone={onChosen} nowMs={nowMs} />}
      <div role="separator" className={menuRule('app')} />
      <div className="flex items-center justify-between gap-3 px-2.5 pb-1.5 pt-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
        <span>{t('existingBranch')}</span>
        <span role="status">{branches.choices === null ? null : all === 0 ? t('branches.empty') : !isSearched ? t('branches.count', { count: all }) : found === 0 ? t('branches.none') : t('branches.matches', { all, count: found })}</span>
      </div>
      <div className="px-1.5">
        <Input
          data-first
          role="combobox"
          size="md"
          aria-label={t('branches.find')}
          aria-expanded
          aria-controls={list.listId}
          aria-activedescendant={list.active < 0 ? undefined : list.rowId(list.active)}
          aria-autocomplete="list"
          placeholder={t('branches.find')}
          data-testid="new-worktree-find"
          value={list.typed}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={({ target }) => list.type(target.value)}
          onKeyDown={list.onKeyDown}
          className={cn('w-full [&_input]:w-full', isSearched && '[&_input]:font-mono')}
        />
      </div>
      <BranchRows list={list} base={from?.name ?? null} remote={branches.remote} fetchedAtMs={from?.fetchedAt ?? null} uncommittedOf={uncommittedOf} room={room} nowMs={nowMs} />
    </>
  );
}

const LATE_CLASS = 'flex-none text-label leading-label text-[color:var(--color-text-tertiary)]';

/** The name of the new branch as Atlas would give it, until the person writes another, over what it starts from. */
function NewBranch({ form, from, onDone, nowMs }: { form: WorktreeForm; from: StartingPoint | null; onDone: () => void; nowMs: number }) {
  const t = useTranslations('workStatus.startWork');
  const faultId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [isEmptied, setIsEmptied] = useState(false);
  const { box, isNameAtFault, newName, place, refusal, edit } = form;
  return (
    <div className="px-1.5 pb-1.5">
      <Input
        ref={field}
        size="md"
        aria-label={t('branch')}
        aria-invalid={isNameAtFault || undefined}
        aria-describedby={isNameAtFault ? faultId : undefined}
        data-testid="work-box-branch-field"
        value={isEmptied ? '' : newName}
        placeholder={isEmptied ? newName : undefined}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={({ target }) => {
          setIsEmptied(target.value === '');
          edit({ goesOnWith: null, branch: target.value === '' ? null : target.value });
        }}
        onBlur={() => setIsEmptied(false)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.repeat || isImeComposing(event)) return;
          event.preventDefault();
          onDone();
        }}
        className="w-full [&_input]:w-full [&_input]:font-mono"
      />
      <div className="flex h-8 min-w-0 items-center justify-between gap-2 pl-2.5 pt-1 text-body leading-body text-[color:var(--color-text-secondary)]">
        {isNameAtFault ? <span id={faultId} className="truncate text-[color:var(--color-danger-text)]">{t(refusal?.is === 'nameTaken' ? 'name.taken' : 'name.invalid')}</span> : from && place !== null ? (
          <>
            <Base project={place} from={from} startsFrom={box.startsFrom} onChoose={(startsFrom) => edit({ startsFrom })} />
            <FetchedAt from={from} nowMs={nowMs} />
          </>
        ) : null}
      </div>
    </div>
  );
}

function FetchedAt({ from, nowMs }: { from: StartingPoint; nowMs: number }) {
  const t = useTranslations('workStatus.startWork');
  const when = useWhen(nowMs);
  if (!from.isRemote) return null;
  return <span className={LATE_CLASS}>{from.fetchedAt === null ? t('neverFetched') : t('fetchedAgo', { when: when(from.fetchedAt) })}</span>;
}

const AUTOMATIC = 'automatic';

function Base({ project, from, startsFrom, onChoose }: { project: string; from: StartingPoint; startsFrom: ChosenStart | null; onChoose: (startsFrom: ChosenStart | null) => void }) {
  const t = useTranslations('workStatus.startWork');
  const setting = useTranslations('settingsGathered.newTask');
  const told = useNewTaskChoices(project);
  const choices = told?.kind === 'read' ? told.settings.startingPoint : null;
  const kept = choices?.kept?.branch.reference ?? AUTOMATIC;
  const chosen = startsFrom === null ? kept : startsFrom.kind === 'automatic' ? AUTOMATIC : startsFrom.reference;
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="flex-none">{t('from')}</span>
      <Select
        quiet
        size="sm"
        className="min-w-0 max-w-full font-mono"
        ariaLabel={`${t('from')}: ${from.name}`}
        says={from.name}
        data-testid="work-box-other-branch"
        disabled={choices === null}
        value={chosen}
        options={[
          { value: AUTOMATIC, label: setting('automatic'), description: choices?.automatic ?? undefined },
          ...(choices?.branches ?? []).map(({ reference, name }) => ({ value: reference, label: name })),
        ]}
        onChange={(reference) => {
          if (reference !== chosen) onChoose(reference === kept ? null : reference === AUTOMATIC ? { kind: 'automatic' } : { kind: 'branch', reference });
        }}
      />
    </span>
  );
}
