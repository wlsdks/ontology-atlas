import { useEffect, useId, useState, type KeyboardEvent } from 'react';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

import { branchesNamed, canBeChosen, type BranchChoice } from '../../../model/work/branch-choices';
import type { BranchesThere } from '../../../model/work/use-branch-choices';

export type ListRow = { is: 'branch'; choice: BranchChoice } | { is: 'makeNew'; name: string } | { is: 'fetch' };

export interface BranchList {
  typed: string;
  rows: readonly ListRow[];
  /** The row under the keys; -1 until a key or the pointer reaches one, or where none can be chosen. */
  active: number;
  fetching: 'no' | 'runs' | 'failed';
  listId: string;
  rowId: (index: number) => string;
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
  onChoose: (reference: string) => void;
  onMakeNew: (name: string) => void;
}

/** The list of branches: what is typed, the row under the keys and what a press on it does. */
export function useBranchList({ branches, chosen, onChoose, onMakeNew }: BranchListParts): BranchList {
  const listId = useId();
  const [typed, setTyped] = useState('');
  const [pointed, setPointed] = useState<number | null>(null);
  const [fetching, setFetching] = useState<BranchList['fetching']>('no');
  const rows = rowsOf(branches, typed);
  const chosenAt = typed === '' ? rows.findIndex((row) => row.is === 'branch' && row.choice.reference === chosen) : -1;
  const resting = chosenAt >= 0 || typed.trim() === '' ? chosenAt : rows.findIndex(canBePressed);
  const active = pointed !== null && pointed < rows.length ? pointed : resting;

  // A branch may have come since the page read them.
  const { readAgain } = branches;
  useEffect(() => void readAgain(), [readAgain]);

  const press = (index: number) => {
    const row = rows[index];
    if (!row || !canBePressed(row) || fetching === 'runs') return;
    if (row.is === 'fetch') {
      setFetching('runs');
      return void branches.fetch().then((hasCome) => setFetching(hasCome ? 'no' : 'failed'));
    }
    if (row.is === 'branch') onChoose(row.choice.reference);
    else onMakeNew(row.name);
  };
  const move = (step: 1 | -1) => {
    for (let next = active + step; next >= 0 && next < rows.length; next += step) {
      if (canBePressed(rows[next]!)) return setPointed(next);
    }
  };
  return {
    typed,
    rows,
    active,
    fetching,
    listId,
    rowId: (index) => `${listId}-${index}`,
    type(next) {
      setTyped(next);
      setPointed(null);
      setFetching('no');
    },
    point: setPointed,
    press,
    onKeyDown(event) {
      if (isImeComposing(event)) return;
      const answers: Record<string, () => void> = { ArrowDown: () => move(1), ArrowUp: () => move(-1), Enter: () => press(active) };
      const answer = answers[event.key];
      if (!answer) return;
      event.preventDefault();
      answer();
    },
  };
}
