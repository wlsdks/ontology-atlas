import { useId, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { useNewTaskChoices } from '@/shared/lib/started-work/new-task-choices';
import type { ChosenStart } from '@/shared/contract/new-tasks';
import type { StartingPoint } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { Select } from '@/shared/ui/fields/select';
import { RadioDot } from '@/shared/ui/fields/radio-row';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { FOCUS_CLASS } from '../work-classes';
import { BranchDrawing } from './BranchDrawing';
import { BranchName } from './BranchName';
import { useStandWords } from './StandWords';
import type { BranchList } from './use-branch-list';
import { useWhen } from './use-when';
import type { WorktreeForm } from './use-worktree-form';

type Side = 'new' | 'there';

export interface StartTilesProps {
  form: WorktreeForm;
  list: BranchList;
  request: RefObject<HTMLTextAreaElement | null>;
  /** The field that opens the list, which has the focus again when it closes without a choice. */
  opener: RefObject<HTMLButtonElement | null>;
  onEnter: () => void;
  nowMs: number;
}

/** A new branch, or one that is there: each tile says its branch over what it starts from. */
export function StartTiles({ form, list, request, opener, onEnter, nowMs }: StartTilesProps) {
  const t = useTranslations('workStatus.startWork');
  const { goesOn, there, hasNoCommit, isMaking, edit } = form;
  const isOff = hasNoCommit || form.unusable !== undefined;
  const choose = (side: Side) => {
    if (side === 'there' && there) edit({ goesOnWith: there.reference, preview: null });
    else if (side === 'new') edit({ goesOnWith: null, preview: null });
  };
  const sides: readonly Side[] = there ? ['new', 'there'] : ['new'];
  const group = useRovingRadioGroup<Side | null>({ value: isOff ? null : goesOn ? 'there' : 'new', values: sides, onChange: (side) => side && choose(side), busy: isMaking || isOff });
  const radio = (side: Side) => {
    const props = group.itemProps(sides.indexOf(side));
    return {
      ...props,
      onClick: ({ detail }: MouseEvent) => {
        props.onClick();
        // The keys stay on the tile; a hand goes on to write.
        if (detail > 0) request.current?.focus({ preventScroll: true });
      },
    };
  };
  return (
    <div {...group.groupProps} aria-label={t('startOn')} className="mt-4 grid grid-cols-2 gap-3">
      <Tile name={t('newBranch')} testId="new-worktree-new" isChosen={!goesOn && !isOff} isOff={isOff} isLocked={isMaking} radio={radio('new')} drawing={<BranchDrawing isNew isChosen={!goesOn && !isOff} />}>
        <NewBranch form={form} onEnter={onEnter} nowMs={nowMs} isChosen={!goesOn && !isOff} />
      </Tile>
      <Tile name={t('existingBranch')} testId="new-worktree-there" isChosen={goesOn && !isOff} isOff={isOff || there === null} isLocked={isMaking} radio={there ? radio('there') : null} drawing={<BranchDrawing isNew={false} isChosen={goesOn && !isOff} isQuiet={list.isOpen} />}>
        <BranchThere form={form} list={list} opener={opener} nowMs={nowMs} isChosen={goesOn && !isOff} />
      </Tile>
    </div>
  );
}

function Tile({ name, testId, isChosen, isOff, isLocked, radio, drawing, children }: { name: string; testId: string; isChosen: boolean; isOff: boolean; isLocked: boolean; radio: Record<string, unknown> | null; drawing: ReactNode; children: ReactNode }) {
  return (
    <div
      data-chosen={isChosen || undefined}
      className={cn(
        'relative h-31.5 min-w-0 rounded-panel border p-3.75 transition-colors duration-[var(--motion-fast)] ease-[var(--motion-ease)]',
        isChosen ? 'border-[color:var(--color-indigo-line-a90)] bg-[color:var(--color-overlay-2)]' : 'border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)]',
        !isChosen && !isOff && !isLocked && 'hover:border-[color:var(--color-border-strong)]',
        (isOff || isLocked) && 'opacity-55',
      )}
    >
      {/* A radio may hold no field, so it lies under them, over the whole tile. */}
      <button type="button" role="radio" aria-checked={isChosen} aria-label={name} data-testid={testId} disabled={radio === null} tabIndex={-1} {...radio} className={cn('absolute inset-0 rounded-panel', FOCUS_CLASS)} />
      <div className="pointer-events-none mb-2 flex h-5.5 items-center justify-between">
        <span aria-hidden className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</span>
        <RadioDot checked={isChosen} />
      </div>
      <div className="pointer-events-none flex gap-2 text-body leading-body">
        {drawing}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

const FIELD = 'pointer-events-auto relative z-10 flex h-8 w-full min-w-0 items-center gap-2 rounded-chip border border-[color:var(--color-border-strong)] bg-[color:var(--frame-panel)] px-2.25 text-body leading-body transition-colors focus-within:border-[color:var(--color-indigo-focus-ring)]';
const AT_REST = 'flex h-8 min-w-0 items-center gap-2 pl-2.5 text-[color:var(--color-text-secondary)]';
// Its words start under the name's.
const SECOND = 'mt-1 flex h-7 min-w-0 items-center justify-between gap-2 pl-2.5 text-[color:var(--color-text-secondary)]';
const LATE = 'flex-none text-label leading-label text-[color:var(--color-text-tertiary)]';

function NewBranch({ form, isChosen, onEnter, nowMs }: { form: WorktreeForm; isChosen: boolean; onEnter: () => void; nowMs: number }) {
  const t = useTranslations('workStatus.startWork');
  const errorId = useId();
  const { box, isMaking, hasNoCommit, isNameAtFault, refusal, place, edit } = form;
  const field = useRef<HTMLInputElement>(null);
  const [isEmptied, setIsEmptied] = useState(false);
  const name = box.branch ?? box.newBranch?.branch ?? '';
  const from = box.newBranch?.from ?? null;
  if (!isChosen) {
    return (
      <>
        <div className={AT_REST}><span className="truncate font-mono">{name}</span></div>
        <div className={SECOND}>{hasNoCommit ? t('noCommitName') : from ? <><span className="truncate font-mono">{from.name}</span><FetchedAt from={from} nowMs={nowMs} /></> : null}</div>
      </>
    );
  }
  return (
    <>
      <div className={cn(FIELD, isNameAtFault && 'border-[color:var(--color-danger-text)] focus-within:border-[color:var(--color-danger-text)]')}>
        <Input
          ref={field}
          aria-label={t('branch')}
          aria-invalid={isNameAtFault || undefined}
          aria-describedby={isNameAtFault ? errorId : undefined}
          data-testid="work-box-branch-field"
          frame="bare"
          value={isEmptied ? '' : name}
          placeholder={isEmptied ? name : undefined}
          readOnly={isMaking}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={({ target }) => {
            setIsEmptied(target.value === '');
            edit({ branch: target.value === '' ? null : target.value });
          }}
          onBlur={() => setIsEmptied(false)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.repeat || isImeComposing(event)) return;
            event.preventDefault();
            onEnter();
          }}
          className="w-full [&_input]:w-full [&_input]:font-mono"
        />
      </div>
      <div className={SECOND}>
        {isNameAtFault ? (
          <>
            <span id={errorId} role="alert" className="truncate text-[color:var(--color-danger-text)]">{t(refusal?.is === 'nameTaken' ? 'name.taken' : 'name.invalid')}</span>
            {refusal?.is === 'nameTaken' ? <FreeName typed={name} free={refusal.free} onTake={() => {
              edit({ branch: refusal.free });
              // The button goes with the fault.
              field.current?.focus({ preventScroll: true });
            }} /> : null}
          </>
        ) : from && place !== null ? (
          <>
            <Base project={place} from={from} startsFrom={box.startsFrom} isLocked={isMaking} onChoose={(startsFrom) => edit({ startsFrom })} />
            <FetchedAt from={from} nowMs={nowMs} />
          </>
        ) : null}
      </div>
    </>
  );
}

function FreeName({ typed, free, onTake }: { typed: string; free: string; onTake: () => void }) {
  const t = useTranslations('workStatus.startWork.name');
  const added = free.startsWith(typed) ? free.slice(typed.length) : null;
  return <Button size="xs" variant="outline" data-testid="new-worktree-free-name" title={free} className="pointer-events-auto relative z-10 flex-none" onClick={onTake}>{added === null || !/^-\d+$/.test(added) ? t('useFree') : t('append', { suffix: added })}</Button>;
}

function FetchedAt({ from, nowMs }: { from: StartingPoint; nowMs: number }) {
  const t = useTranslations('workStatus.startWork');
  const when = useWhen(nowMs);
  if (!from.isRemote) return null;
  return <span className={LATE}>{from.fetchedAt === null ? t('neverFetched') : t('fetchedAgo', { when: when(from.fetchedAt) })}</span>;
}

const AUTOMATIC = 'automatic';

function Base({ project, from, startsFrom, isLocked, onChoose }: { project: string; from: StartingPoint; startsFrom: ChosenStart | null; isLocked: boolean; onChoose: (startsFrom: ChosenStart | null) => void }) {
  const t = useTranslations('workStatus.startWork');
  const setting = useTranslations('settingsGathered.newTask');
  const told = useNewTaskChoices(project);
  const choices = told?.kind === 'read' ? told.settings.startingPoint : null;
  const kept = choices?.kept?.branch.reference ?? AUTOMATIC;
  const chosen = startsFrom === null ? kept : startsFrom.kind === 'automatic' ? AUTOMATIC : startsFrom.reference;
  return (
    <Select
      quiet
      size="sm"
      className="pointer-events-auto relative z-10 -ml-2.75 min-w-0 max-w-full font-mono [&_button]:pl-2.5"
      ariaLabel={`${t('from')}: ${from.name}`}
      says={from.name}
      data-testid="work-box-other-branch"
      disabled={choices === null || isLocked}
      value={chosen}
      options={[
        { value: AUTOMATIC, label: setting('automatic'), description: choices?.automatic ?? undefined },
        ...(choices?.branches ?? []).map(({ reference, name }) => ({ value: reference, label: name })),
      ]}
      onChange={(reference) => {
        if (reference !== chosen) onChoose(reference === kept ? null : reference === AUTOMATIC ? { kind: 'automatic' } : { kind: 'branch', reference });
      }}
    />
  );
}

function BranchThere({ form, list, opener, isChosen, nowMs }: { form: WorktreeForm; list: BranchList; opener: RefObject<HTMLButtonElement | null>; isChosen: boolean; nowMs: number }) {
  const t = useTranslations('workStatus.startWork');
  const { there, uncommitted, branches, isMaking } = form;
  const all = branches.choices?.length ?? 0;
  if (list.isOpen) {
    const found = list.rows.filter(({ is }) => is === 'branch').length;
    return (
      <>
        <div className={FIELD}>
          <Input
            autoFocus
            role="combobox"
            aria-label={t('branches.find')}
            aria-expanded
            aria-controls={list.listId}
            aria-activedescendant={list.active < 0 ? undefined : list.rowId(list.active)}
            aria-autocomplete="list"
            placeholder={t('branches.find')}
            data-testid="new-worktree-find"
            frame="bare"
            value={list.typed}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={({ target }) => list.type(target.value)}
            onKeyDown={list.onKeyDown}
            // Anything pressed outside the list closes it, as a list of choices does.
            onBlur={() => document.hasFocus() && list.leave()}
            className={cn('min-w-0 flex-1 [&_input]:w-full', list.typed !== '' && '[&_input]:font-mono')}
          />
          <ChevronDown size={ICON_SIZE.md} aria-hidden className="flex-none rotate-180 text-[color:var(--color-text-tertiary)]" />
        </div>
        <div className={SECOND}><span role="status" className="text-[color:var(--color-text-tertiary)]">{list.typed.trim() === '' ? t('branches.count', { count: all }) : found === 0 ? t('branches.none') : t('branches.matches', { all, count: found })}</span></div>
      </>
    );
  }
  if (there === null) return <div className={AT_REST}>{branches.choices === null ? null : t('branches.empty')}</div>;
  const second = <div className={SECOND}><SecondLine choice={there} uncommitted={uncommitted} nowMs={nowMs} /></div>;
  if (!isChosen) return <><div className={AT_REST}><BranchName name={there.name} /></div>{second}</>;
  return (
    <>
      <button
        ref={opener}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={false}
        aria-controls={list.listId}
        aria-label={`${t('existingBranch')}: ${there.name}`}
        data-testid="new-worktree-choose"
        disabled={isMaking}
        onClick={list.open}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown') return;
          event.preventDefault();
          list.open();
        }}
        className={cn(FIELD, 'text-left text-[color:var(--color-text-primary)] focus-visible:border-[color:var(--color-indigo-focus-ring)] focus-visible:outline-hidden')}
      >
        <BranchName name={there.name} />
        {there.remote === null ? null : <span className={LATE}>{there.remote}</span>}
        <ChevronDown size={ICON_SIZE.md} aria-hidden className="ml-auto flex-none text-[color:var(--color-text-tertiary)]" />
      </button>
      {second}
    </>
  );
}

function SecondLine({ choice, uncommitted, nowMs }: { choice: NonNullable<WorktreeForm['there']>; uncommitted: number | null; nowMs: number }) {
  const standWords = useStandWords();
  const when = useWhen(nowMs);
  const words = standWords(choice, uncommitted);
  if (words !== null) return <span className="min-w-0 truncate">{words}</span>;
  return <><span className="min-w-0 truncate">{choice.subject}</span>{choice.committedAtMs === null ? null : <span className={LATE}>{when(choice.committedAtMs)}</span>}</>;
}
