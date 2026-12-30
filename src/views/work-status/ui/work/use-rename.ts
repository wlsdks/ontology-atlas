import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { workDesk } from './desk';
import { useRefusalWords } from './use-refusal-words';

/** The name the person gives a task, and why it was not taken: the field then stays open with the words. */
export function useRename(task: string): { refused: string | null; onSave: (typed: string) => Promise<void>; onClosed: () => void } {
  const t = useTranslations('workStatus.startWork');
  const wordsOf = useRefusalWords();
  const [refused, setRefused] = useState<string | null>(null);
  return {
    refused,
    onSave: async (typed) => {
      const why = await workDesk.rename(task, typed);
      setRefused(why && (why.is === 'tooLong' ? t('nameTooLong', { max: why.most, count: why.count }) : wordsOf(why)));
      if (why) throw new Error(why.is);
    },
    onClosed: () => setRefused(null),
  };
}
