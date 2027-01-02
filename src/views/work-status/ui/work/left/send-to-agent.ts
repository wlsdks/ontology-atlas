import { useTranslations } from 'use-intl';

import { talkBoxes, useNoticeWords } from '@/features/talk-box';
import { programStartedBy } from '@/shared/lib/agent-chat/talk/talk-program';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { agentTerminalOf, hasEnded } from '@/widgets/work-monitor';

import type { NotAsked } from '../../../model/work/asked-steps';

/** Sends one message to the agent of a task, or goes on with its ended conversation with it. `null`: the agent has it. */
export async function sendToAgent(task: StartedTask, words: string, onContinue: (words: string) => Promise<string | null>): Promise<NotAsked | null> {
  const agent = agentTerminalOf(task);
  if (agent === null || hasEnded(task)) return (await onContinue(words)) === null ? 'not-opened' : null;
  // Another box's message: what the person has half written for this agent stays.
  const became = await talkBoxes.post(task.id, { terminal: agent.id, id: crypto.randomUUID(), text: words, limit: 'follows' });
  switch (became.kind) {
    case 'refused': return { is: 'refused', what: 'send', code: became.code };
    case 'unknown': return 'not-told';
    case 'typed-only': case 'not-entered': return 'in-terminal';
    case 'needs-new-start': return 'not-opened';
    default: return null;
  }
}

/** Why the agent that `command` starts did not get it. */
export function useTroubleWords(command: string): (why: NotAsked) => string {
  const t = useTranslations('workStatus.left.failed');
  const wordsOfNotice = useNoticeWords(programStartedBy(command));
  return (why) => (why === 'not-opened' ? t('notOpened') : why === 'in-terminal' ? t('inTerminal') : why === 'not-told' ? t('notTold') : wordsOfNotice(why));
}
