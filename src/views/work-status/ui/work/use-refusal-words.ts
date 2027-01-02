import { useTranslations } from 'use-intl';

import type { AccountRefusal } from '@/shared/lib/agent-accounts/agent-accounts-link';
import type { RulesUnusable, StartedTask } from '@/shared/lib/started-work/started-work-link';
import { USUAL_AGENT } from '@/shared/lib/started-work/task-agents';
import { homeShort } from '@/shared/lib/work-status/home-short';

import type { Refusal } from '../../model/work/start-boxes';
import { useTaskAgentName } from '@/widgets/work-monitor';
import { doorOf, type AgentsDoor } from './AgentsLink';

const PLACE_KEY = { notGranted: 'notGranted', folderUnfinished: 'unfinished', folderUnknown: 'unknown', folderReplaced: 'replaced' } as const;

/** What the page of a folder that is not in its place says already. */
const SAID_OF_PLACE: ReadonlySet<Refusal['is']> = new Set(['notGranted', 'notItsCheckout', 'folderUnfinished', 'folderUnknown', 'folderReplaced', 'folderMoved', 'folderGone', 'noRepository']);
export const isAboutPlace = ({ is }: Refusal): boolean => SAID_OF_PLACE.has(is);

/** Why the account of Claude Code let nothing start. What it has no words for is a check that did not succeed. */
function useAccountRefusalWords(): (why: AccountRefusal, isTextKept: boolean, program: string) => string {
  const nameOfAgent = useTaskAgentName();
  const t = useTranslations('workStatus.taskAccount');
  const reasonOf = (why: AccountRefusal, program: string) => {
    switch (why.is) {
      case 'otherAccount':
        return t('otherAccount', { listed: why.listed ?? 'none', now: why.now ?? 'none' });
      case 'keyUsed':
        return t('keyUsed', { name: why.name ?? 'none' });
      case 'shellDecides':
        return t('scriptDecides');
      case 'tooOld':
        return t('tooOld');
      case 'noProgram':
        return t('noProgram', { program: nameOfAgent(program) });
      case 'noConversation':
        return t('noConversation');
      case 'folderGone':
        return t('folderGone');
      case 'notListed':
        return t('notListed');
      default:
        return t('notChecked');
    }
  };
  return (why, isTextKept, program) => (isTextKept ? t('both', { first: reasonOf(why, program), then: t('textKept') }) : reasonOf(why, program));
}

export interface AccountWords {
  text: string;
  /** What is put right on Agents: nothing while the account is only being asked. */
  door: AgentsDoor | null;
}

/** What the account of a task whose agent does not run says of it; `null` where it stands in the way of nothing. */
export function useAccountWords(): (task: StartedTask) => AccountWords | null {
  const t = useTranslations('workStatus.taskAccount');
  const wordsOf = useAccountRefusalWords();
  return ({ account, holdsMessage, program }) => {
    if (account === null) return null;
    const lacks = (first: string) => ({ text: t('both', { first, then: t('goneKept') }), door: 'accounts' as const });
    if (!account.folderIsThere) return lacks(t('gone', { whose: 'other', name: account.name }));
    if (account.conversation === 'otherFolder') return lacks(t('noConversation'));
    if (account.check === null) return null;
    if (account.check.is === 'running') return { text: t('checking'), door: null };
    return { text: wordsOf(account.check.why, holdsMessage, program), door: doorOf(account.check.why) };
  };
}

/** A copy that still lies beside the folder's own rules, by what kept it there. */
const OF_THE_COPY = { placeInUse: 'copyStillRead', notWritten: 'copyStays', placeTaken: 'copyStays', throughLink: 'copyStays', noRoom: 'copyStays' } as const satisfies Partial<Record<RulesUnusable, string>>;

/** Why a version of the rules could not be used, so that nothing was started. */
export function useRulesRefusalWords(): (version: number, why: RulesUnusable) => string {
  const t = useTranslations('ruleVersions');
  // Of version 0 the list itself could not be read, or the task is on its folder's rules beside a copy. A changed
  // copy is told as the agent ends too, when nothing failed to start.
  return (version, why) => why === 'copyChanged' ? t(why) : version === 0 ? t(why in OF_THE_COPY ? OF_THE_COPY[why as keyof typeof OF_THE_COPY] : 'listUnread') : t('layFailed', { number: version, reason: t(`reason.${why}`) });
}

/** Why nothing was started or changed, and what the person can do about it. `of` is the program of the task it is about. */
export function useRefusalWords(of: string = USUAL_AGENT.command): (why: Refusal) => string {
  const program = useTaskAgentName()(of);
  const kept = useTranslations('settingsGathered.newTask');
  const t = useTranslations('workStatus.startWork');
  const accountWordsOf = useAccountRefusalWords();
  const rulesWordsOf = useRulesRefusalWords();
  return (why) => {
    switch (why.is) {
      case 'tooLong':
        return t('tooLong', { max: why.most, count: why.count });
      case 'tooManyTerminals':
        return t('fail.limit', { count: why.most });
      case 'insideAnother':
        return t('fail.insideAnother', { repository: why.repository });
      case 'placeUnusable':
        return kept('placeGone', { folder: why.folder });
      case 'nameTaken':
        return t('fail.nameTaken', { free: why.free });
      case 'noTerminal':
        return t('fail.shell');
      case 'unknownProgramFile':
        return t('fail.programFile', { file: homeShort(why.file), program });
      case 'account':
        // Of a task its row says it; this is the box, which says of its text itself.
        return accountWordsOf(why.why, false, of);
      case 'rules':
        return rulesWordsOf(why.version, why.why);
      case 'notSupportedHere':
        return t('notHere');
      case 'notGranted':
      case 'folderUnfinished':
      case 'folderUnknown':
      case 'folderReplaced':
        return t(`place.${PLACE_KEY[why.is]}`);
      case 'folderMoved':
        return t('fail.folderMoved', { folder: homeShort(why.to) });
      case 'branchOpenHere':
        return t('fail.branchOpenHere', { folder: homeShort(why.folder) });
      case 'noSuchAgent':
      case 'branchGone':
      case 'branchHasTask':
      case 'noRepository':
      case 'noCommit':
      case 'nameInvalid':
      case 'alreadyStarting':
      case 'folderGone':
      case 'busy':
      case 'agentRuns':
      case 'runsElsewhere':
      case 'unknown':
      case 'notItsCheckout':
      case 'terminalsRun':
      case 'holdsFiles':
      case 'lineStays':
      case 'notSaved':
        return t(`fail.${why.is}`, { program });
      default:
        return t('fail.other');
    }
  };
}
