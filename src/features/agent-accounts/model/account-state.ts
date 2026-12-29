import { limitLevel, limitPercent, LIMIT_WINDOWS, type LimitLevel, type LimitWindow } from '@/entities/agent-usage';
import {
  terminalAccount,
  type AccountRefusal,
  type AccountRow,
  type AccountUsage,
  type SignInSeen,
} from '@/shared/lib/agent-accounts/agent-accounts-link';

import { isOldReading, timePassed } from './time-passed';

/** What the link said of one account; `late` while no answer came within its wait, `failed` when the app itself did. */
export type Answer = SignInSeen | { is: 'refused'; why: AccountRefusal } | 'late' | 'failed';

/** Who is signed in on one account. `address` is the one last accepted, for a state in which nothing newer is known. */
export type AccountSignIn =
  | { is: 'asking'; address: string | null; late: boolean }
  /** `address` is null where the tool names none. */
  | { is: 'signedIn'; address: string | null }
  | { is: 'switched'; address: string; before: string }
  | { is: 'key'; name: string | null }
  | { is: 'signedOut' }
  | { is: 'shellDecides' }
  | { is: 'folderGone' }
  | { is: 'tooOld' | 'notRead' | 'noShell' | 'noProgram'; address: string | null };

/** The program a terminal opens; `path` is null for an alias or a function of the shell. */
export interface TerminalProgram {
  path: string | null;
  version: string | null;
}

export interface UsedLimit {
  window: LimitWindow;
  /** Rounded as shown; may pass 100. */
  percent: number;
  level: LimitLevel;
  resetsAt: number;
  /** The share of the window that is over; null where that cannot be told. */
  passed: number | null;
}

export type ShownUsage =
  /** `isOld`: the last answer with figures is more than an hour ago, so they are drawn back and say when they were read. */
  | { is: 'figures'; limits: UsedLimit[]; readAt: number; isOld: boolean }
  | { is: 'afterAnswer' }
  | { is: 'notGiven' };

export interface AccountState {
  id: string;
  isComputer: boolean;
  /** Null for the terminal's own account until the person names it. */
  name: string | null;
  /** Null for the terminal's own account. */
  folder: string | null;
  /** The one last accepted. */
  address: string | null;
  signIn: AccountSignIn;
  opensNewTasks: boolean;
  /** Whether a press may make new tasks open on it. */
  canOpenNewTasks: boolean;
  usedIn: string[];
  /** Null where the shell decides the account, since the figures would be another one's. */
  usage: ShownUsage | null;
}

/** Only the tool's own word means signed out; whatever Atlas could not read keeps the address it knew. */
export function signInOf(answer: Answer | undefined, address: string | null): AccountSignIn {
  if (answer === undefined || answer === 'late') return { is: 'asking', address, late: answer === 'late' };
  if (answer === 'failed') return { is: 'notRead', address };
  if (answer.is === 'noShell' || answer.is === 'noProgram') return { is: answer.is, address };
  if (answer.is === 'refused' && answer.why.is === 'folderGone') return { is: 'folderGone' };
  if (answer.is !== 'program') return { is: 'notRead', address };
  const { signIn, before } = answer;
  switch (signIn.is) {
    case 'signedIn':
      return before !== null && signIn.address !== null
        ? { is: 'switched', address: signIn.address, before }
        : { is: 'signedIn', address: signIn.address };
    case 'key':
      return { is: 'key', name: signIn.name };
    case 'signedOut':
    case 'shellDecides':
      return { is: signIn.is };
    case 'notAsked':
      return { is: 'tooOld', address };
    case 'unclear':
      return { is: 'notRead', address };
  }
}

export function programOf(answer: Answer | undefined): TerminalProgram | null {
  return typeof answer === 'object' && answer.is === 'program' ? { path: answer.path, version: answer.version } : null;
}

/** A window that started anew since the list was read says nothing about the new one. */
export function usageOf(usage: AccountUsage, nowMs: number): ShownUsage {
  if (usage.is !== 'figures') return usage;
  const limits = LIMIT_WINDOWS.flatMap((window): UsedLimit[] => {
    const limit = usage[window];
    if (!limit || limit.resetsAt <= nowMs) return [];
    const percent = limitPercent(limit.percent / 100);
    return [{ window, percent, level: limitLevel(percent), resetsAt: limit.resetsAt, passed: timePassed({ window, resetsAt: limit.resetsAt, readAt: usage.readAt }, nowMs) }];
  });
  return limits.length === 0 ? { is: 'afterAnswer' } : { is: 'figures', limits, readAt: usage.readAt, isOld: isOldReading(usage.readAt, nowMs) };
}

/**
 * The accounts as a screen shows them, and the key every one of them runs on, if one does: it is then said once and
 * choosing an account changes nothing. O(accounts).
 */
export function accountsOf(
  rows: readonly AccountRow[],
  answers: Readonly<Record<string, Answer | undefined>>,
  nowMs: number,
): { accounts: AccountState[]; keyOfAll: string | null } {
  const signIns = rows.map((row): AccountSignIn => {
    if (!row.folderIsThere) return { is: 'folderGone' };
    const signIn = signInOf(answers[row.id], row.address);
    // What the last question found holds until the account is asked again.
    return signIn.is === 'asking' && row.shellDecides ? { is: 'shellDecides' } : signIn;
  });
  const keys = signIns.filter((signIn) => signIn.is !== 'folderGone').map((signIn) => (signIn.is === 'key' ? signIn.name : null));
  const first = keys[0] ?? null;
  const keyOfAll = keys.length > 1 && keys.every((key) => key === first) ? first : null;
  const accounts = rows.map((row, index): AccountState => {
    const signIn = signIns[index]!;
    const isComputer = row.id === terminalAccount;
    return {
      id: row.id,
      isComputer,
      name: row.name,
      folder: row.folder,
      address: row.address,
      signIn,
      opensNewTasks: row.opensNewTasks,
      // The terminal's own opens whatever the shell decides; a listed one opens past the shell, save a script that names another.
      canOpenNewTasks: keyOfAll === null && signIn.is !== 'folderGone' && (isComputer || signIn.is !== 'shellDecides'),
      usedIn: row.usedIn,
      usage: signIn.is === 'shellDecides' ? null : usageOf(row.usage, nowMs),
    };
  });
  return { accounts, keyOfAll };
}
