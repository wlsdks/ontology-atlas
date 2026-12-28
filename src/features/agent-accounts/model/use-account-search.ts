import { useEffect, useRef, useState } from 'react';

import type { AccountRefusal, AccountTold, FoundFolder } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';

import { askInTurn } from './ask-in-turn';

export interface FoundAccount extends FoundFolder {
  /** Null where the tool names none. */
  address: string | null;
  /** A folder with a name `~/.claude…` is the person's own; any other belongs to an app that may change or delete it. */
  isAnotherApps: boolean;
}

export interface AccountSearch {
  /** Signed in already and not on the list, in the order they answered from the top. */
  found: FoundAccount[];
  /** The first `~/.claude-*` name free for an account the person signs in to next. */
  nextFolder: string;
  /** Some folder has not answered yet; with none found after it, there is no other account. */
  looking: boolean;
  /** The found folder that is being added, or `chosen` for one from the system's picker. */
  adding: string | null;
  /** Why the search or the last add came to nothing, and the folder that was to be added. */
  refusal: { why: AccountRefusal; folder: string | null } | null;
  add: (id: string) => void;
  chooseFolder: (dialogTitle: string) => void;
}

const failed = (raw: unknown): { is: 'refused'; why: AccountRefusal } => ({
  is: 'refused',
  why: { is: 'notKept', reason: raw instanceof Error ? raw.message : String(raw) },
});

/** `folders` are the ones in use, by path. */
function nextAccountFolder(folders: readonly (string | null)[]): string {
  const taken = new Set(folders.map((folder) => folder?.split('/').findLast(Boolean)));
  let name = '.claude-work';
  for (let next = 2; taken.has(name); next += 1) name = `.claude-work-${next}`;
  return name;
}

const isAnotherApps = (folder: string) => !(folder.split('/').findLast(Boolean) ?? '').startsWith('.claude');

/**
 * The accounts that are signed in on this computer and not on the list, looked for while `open`: each folder starts
 * the tool once, so nothing is asked before the person wants to add one. Looked for again as the person comes back to the
 * window, for one they signed in to meanwhile; what was found stays.
 */
export function useAccountSearch({ open, listed, onAdded }: { open: boolean; /** The folders of the accounts on the list. */ listed: readonly (string | null)[]; onAdded: (id: string) => void }): AccountSearch {
  const [found, setFound] = useState<FoundAccount[]>([]);
  /** Signed in, also as an account of the list, so nobody signs in there anew. */
  const [inUse, setInUse] = useState<readonly string[]>([]);
  const [asked, setAsked] = useState<{ left: number } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<AccountSearch['refusal']>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    setFound([]);
    setAsked(null);
    setRefusal(null);
  }

  useEffect(() => {
    if (!open) return undefined;
    let left = false;
    let stop: (() => void) | undefined;
    let turn = 0;
    const look = async () => {
      const mine = (turn += 1);
      stop?.();
      setAsked(null);
      const told = await agentAccountsLink.find().catch(failed);
      if (left || mine !== turn) return;
      if (told.is === 'refused') {
        setRefusal({ why: told.why, folder: null });
        setAsked({ left: 0 });
        return;
      }
      const folders = new Map(told.value.map((folder) => [folder.id, folder]));
      setAsked({ left: folders.size });
      const asked = new Set<string>();
      stop = askInTurn(
        [...folders.keys()],
        (id) => {
          // The person may have signed in since the last look. A late answer is waited for, not asked for anew.
          const afresh = !asked.has(id);
          asked.add(id);
          return agentAccountsLink.whoIsSignedIn('claude', id, { afresh });
        },
        (id, answer) => {
          if (answer === 'late') return;
          setAsked((last) => ({ left: (last?.left ?? 1) - 1 }));
          if (answer === 'failed' || answer.is !== 'program' || answer.signIn.is !== 'signedIn') return;
          const { folder } = folders.get(id)!;
          setInUse((last) => [...last, folder]);
          if (answer.sameAs !== null) return;
          const { address } = answer.signIn;
          setFound((last) => last.some((one) => one.id === id) ? last : [...last, { id, folder, address, isAnotherApps: isAnotherApps(folder) }]);
        },
      );
    };
    void look();
    const cameBack = () => void look();
    window.addEventListener('focus', cameBack);
    return () => {
      left = true;
      window.removeEventListener('focus', cameBack);
      stop?.();
    };
  }, [open]);

  const running = useRef(false);
  const run = async (key: string, shown: string | null, choose: () => Promise<AccountTold<FoundFolder> | null>) => {
    if (running.current) return;
    running.current = true;
    setAdding(key);
    setRefusal(null);
    const chosen = await choose().catch(failed);
    const told = chosen?.is === 'done' ? await agentAccountsLink.add(chosen.value.id, shown ?? undefined).catch(failed) : chosen;
    running.current = false;
    setAdding(null);
    if (told === null) return;
    if (told.is === 'refused') {
      const { why } = told;
      // The row shows who it is now, so the next press says yes to that one.
      if (why.is === 'signInChanged') setFound((last) => last.map((account) => (account.id === key ? { ...account, address: why.now } : account)));
      setRefusal({ why: told.why, folder: chosen?.is === 'done' ? chosen.value.folder : null });
      return;
    }
    setFound((last) => last.filter((account) => account.id !== key));
    onAdded(told.value);
  };

  return {
    found,
    nextFolder: nextAccountFolder([...listed, ...inUse]),
    looking: open && (asked === null || asked.left > 0),
    adding,
    refusal,
    add: (id) => {
      const account = found.find((one) => one.id === id);
      if (account) void run(id, account.address, async () => ({ is: 'done', value: account }));
    },
    chooseFolder: (dialogTitle) => void run('chosen', null, () => agentAccountsLink.chooseFolder(dialogTitle)),
  };
}
