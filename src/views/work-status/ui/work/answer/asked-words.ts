import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/acp-session';
import type { TaskAsk } from '@/shared/contract/task-asks';

/** What the agent wants, in one line. A file in it is named whole. */
export function useTitleOf(): (ask: TaskAsk) => string {
  const t = useTranslations('workStatus.answerHere');
  const t2 = useTranslations('workStatus');
  return ({ what }) => {
    switch (what.kind) {
      case 'command': return t2('startWork.wantsCommand');
      case 'edit': return t2('ask.changeFile', { file: spelledOut(what.file) });
      case 'write': return t('writeFile', { file: spelledOut(what.file) });
      case 'tool': return t('usesTool');
      case 'plan': return t('plan');
      case 'choice': return what.questions.length > 1 ? t('questions', { count: what.questions.length }) : t('choose');
    }
  };
}

const firstLineIn = (text: string): string => text.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';

/** The first line of what is asked, beside the title of a card that is folded or answered. */
export function firstLineOf({ what }: TaskAsk): string {
  switch (what.kind) {
    case 'command': return spelledOut(firstLineIn(what.command));
    // The title names the file.
    case 'edit': case 'write': return '';
    case 'tool': return spelledOut(what.name);
    case 'plan': return spelledOut(firstLineIn(what.plan.replace(/^#+\s*/gm, '')));
    case 'choice': return spelledOut(firstLineIn(what.questions[0]!.text));
  }
}
