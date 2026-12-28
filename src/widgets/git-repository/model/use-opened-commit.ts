import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useRouter } from "@tanstack/react-router";

import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { writeArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";
import { useLatestRef } from "@/shared/lib/use-latest-ref";

/** The commit beside the list. `changedMeanwhile` is said of one opened from *See the lines*. */
export interface OpenedCommit {
  hash: string;
  changedMeanwhile: readonly string[];
}
export const NONE_MEANWHILE: readonly string[] = [];

/** Names the commit in the address, or none. Without `replace` it is a step Back returns from. */
export type NameCommit = (hash: string | null, options: { replace: boolean }) => Promise<unknown>;

const keyOf = (vaultPath: string, id: string | null) => `${vaultPath}:git-opened-commit${id === null ? "" : `:${id}`}`;

/** For a screen that sends the person to the history of what is checked out, with this commit open there. */
export const keepOpenedCommit = (vaultPath: string, opened: OpenedCommit): void => writeArrivalMemory(keyOf(vaultPath, null), opened);

/**
 * The past commit a person opened, and the address that names it: each one opened is a step Back
 * returns from. A plain arrival, as the rail makes, gives back what was open last among the commits of `id` (`CommitsOf`).
 * `onStep` hears of what a step back or forward opened, and again once the router has put the scrollers
 * back as that step left them.
 */
export function useOpenedCommit(vaultPath: string, id: string | null, named: string | null, nameCommit: NameCommit, onStep: (hash: string | null) => void) {
  const [opened, keep] = useArrivalMemory<OpenedCommit | null>(keyOf(vaultPath, id), null);
  const latest = useRef(opened);
  const heard = useLatestRef(onStep);
  /** The address asked for and not seen yet: an older one on its way is no step back. */
  const asked = useRef<{ hash: string | null } | null>(null);
  const goTo = useCallback(
    (hash: string | null, replace: boolean) => {
      const mine = { hash };
      asked.current = mine;
      void nameCommit(hash, { replace }).finally(() => {
        if (asked.current === mine) asked.current = null;
      });
    },
    [nameCommit],
  );
  const open = useCallback(
    (next: OpenedCommit | null, { replace = false }: { replace?: boolean } = {}) => {
      const before = latest.current?.hash ?? null;
      const hash = next?.hash ?? null;
      latest.current = next;
      keep(next);
      if (hash !== before) goTo(hash, replace);
    },
    [keep, goTo],
  );

  const step = useRef<{ hash: string | null } | null>(null);
  const router = useRouter();
  useEffect(
    () =>
      router.subscribe("onRendered", () => {
        if (step.current) heard.current(step.current.hash);
        step.current = null;
      }),
    [router, heard],
  );

  const hasArrived = useRef(false);
  useLayoutEffect(() => {
    const isArrival = !hasArrived.current;
    hasArrived.current = true;
    if (asked.current) {
      if (asked.current.hash === named) asked.current = null;
      return;
    }
    const hash = latest.current?.hash ?? null;
    if (hash === named) return;
    if (isArrival && named === null) {
      goTo(hash, true);
      return;
    }
    latest.current = named === null ? null : { hash: named, changedMeanwhile: NONE_MEANWHILE };
    keep(latest.current);
    if (isArrival) return;
    step.current = { hash: named };
    heard.current(named);
  }, [named, goTo, keep, heard]);

  return [opened, open] as const;
}
