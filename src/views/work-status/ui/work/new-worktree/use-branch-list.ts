import { useId, useState, type KeyboardEvent } from 'react';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

import { branchesNamed, canBeChosen, type BranchChoice } from '../../../model/work/branch-choices';
import type { BranchesThere } from '../../../model/work/use-branch-choices';

export type ListRow = { is: 'branch'; choice: BranchChoice } | { is: 'makeNew'; name: string } | { is: 'fetch' };

export interface BranchList {
  isOpen: boolean;
  typed: string;
  rows: readonly ListRow[];
  /** The row under the keys; -1 where none can be chosen. */
  active: number;
  fetching: 'no' | 'runs' | 'failed';
  listId: string;
  rowId: (index: number) => string;
  open: () => void;
  /** The focus went elsewhere by itself. */
  leave: () => void;
  type: (typed: string) => void;
  point: (index: number) => void;
  press: (index: number) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

const canBePressed = (row: ListRow): boolean => row.is !== 'branch' || canBeChosen(row.choice);

function rowsOf({ choices, remote }: BranchesThere, typed: string): ListRow[] {
  const found = branchesNamed(choices ?? [], typed).map((choice): ListRow => ({ is: 'branch', choice }));
  if (found.length > 0 || choices === null) return found;
  const name = typed.trim();
  return [...(name === '' ? [] : [{ is: 'makeNew' as const, name }]), ...(remote === null ? [] : [{ is: 'fetch' as const }])];
}

export interface BranchListParts {
  branches: BranchesThere;
  chosen: string | null;
  /** Called before the list comes or goes, for whoever moves the height. */
  onTurn: () => void;
  onChoose: (reference: string) => void;
  onMakeNew: (name: string) => void;
  /** The keys closed it, so somebody has to take the focus it had. */
  onClosed: (by: 'choice' | 'cancel') => void;
}

/** The list of branches while it is open: what is typed, the row under the keys and what a press on it does. */
export function useBranchList({ branches, chosen, onTurn, onChoose, onMakeNew, onClosed }: BranchListParts): BranchList {
  const listId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [pointed, setPointed] = useState<number | null>(null);
  const [fetching, setFetching] = useState<BranchList['fetching']>('no');
  const rows = isOpen ? rowsOf(branches, typed) : [];
  const chosenAt = typed === '' ? rows.findIndex((row) => row.is === 'branch' && row.choice.reference === chosen) : -1;
  const resting = chosenAt >= 0 ? chosenAt : rows.findIndex(canBePressed);
  const active = pointed !== null && pointed < rows.length ? pointed : resting;

  const leave = () => {
    onTurn();
    setIsOpen(false);
  };
  const cancel = () => {
    leave();
    onClosed('cancel');
  };
  const press = (index: number) => {
    const row = rows[index];
    if (!row || !canBePressed(row) || fetching === 'runs') return;
    if (row.is === 'fetch') {
      setFetching('runs');
      return void branches.fetch().then((hasCome) => setFetching(hasCome ? 'no' : 'failed'));
    }
    if (row.is === 'branch') onChoose(row.choice.reference);
    else onMakeNew(row.name);
    leave();
    onClosed('choice');
  };
  const move = (step: 1 | -1) => {
    for (let next = active + step; next >= 0 && next < rows.length; next += step) {
      if (canBePressed(rows[next]!)) return setPointed(next);
    }
  };
  return {
    isOpen,
    typed,
    rows,
    active,
    fetching,
    listId,
    rowId: (index) => `${listId}-${index}`,
    open() {
      onTurn();
      setTyped('');
      setPointed(null);
      setFetching('no');
      setIsOpen(true);
      // A branch may have come since the window opened.
      void branches.readAgain();
    },
    leave,
    type(next) {
      setTyped(next);
      setPointed(null);
      setFetching('no');
    },
    point: setPointed,
    press,
    onKeyDown(event) {
      if (isImeComposing(event)) return;
      const answers: Record<string, () => void> = { ArrowDown: () => move(1), ArrowUp: () => move(-1), Enter: () => press(active), Escape: cancel, Tab: cancel };
      const answer = answers[event.key];
      if (!answer) return;
      event.preventDefault();
      // The window behind closes at Escape too, and this one belongs to the list.
      event.stopPropagation();
      answer();
    },
  };
}
