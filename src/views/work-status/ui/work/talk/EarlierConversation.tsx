import type { ReactNode } from 'react';

import { IsPastTalk } from './past-talk';
import { TalkWords, type TalkWordsProps } from './TalkWords';

/** What was said in a task that no agent runs, to read, and under it `children` in the place of the message box. */
export default function EarlierConversation({ children, ...words }: Pick<TalkWordsProps, 'of' | 'folder' | 'talk' | 'name' | 'nowMs'> & { children: ReactNode }) {
  return (
    <div data-testid="work-earlier-talk" className="flex min-h-0 flex-1 flex-col bg-[color:var(--color-elevated)]">
      <IsPastTalk value><TalkWords {...words} isShown /></IsPastTalk>
      {children}
    </div>
  );
}
