import { useContext } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';

import { footButton } from './foot-button';
import { PassingContext } from './passing';
import { PassMenu } from './PassMenu';

/** What a person does with an answer. Under an older one it comes with the pointer or the keyboard, in the space before the next message. */
export function AnswerFoot({ text, isNewest }: { text: string; isNewest: boolean }) {
  const t = useTranslations('workStatus.pass');
  const passing = useContext(PassingContext);
  const { state, copy } = useCopyFeedback();
  return (
    <div data-testid="talk-answer-foot" className={cn('-mx-2.5 flex items-center gap-1', isNewest ? 'mt-2' : 'absolute top-full z-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover/answer:opacity-100 has-aria-expanded:opacity-100 motion-reduce:transition-none')}>
      <button type="button" data-testid="talk-answer-copy" onClick={() => void copy(text)} className={footButton()}>{t(state === 'copied' ? 'copied' : state === 'failed' ? 'copyFailed' : 'copy')}</button>
      {passing ? <PassMenu passing={passing} text={text} /> : null}
    </div>
  );
}
