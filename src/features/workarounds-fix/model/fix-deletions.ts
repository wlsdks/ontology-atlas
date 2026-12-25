import type { FixWorktreeLoss } from '@/shared/contract/workarounds';
import { offer, press } from '@/shared/lib/atlas-client/act';

const offerToDelete = (branch: string) => offer('fix_worktree_delete', { branch });
type Offered = Extract<Awaited<ReturnType<typeof offerToDelete>>, { kind: 'ok' }>['value'];

/** Where the deletion of one fix stands. The question holds what is lost with it. */
export type FixDeletion =
  | { step: 'looking' }
  /** `isChanged`: the person had said yes to another state of it, so nothing was deleted. */
  | { step: 'asking'; loss: FixWorktreeLoss; isChanged: boolean }
  | { step: 'deleting' }
  | { step: 'refused'; code: string }
  /** Atlas would have deleted it unasked, and found work in it. */
  | { step: 'holdsWork'; loss: FixWorktreeLoss }
  | { step: 'deleted' }
  | { step: 'branchKept' }
  /** It was begun, and nobody can say how it ended. */
  | { step: 'unknown' };

export type FixDeletionsShown = Readonly<Record<string, FixDeletion>>;

/**
 * What deleting a fix's worktree came to, kept outside any screen as its run is: the person may
 * leave the map while Atlas deletes, and hears the end when they come back.
 */
export interface FixDeletions {
  read: () => FixDeletionsShown;
  subscribe: (listener: () => void) => () => void;
  /** Reads what would be lost and asks. */
  ask: (fixId: string) => Promise<void>;
  /** Presses the offer the open question shows. */
  confirm: (fixId: string) => Promise<void>;
  /** Unasked, so only a worktree that holds nothing. */
  deleteIfEmpty: (fixId: string) => Promise<void>;
  /** Closes the question, or what the last deletion came to. */
  dismiss: (fixId: string) => void;
}

const holdsNothing = ({ stands, commits, unnamedCommits, deleted, uncommitted, leftOut, ignored, checked }: FixWorktreeLoss) =>
  stands === 'whole' &&
  unnamedCommits + deleted === 0 &&
  [commits, uncommitted.paths, leftOut.paths, ignored.paths, checked.paths].every((lost) => lost.length === 0);

export function createFixDeletions({
  onGone,
  onLookAgain,
}: {
  /** The fix's worktree is gone, so nothing of it runs any more. */
  onGone: (fixId: string) => void;
  /** Git's list of fixes may have changed. */
  onLookAgain: () => void;
}): FixDeletions {
  let shown: FixDeletionsShown = {};
  const offers = new Map<string, Offered>();
  const listeners = new Set<() => void>();

  const publish = (next: FixDeletionsShown) => {
    shown = next;
    listeners.forEach((listener) => listener());
  };
  const say = (fixId: string, deletion: FixDeletion) => publish({ ...shown, [fixId]: deletion });
  const dismiss = (fixId: string) => {
    offers.delete(fixId);
    if (!shown[fixId]) return;
    const { [fixId]: _closed, ...others } = shown;
    publish(others);
  };
  const isBusy = (fixId: string) => ['looking', 'deleting'].includes(shown[fixId]?.step ?? '');

  const look = async (fixId: string): Promise<Offered | null> => {
    say(fixId, { step: 'looking' });
    const reply = await offerToDelete(fixId);
    if (reply.kind === 'ok') return reply.value;
    say(fixId, { step: 'refused', code: reply.failure.code });
    return null;
  };

  const question = async (fixId: string, isChanged: boolean) => {
    const offered = await look(fixId);
    if (offered) {
      offers.set(fixId, offered);
      say(fixId, { step: 'asking', loss: offered.shown, isChanged });
      return;
    }
    const answer = shown[fixId];
    if (answer?.step !== 'refused' || answer.code !== 'fix-unknown') return;
    onGone(fixId);
    onLookAgain();
  };

  /** How it ended; the run is forgotten only once its worktree is gone. */
  const carryOut = async (offered: Offered, fixId: string): Promise<FixDeletion> => {
    say(fixId, { step: 'deleting' });
    const pressed = await press(offered);
    if (pressed.kind === 'failed') return { step: 'refused', code: pressed.failure.code };
    const ended = pressed.kind === 'ok' ? pressed.value[0] : undefined;
    if (ended?.kind === 'not-done') return { step: 'refused', code: ended.failure.code };
    if (ended?.kind !== 'done') return { step: 'unknown' };
    return { step: ended.did === 'whole' ? 'deleted' : 'branchKept' };
  };

  return {
    read: () => shown,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async ask(fixId) {
      if (!isBusy(fixId)) await question(fixId, false);
    },
    async confirm(fixId) {
      const offered = offers.get(fixId);
      if (!offered) return;
      offers.delete(fixId);
      const ended = await carryOut(offered, fixId);
      if (ended.step === 'refused' && ended.code === 'target-changed') return question(fixId, true);
      say(fixId, ended);
      if (ended.step === 'deleted' || ended.step === 'branchKept') onGone(fixId);
      onLookAgain();
    },
    async deleteIfEmpty(fixId) {
      if (isBusy(fixId)) return;
      const offered = await look(fixId);
      if (!offered) return;
      if (holdsNothing(offered.shown)) say(fixId, await carryOut(offered, fixId));
      else say(fixId, { step: 'holdsWork', loss: offered.shown });
      onLookAgain();
    },
    dismiss,
  };
}
