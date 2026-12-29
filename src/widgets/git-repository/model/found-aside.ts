import { useCallback, useEffect, useEffectEvent } from "react";

import type { ListedRefs } from "@/shared/contract/git-history";
import { findSetAside, type FoundAside } from "@/shared/lib/git/repository/branch-acts";

import { folderMemory } from "./folder-memory";
import { asOwnAct } from "./own-acts";

/** What an act that was cut off, by a crash for example, had set aside. */
export interface FoundNotice {
  found: FoundAside;
  /** A press found it and did nothing else: the same press again goes on. */
  isHeldUp: boolean;
}

interface FoundState {
  /** One look for each repository and start of the app; after it every act looks for itself. */
  hasLooked: boolean;
  /** Stands until the person closes it: it names files that lie elsewhere than they were. */
  notice: FoundNotice | null;
}

const isNothing = ({ back, beside, kept, stashes }: FoundAside) => back.length + beside.length + kept.length + stashes.length === 0;

/** By the top of the repository, so two folders open in one of them share the look and the notice. */
const foundAside = folderMemory<FoundState>("git-found-aside", { hasLooked: false, notice: null });

/** The look puts files back, so the repository is read again before it is told. */
async function lookOnce(vaultPath: string, top: string, readAgain: () => Promise<unknown>) {
  if (foundAside.of(top).hasLooked) return;
  foundAside.change(top, { hasLooked: true });
  const answer = await asOwnAct(vaultPath, () => findSetAside(vaultPath));
  // One that failed says nothing: the next press looks, and answers in its own words.
  if (answer.kind !== "ok" || isNothing(answer.value)) return;
  await readAgain();
  // A press was faster, and was told more: by now the files it found are back.
  if (foundAside.of(top).notice === null) foundAside.change(top, { notice: { found: answer.value, isHeldUp: false } });
}

/** What a stash that was cut off left, looked for once as the repository's top is known; `null` before that. */
export function useFoundAside({ vaultPath, top, readAgain }: { vaultPath: string | null; top: string | null; readAgain: () => Promise<unknown> }): FoundNotice | null {
  const look = useEffectEvent((folder: string, repository: string) => void lookOnce(folder, repository, readAgain));
  useEffect(() => {
    if (vaultPath !== null && top !== null) look(vaultPath, top);
  }, [vaultPath, top]);
  return foundAside.use(top ?? "")[0].notice;
}

/** For the acts: what a press found, that another one was begun, and that the person has read it. */
export function useFoundNotice(top: string | null) {
  const tellFound = useCallback((found: FoundAside, isHeldUp = true) => void (top !== null && foundAside.change(top, { notice: { found, isHeldUp } })), [top]);
  const wasPressed = useCallback(() => {
    const notice = top === null ? null : foundAside.of(top).notice;
    if (top !== null && notice?.isHeldUp) foundAside.change(top, { notice: { ...notice, isHeldUp: false } });
  }, [top]);
  const closeFound = useCallback(() => void (top !== null && foundAside.change(top, { notice: null })), [top]);
  return { tellFound, wasPressed, closeFound };
}

/** The parts of it that still stand: a stash that was popped or deleted since holds nothing any more. */
export function standingOfFound({ found, isHeldUp }: FoundNotice, refs: ListedRefs | null): FoundNotice | null {
  const isListed = (hash: string) => refs === null || refs.leftOut.stashes > 0 || refs.stashes.some((stash) => stash.hash === hash);
  const now = { ...found, stashes: found.stashes.filter(isListed) };
  return isNothing(now) ? null : { found: now, isHeldUp };
}
