import { useTranslations } from 'use-intl';

import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';
import type { TaskAsk } from '@/shared/contract/task-asks';

/** What the agent wants, in one line. A file in it is named whole, or not at all where its name stands beside it. */
export function useTitleOf(): (ask: Pick<TaskAsk, 'what'>, isShort?: boolean) => string {
  const t = useTranslations('workStatus.answerHere');
  const t2 = useTranslations('workStatus');
  return ({ what }, isShort = false) => {
    switch (what.kind) {
      case 'command': return t2('startWork.wantsCommand');
      case 'edit': return isShort ? t('changesFile') : t2('ask.changeFile', { file: spelledOut(what.file) });
      case 'write': return isShort ? t('writesFile') : t('writeFile', { file: spelledOut(what.file) });
      case 'tool': return t('usesTool');
      case 'plan': return t('plan');
      case 'choice': return what.questions.length > 1 ? t('questions', { count: what.questions.length }) : t('choose');
    }
  };
}

const firstLineIn = (text: string): string => text.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';

/** The folder a path begins in and its file: the ones between give way, the name never does. */
const shortPath = (path: string): string => {
  const parts = path.split('/');
  return parts.length > 3 ? `${parts[0]}/…/${parts.at(-1)}` : path;
};

/** The first line of what is asked, beside the title of a card that is folded or answered. */
export function firstLineOf({ what }: TaskAsk): string {
  switch (what.kind) {
    case 'command': return spelledOut(firstLineIn(what.command));
    case 'edit': case 'write': return spelledOut(shortPath(what.file));
    case 'tool': return spelledOut(what.name);
    case 'plan': return spelledOut(firstLineIn(what.plan.replace(/^#+\s*/gm, '')));
    case 'choice': return spelledOut(firstLineIn(what.questions[0]!.text));
  }
}
