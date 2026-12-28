import { useRouter } from '@tanstack/react-router';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { VaultDoc } from '@/entities/docs-vault';
import { useLocalVaultState } from '@/entities/vault-session';
import type { ReviewSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import type { Question } from './review-queue';

export interface ReadBeside {
  /** The other document on show in place of the asked one; `null` for the asked one itself. */
  doc: VaultDoc | null;
  open: (slug: string) => void;
  /** Returns to the asked document. */
  leave: () => void;
}

/**
 * A document read while a question about another stays: the address names it (`read`), so Back returns
 * to the asked one and a visit elsewhere comes back to what was read. Going from one to the next keeps a
 * single step, so one Back always returns. It belongs to the question it was opened under and leaves with it.
 */
export function useReadBeside(question: Question | null, read: string | undefined): ReadBeside {
  const router = useRouter();
  const { history } = router;
  const replaceSearch = useReplaceSearch<ReviewSearch>();
  const { manifest } = useLocalVaultState('manifest');
  const key = question?.key ?? null;
  const askedSlug = question?.row.docSlug ?? null;
  const [under, setUnder] = useState({ key, read });
  if (key !== null && (under.key === null || under.read !== read)) setUnder({ key, read });
  const isLeft = read !== undefined && key !== null && under.key !== null && under.read === read && under.key !== key;
  const doc = useMemo(
    () => (read === undefined || isLeft || read === askedSlug ? null : manifest?.docs.find(({ slug }) => slug === read) ?? null),
    [read, isLeft, askedSlug, manifest],
  );
  const drop = useCallback(() => void replaceSearch(({ read: _read, ...rest }) => rest), [replaceSearch]);
  useLayoutEffect(() => {
    if (isLeft) drop();
  }, [isLeft, drop]);

  /** The history entry the asked document stood on; none when an address opened this one. */
  const openedFrom = useRef<number | null>(null);
  const leave = useCallback(() => {
    const at = history.location.state.__TSR_index;
    if (openedFrom.current === null || openedFrom.current >= at) return drop();
    history.go(openedFrom.current - at);
  }, [drop, history]);
  const open = useCallback((slug: string) => {
    if (slug === askedSlug) {
      if (doc !== null) leave();
      return;
    }
    if (doc !== null) {
      void replaceSearch((previous) => ({ ...previous, read: slug }));
      return;
    }
    openedFrom.current = history.location.state.__TSR_index;
    void router.navigate({
      to: './',
      params: (current) => current,
      search: ({ view: _view, ...previous }) => ({ ...previous, read: slug }),
      resetScroll: false,
    });
  }, [askedSlug, doc, history, leave, replaceSearch, router]);
  return useMemo(() => ({ doc, open, leave }), [doc, open, leave]);
}
