import { useRouter } from '@tanstack/react-router';
import { useCallback, useRef } from 'react';

import type { ReviewSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';

export type StepAddress = Pick<ReviewSearch, 'commit' | 'files'>;

export interface ReviewSteps extends StepAddress {
  /** Names the step on show; `null` for the page itself. */
  key: string | null;
  openCommit: (hash: string) => void;
  openFiles: (of: NonNullable<ReviewSearch['files']>) => void;
  /** Leaves the files for what they were opened from. */
  leaveFiles: () => void;
  /** Leaves every step for the page itself. */
  leave: () => void;
  /** Takes the steps out of the address where it stands. */
  drop: () => void;
}

/**
 * The commit and the files open over Merged, as the address names them, so Back leaves one at a time.
 * A drawn way back goes the same way: it steps back to the entry the step was opened from, and only a
 * step an address opened, with no such entry, is taken out of the address in place.
 */
export function useReviewSteps({ commit, files }: StepAddress): ReviewSteps {
  const router = useRouter();
  const { history } = router;
  const replaceSearch = useReplaceSearch<ReviewSearch>();
  /** The entry each step on show was opened from, by its place in the history. */
  const openedFrom = useRef<number[]>([]);
  const isOpen = commit !== undefined || files !== undefined;

  const open = useCallback((step: StepAddress) => {
    const at = history.location.state.__TSR_index;
    openedFrom.current = [...openedFrom.current.filter((from) => from < at), at];
    void router.navigate({
      to: './',
      params: (current) => current,
      search: ({ view: _view, ...previous }) => ({ ...previous, ...step }),
      resetScroll: false,
    });
  }, [history, router]);

  /** Steps back over the last `count` steps, or writes `rest` where some of them have no entry to go back to. */
  const leaveLast = useCallback((count: number, rest: StepAddress) => {
    const at = history.location.state.__TSR_index;
    const from = openedFrom.current.filter((entry) => entry < at).at(-count);
    if (from !== undefined) history.go(from - at);
    else replaceSearch((previous) => ({ ...previous, ...rest }));
  }, [history, replaceSearch]);

  const drop = useCallback(() => replaceSearch(({ commit: _commit, files: _files, ...rest }) => rest), [replaceSearch]);
  return {
    commit,
    files,
    key: isOpen ? `${files ?? ''}:${commit ?? ''}` : null,
    openCommit: useCallback((hash) => open({ commit: hash, files: undefined }), [open]),
    openFiles: useCallback((of) => open({ files: of }), [open]),
    leaveFiles: () => leaveLast(1, { files: undefined }),
    leave: () => leaveLast(Number(commit !== undefined) + Number(files !== undefined), { commit: undefined, files: undefined }),
    drop,
  };
}
