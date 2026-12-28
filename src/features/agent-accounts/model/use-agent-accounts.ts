import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { AccountList, AccountRefusal, AccountRow, AccountTold, AccountUsage } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { terminalAccount } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';
import { announceAgentRuntimesChanged, onAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';

import { accountsOf, programOf, signInOf, type AccountSignIn, type AccountState, type Answer, type TerminalProgram } from './account-state';
import { askInTurn } from './ask-in-turn';

export type AccountAct = 'choose' | 'accept' | 'rename' | 'takeOff' | 'putBack' | 'repick' | 'showFolder';

export interface AgentAccounts {
  /** `reading` until the list is there; `lost` when it cannot be read, which is never shown as no accounts. */
  list:
    | { is: 'reading' }
    | { is: 'lost'; why: AccountRefusal }
    | { is: 'read'; accounts: AccountState[]; keyOfAll: string | null };
  /** What the person's terminal opens for Claude Code; null until the shell answered, and where it finds none. */
  program: TerminalProgram | null;
  /** Null when Codex was not asked about. */
  codex: { signIn: AccountSignIn; program: TerminalProgram | null } | null;
  nowMs: number;
  /** The act that runs; every other waits for it. */
  busy: { act: AccountAct; id: string } | null;
  /** Why the last act changed nothing. The next one takes it away. */
  refusal: { act: AccountAct; id: string; why: AccountRefusal } | null;
  /** The account that just left the list and where it stood, for its way back. */
  takenOff: { account: AccountState; at: number } | null;
  choose: (id: string) => void;
  accept: (id: string) => void;
  rename: (id: string, name: string) => void;
  takeOff: (id: string) => void;
  putBack: () => void;
  repick: (id: string, dialogTitle: string) => void;
  showFolder: (id: string) => void;
  /** After an account was added elsewhere on the screen. */
  lookAgain: () => void;
  /** Asks about this one alone, past its answer from before: an account's id, or `codex`. */
  askAgain: (id: string) => void;
}

const CODEX = 'codex';
/** How often the figures are read anew while the screen shows: a window starts anew at a minute. */
const USAGE_MS = 60_000;

/** How long the app shares an answer: one that was not asked for afresh may be this old. */
const SHARED_MS = 60_000;
/** Whoever signs in elsewhere is away for longer, so only a younger answer will do when they come back. */
const AWAY_MS = 10_000;

type Holds = Readonly<Record<string, number | undefined>>;
type Vouched = Readonly<Record<string, AccountUsage | undefined>>;

const isNewer = (usage: AccountUsage, holdsAt: number | undefined) => usage.is === 'figures' && holdsAt !== undefined && usage.readAt >= holdsAt;

/**
 * What each account's row may show as used. Figures newer than the answer of who is signed in may be somebody else's, so the
 * ones before them stay until the tool was asked again. The same object while nothing changed.
 */
function vouchedOf(rows: readonly AccountRow[], holds: Holds, last: Vouched): Vouched {
  const changed = rows.filter((row) => last[row.id] !== row.usage && (last[row.id] === undefined || !isNewer(row.usage, holds[row.id])));
  return changed.length === 0 ? last : { ...last, ...Object.fromEntries(changed.map((row) => [row.id, row.usage])) };
}

const signInIn = (answer: Answer | undefined) => (typeof answer === 'object' && answer.is === 'program' ? JSON.stringify(answer.signIn) : null);

const isSignedOut = (answer: Answer | undefined) => typeof answer === 'object' && answer.is === 'program' && answer.signIn.is === 'signedOut';

/** The person may have mended it since, so such an answer from before will not do. */
const saysWhatIsMissing = (answer: Answer | undefined) => isSignedOut(answer) || (typeof answer === 'object' && answer.is === 'noProgram');

/**
 * The accounts new tasks can open with, for a screen a person looks at: the list first, which asks nobody, then each
 * account's tool one after another from the top, and Codex last. Null where Work opens no terminals: a system other
 * than macOS, or a browser.
 */
export function useAgentAccounts({ claude = true, codex = false }: { claude?: boolean; codex?: boolean } = {}): AgentAccounts | null {
  const [supported, setSupported] = useState(true);
  const [told, setTold] = useState<AccountTold<AccountList> | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer | undefined>>({});
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState<AgentAccounts['busy']>(null);
  const [refusal, setRefusal] = useState<AgentAccounts['refusal']>(null);
  const [takenOff, setTakenOff] = useState<AgentAccounts['takenOff']>(null);
  const nowMs = useVisibleClock(USAGE_MS);
  const latest = useRef(answers);
  useEffect(() => { latest.current = answers; }, [answers]);
  /** The time as of which each account's answer surely holds. */
  const [holds, setHolds] = useState<Holds>({});
  const latestHolds = useRef(holds);
  const [vouched, setVouched] = useState<Vouched>({});
  /** When the person last came: whoever they signed in as before that has to show. */
  const cameAt = useRef(0);
  /** The newest reading of the list; an older one that answers later is dropped. */
  const reading = useRef(0);

  const readList = useCallback(async () => {
    const mine = ++reading.current;
    let list: AccountTold<AccountList>;
    try {
      list = await agentAccountsLink.list();
    } catch {
      list = { is: 'refused', why: { is: 'listLost', why: 'unreadable' } };
    }
    if (mine !== reading.current) return null;
    if (list.is === 'refused' && list.why.is === 'notSupportedHere') setSupported(false);
    else setTold(list);
    return list;
  }, []);
  const lookAgain = useCallback(() => setRound((last) => last + 1), []);
  /** How often a fresh look was wanted, and which of them each account was last asked for: a round cut short still owes the rest. */
  const wanted = useRef(0);
  const askedFor = useRef<Record<string, number>>({});
  /** The row that found the change was asked past older answers itself. */
  const isOwnNews = useRef(false);

  useEffect(() => onAgentRuntimesChanged((signedIn) => {
    if (signedIn === null && !isOwnNews.current) wanted.current += 1;
    lookAgain();
  }), [lookAgain]);

  const note = useCallback((key: string, askedAt: number, afresh: boolean) => {
    const holdsAt = Math.max(latestHolds.current[key] ?? 0, afresh ? askedAt : askedAt - SHARED_MS);
    latestHolds.current = { ...latestHolds.current, [key]: holdsAt };
    setHolds(latestHolds.current);
  }, []);

  const asking = useRef(new Set<string>());
  /** Asks about one account by itself. `quiet` keeps what was shown until the answer is there. */
  const askOne = useCallback(async (key: string, { quiet, afresh = true }: { quiet: boolean; afresh?: boolean }) => {
    if (asking.current.has(key)) return;
    asking.current.add(key);
    if (!quiet) setAnswers((last) => ({ ...last, [key]: undefined }));
    const before = latest.current[key];
    const wasSignedOut = isSignedOut(before);
    const askedAt = Date.now();
    let answer: Answer;
    try {
      answer = (await agentAccountsLink.whoIsSignedIn(key === CODEX ? 'codex' : 'claude', key === CODEX ? undefined : key, { afresh, pressed: !quiet })) ?? 'late';
    } catch {
      answer = 'failed';
    }
    asking.current.delete(key);
    if (quiet && answer === 'late') return;
    if (answer !== 'late') note(key, askedAt, afresh);
    // Another name takes the figures of the one before with it, so the list is read before that name shows.
    if (key !== CODEX && signInIn(before) !== signInIn(answer)) await readList();
    setAnswers((last) => ({ ...last, [key]: answer }));
    // Detection reads the same sign-in, so a chat that waited for it can open.
    if (quiet && wasSignedOut && !isSignedOut(answer)) {
      isOwnNews.current = true;
      announceAgentRuntimesChanged();
      isOwnNews.current = false;
    }
    // The same question goes on; asked again it is waited for.
    if (answer === 'late') lookAgain();
  }, [lookAgain, note, readList]);

  const isAskingAll = useRef(false);
  /** One after another, as the app does, and none once nobody looks. */
  const askQuietly = useCallback(async (keys: readonly string[], { afresh }: { afresh: boolean }) => {
    if (isAskingAll.current) return;
    isAskingAll.current = true;
    for (const key of keys) {
      if (document.visibilityState !== 'visible') break;
      await askOne(key, { quiet: true, afresh: afresh || saysWhatIsMissing(latest.current[key]) || Date.now() - (latestHolds.current[key] ?? 0) >= AWAY_MS });
    }
    isAskingAll.current = false;
  }, [askOne]);

  /* The person may have signed in as somebody else in a terminal; when they come back every row has looked for itself. A
     row that says "signed out" or that there is no program sent them there, so it takes no answer from before. */
  useEffect(() => {
    cameAt.current = Date.now();
    const cameBack = () => {
      if (document.visibilityState !== 'visible') return;
      cameAt.current = Date.now();
      void askQuietly(Object.keys(latest.current), { afresh: false });
    };
    window.addEventListener('focus', cameBack);
    document.addEventListener('visibilitychange', cameBack);
    return () => {
      window.removeEventListener('focus', cameBack);
      document.removeEventListener('visibilitychange', cameBack);
    };
  }, [askQuietly]);
  /** Each account's first answer may be from before this visit, and the person signed in since. */
  const arrived = useRef(new Set<string>());

  useEffect(() => {
    let left = false;
    let stop: (() => void) | undefined;
    const look = async () => {
      const list = claude ? await readList() : null;
      if (left || (list?.is === 'refused' && list.why.is === 'notSupportedHere')) return;
      const rows = list?.is === 'done' ? list.value.accounts : [];
      const ids = rows.filter((row) => row.folderIsThere).map((row) => row.id);
      let askedAt = 0;
      let afresh = false;
      stop = askInTurn(
        codex ? [...ids, CODEX] : ids,
        (key) => {
          askedAt = Date.now();
          // Once for each look: after a late answer the same question is waited for, not put anew.
          afresh = (askedFor.current[key] ?? 0) < wanted.current;
          askedFor.current[key] = wanted.current;
          return key === CODEX ? agentAccountsLink.whoIsSignedIn('codex', undefined, { afresh, pressed: afresh }) : agentAccountsLink.whoIsSignedIn('claude', key, { afresh, pressed: afresh });
        },
        (key, answer) => {
          if (typeof answer === 'object' && answer.is === 'notSupportedHere') setSupported(false);
          // What was found before stays while the tool takes its time to say it again.
          else setAnswers((last) => (answer === 'late' && last[key] !== undefined ? last : { ...last, [key]: answer }));
          if (answer === 'late') return;
          note(key, askedAt, afresh);
          if (arrived.current.has(key)) return;
          arrived.current.add(key);
          const row = rows.find(({ id }) => id === key);
          if (!afresh && (saysWhatIsMissing(answer) || (row && isNewer(row.usage, latestHolds.current[key])))) void askOne(key, { quiet: true });
        },
      );
    };
    void look();
    return () => {
      left = true;
      stop?.();
    };
  }, [claude, codex, round, readList, askOne, note]);

  const readAt = useRef(nowMs);
  useEffect(() => {
    if (!claude || readAt.current === nowMs) return;
    readAt.current = nowMs;
    /* An answer from before the figures, or from before the person came back, says nothing of who is signed in now. */
    const askWhereOwed = async () => {
      const list = await readList();
      if (list?.is !== 'done') return;
      const isOwed = ({ id, usage }: AccountRow) => {
        const holdsAt = latestHolds.current[id];
        return holdsAt !== undefined && (holdsAt <= cameAt.current || isNewer(usage, holdsAt));
      };
      await askQuietly(list.value.accounts.filter((row) => row.folderIsThere && isOwed(row)).map((row) => row.id), { afresh: true });
    };
    void askWhereOwed();
  }, [claude, nowMs, readList, askQuietly]);

  const running = useRef(false);
  const run = useCallback(
    async (act: AccountAct, id: string, call: () => Promise<AccountTold<null> | null>, done?: () => void) => {
      if (running.current) return;
      running.current = true;
      setBusy({ act, id });
      setRefusal(null);
      let answer: AccountTold<null> | null;
      try {
        answer = await call();
      } catch (raw) {
        answer = { is: 'refused', why: { is: 'notKept', reason: raw instanceof Error ? raw.message : String(raw) } };
      }
      running.current = false;
      setBusy(null);
      // The person closed the system's picker.
      if (answer === null) return;
      if (answer.is === 'refused') setRefusal({ act, id, why: answer.why });
      else done?.();
      // Its row then names the one it is now, for the next press.
      if (answer.is === 'refused' && answer.why.is === 'signInChanged') {
        await askOne(id, { quiet: true });
        return;
      }
      if (act !== 'showFolder') lookAgain();
    },
    [lookAgain, askOne],
  );

  const rows = told?.is === 'done' ? told.value.accounts : null;
  const usageNow = rows ? vouchedOf(rows, holds, vouched) : vouched;
  if (usageNow !== vouched) setVouched(usageNow);
  const read = useMemo(
    () => (rows ? accountsOf(rows.map((row) => ({ ...row, usage: usageNow[row.id] ?? row.usage })), answers, nowMs) : null),
    [rows, usageNow, answers, nowMs],
  );
  if (!supported) return null;
  return {
    list: read ? { is: 'read', ...read } : told?.is === 'refused' ? { is: 'lost', why: told.why } : { is: 'reading' },
    program: programOf(answers[terminalAccount]),
    codex: codex ? { signIn: signInOf(answers[CODEX], null), program: programOf(answers[CODEX]) } : null,
    nowMs,
    busy,
    refusal,
    takenOff,
    choose: (id) => void run('choose', id, () => agentAccountsLink.openNewTasksOn(id)),
    accept: (id) => {
      const signIn = read?.accounts.find((account) => account.id === id)?.signIn;
      if (signIn?.is === 'switched') void run('accept', id, () => agentAccountsLink.accept(id, signIn.address));
    },
    rename: (id, name) => void run('rename', id, () => agentAccountsLink.rename(id, name.trim())),
    takeOff: (id) => void run('takeOff', id, () => agentAccountsLink.takeOff(id), () => {
      const at = read?.accounts.findIndex((account) => account.id === id) ?? -1;
      if (at >= 0) setTakenOff({ account: read!.accounts[at]!, at });
    }),
    putBack: () => {
      if (takenOff) void run('putBack', takenOff.account.id, async () => {
        const answer = await agentAccountsLink.putBack(takenOff.account.id);
        // The list has it before the row of what was taken off goes, so no moment is without it.
        if (answer.is === 'done') await readList();
        return answer;
      }, () => setTakenOff(null));
    },
    repick: (id, dialogTitle) => void run('repick', id, () => agentAccountsLink.repick(id, dialogTitle), () => {
      // The answer was about the folder it had.
      setAnswers((last) => ({ ...last, [id]: undefined }));
    }),
    showFolder: (id) => void run('showFolder', id, () => agentAccountsLink.showFolder(id)),
    lookAgain,
    askAgain: (id) => void askOne(id, { quiet: false }),
  };
}
