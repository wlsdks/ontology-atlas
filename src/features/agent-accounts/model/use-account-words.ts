import { useTranslations } from 'use-intl';

import type { AccountRefusal } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';

import type { AccountSignIn, AccountState, ShownUsage } from './account-state';

/** The seconds the link waits before it says that no answer came yet, and those the shell gets to become ready. */
const ANSWER_SECONDS = 20;
const SHELL_SECONDS = 60;

export interface SignInWords {
  /** An address, a key's name or a short state; null while there is nothing to say yet but `note`. */
  text: string | null;
  note: string | null;
}

export interface LimitWords {
  name: string;
  /** The clock time it starts anew. */
  resets: string;
  /** The time left until then. */
  resetsIn: string;
}

export interface UsageWords {
  limits: LimitWords[];
  /** When the figures were read, once that is long ago. */
  asOf: string | null;
}

const MINUTES_OF_DAY = 1440;

/** The time left, rounded up to the minute, in the two largest units; a last minute is one until it is over. */
export function timeLeftOf(ms: number): { is: 'days'; days: number; hours: number } | { is: 'hours'; hours: number; minutes: number } | { is: 'minutes'; minutes: number } {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes >= MINUTES_OF_DAY) return { is: 'days', days: Math.floor(minutes / MINUTES_OF_DAY), hours: Math.floor((minutes % MINUTES_OF_DAY) / 60) };
  return minutes >= 60 ? { is: 'hours', hours: Math.floor(minutes / 60), minutes: minutes % 60 } : { is: 'minutes', minutes };
}

/** What each state of an account, each refusal and each limit is called, whatever draws it. */
export function useAccountWords(nowMs: number) {
  const t = useTranslations('agents.accounts');
  const tSignedIn = useTranslations('agents.chat');
  const tUsage = useTranslations('navRail.usage');
  const clock = useClockTime(nowMs);
  const resetsIn = (resetsAt: number) => {
    const { is, ...left } = timeLeftOf(resetsAt - nowMs);
    return t(`usage.resetsIn.${is}`, left);
  };
  const nameOf = (account: Pick<AccountState, 'isComputer' | 'name'>) => account.name ?? t('computer');

  /** Beside the address of the terminal's own account once its name no longer says which it is. */
  const markOf = (account: Pick<AccountState, 'isComputer' | 'name'>) => (account.isComputer && account.name !== null ? t('terminal') : null);

  /** `account` is null for Codex, which has the terminal's own and is on no list. */
  const signIn = (state: AccountSignIn, account: Pick<AccountState, 'isComputer' | 'name'> | null, command: string): SignInWords => {
    const known = (address: string | null, note: string | null): SignInWords => ({ text: address, note });
    switch (state.is) {
      case 'asking':
        if (state.late) return known(state.address, t('noAnswer', { seconds: ANSWER_SECONDS }));
        return state.address === null ? { text: t('checking'), note: null } : known(state.address, null);
      case 'signedIn':
        return state.address === null ? { text: tSignedIn('signedIn'), note: null } : { text: state.address, note: null };
      case 'switched':
        return { text: state.address, note: t('before', { before: state.before }) };
      case 'key':
        return { text: state.name ?? t('key'), note: t('keyUsed', { whose: account?.name ? 'other' : 'computer', name: account?.name ?? '' }) };
      case 'signedOut':
      case 'shellDecides':
        return { text: t(state.is), note: null };
      case 'folderGone':
        return { text: t('folderGone'), note: null };
      case 'tooOld':
        return known(state.address, t('updateToSee'));
      case 'notRead':
        return known(state.address, t('notRead'));
      case 'noShell':
        return known(state.address, t('noAnswer', { seconds: SHELL_SECONDS }));
      case 'noProgram':
        return known(state.address, t('missing', { command }));
    }
  };

  /** `accounts` give the name of the one a refusal points at; `agent` is the program's name. */
  const refusal = (why: AccountRefusal, accounts: readonly AccountState[], agent: string): string => {
    switch (why.is) {
      case 'listed': {
        const listed = accounts.find((account) => account.id === why.account);
        return t('add.listed', { name: listed ? nameOf(listed) : t('computer') });
      }
      case 'notSignedIn':
        return t('add.notSignedIn', { agent });
      case 'otherAccount':
        return why.now === null ? t('refused.otherAccount') : t('otherAccount', { now: why.now });
      case 'inUse':
        return t('inUse', { count: why.count });
      case 'tooMany':
        return t('refused.tooMany', { most: why.most });
      case 'folderGone':
        return t('folderGone');
      case 'tooOld':
        return t('updateToSee');
      case 'noProgram':
        return t('missing', { command: 'claude' });
      case 'notKnown':
      // Only a task's start names the key; here the row says it.
      case 'keyUsed':
        return t('notRead');
      case 'shellDecides':
        return t('shellDecides');
      case 'nameEmpty':
      case 'notListed':
      case 'signInChanged':
        return t(`refused.${why.is}`);
      case 'listLost':
        return t(why.why === 'damaged' ? 'refused.listDamaged' : why.why === 'writtenByNewerAtlas' ? 'refused.listNewer' : 'refused.listUnreadable');
      // The first two never reach a screen that draws accounts; the last is a task's own refusal.
      case 'notSupportedHere':
      case 'notGranted':
      case 'noConversation':
      case 'notKept':
        return t('refused.notKept');
    }
  };

  /** The words beside each limit's figure, and the sentence where there is none. */
  const figures = (shown: Extract<ShownUsage, { is: 'figures' }>): UsageWords => ({
    limits: shown.limits.map((limit) => ({ name: t(`usage.${limit.window}`), resets: tUsage('resets', { time: clock(limit.resetsAt) }), resetsIn: resetsIn(limit.resetsAt) })),
    asOf: shown.isOld ? tUsage('asOf', { time: clock(shown.readAt) }) : null,
  });
  /** `isOnly`: any task brings them, where beside others only one of this account does. */
  const noFigures = (shown: Exclude<ShownUsage, { is: 'figures' }>, isOnly: boolean): string =>
    t(shown.is === 'notGiven' ? 'usage.none' : isOnly ? 'usage.afterFirstTask' : 'usage.afterAnswer');

  return { nameOf, markOf, signIn, refusal, figures, noFigures };
}
