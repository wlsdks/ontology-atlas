import { ChevronDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { useWordsShown } from '@/shared/lib/agent-chat/talk/use-words-shown';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { MaskedWords } from '@/shared/ui/agent-dock/masked-words';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { CHAT_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';
import { chatMarkdownFrames } from '@/shared/ui/chat-markdown/chat-markdown-frames';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { InvestigationMatch } from '../../model/investigation-record';
import { answerOpening } from '../../model/investigation/answer-opening';
import { isProposal } from '../../model/investigation/improvement-request';
import { NOTE, TEXT_ACT, useDays } from '../panel-parts';
import { PromptDisclosure } from './PromptDisclosure';

const JUST_NOW_MS = 60_000;

interface Props {
  match: InvestigationMatch;
  agentLabel: string;
  onOpenChat: () => void;
  /** Asks for the sentence to change; absent where the answer no longer describes these files, or nobody could take the request. */
  fix?: { /** The request as a screen shows it, with the answer as it is shown there. */ promptWith: (answer: string) => string; onAsk: () => void };
  busy: boolean;
}

/** The agent's last answer about this finding, and how far it can be relied on. One from before the files changed is one line until it is opened. */
export function AnswerBlock({ match, agentLabel, onOpenChat, fix, busy }: Props) {
  const t = useTranslations('grayArea');
  const { moment } = useDays();
  const { run, status } = match;
  const isOlder = status !== 'current';
  const proposal = isProposal(run);
  const [shown, setShown] = useState(!isOlder);
  const [whole, setWhole] = useState(false);
  const frames = useMemo(() => chatMarkdownFrames({ copy: t('copyAnswer'), copied: t('copied') }), [t]);
  const [openedAt] = useState(() => Date.now());
  const masked = useWordsShown([run.answer])(run.answer);
  const { opening } = useMemo(() => answerOpening(masked), [masked]);
  const asWritten = useMemo(() => answerOpening(run.answer), [run.answer]);
  // Told of the answer itself: where no mask could be made, one mark stands for all of it.
  const more = masked !== '' && asWritten.more;
  const isRecent = openedAt - Date.parse(run.createdAt) < JUST_NOW_MS;
  const named = { agent: agentLabel, when: isRecent ? t('answerNow') : moment(run.createdAt) };
  const chat = <button type="button" className={TEXT_ACT} onClick={onOpenChat}>{t('openChat')}</button>;
  const { outcome } = run.origin;
  const note = outcome === 'cancelled' ? 'stopped' : outcome !== 'completed' ? 'continuation.partial' : proposal && !isOlder ? 'proposalNote' : 'answerNote';
  return (
    <section data-testid="gray-area-answer" data-status={status} data-proposal={proposal || undefined} className="space-y-2">
      {isOlder ? (
        <button type="button" aria-expanded={shown} className={cn(TEXT_ACT, 'w-full justify-between gap-3 text-left no-underline')} onClick={() => setShown(!shown)}>
          <span className="min-w-0 break-keep">{t('olderAnswer', { when: moment(run.createdAt), why: status === 'stale' ? 'changed' : 'unknown' })}</span>
          <ChevronDown size={ICON_SIZE.sm} aria-hidden className={cn('shrink-0', shown && 'rotate-180')} />
        </button>
      ) : (
        <div className="flex items-center justify-between gap-3"><p className={NOTE}>{t(proposal ? 'proposal' : 'answer', named)}</p>{chat}</div>
      )}
      {shown ? <>
        <MaskedWords shown={whole ? masked : opening} original={whole ? run.answer : asWritten.opening}>
          {(text, showOriginal) => <div className={cn(CHAT_MARKDOWN, 'text-body leading-body text-[color:var(--map-panel-text-primary)] [overflow-wrap:anywhere]')}><ChatMarkdown text={text} components={frames} />{showOriginal}</div>}
        </MaskedWords>
        {more && !whole ? <button type="button" className={TEXT_ACT} onClick={() => setWhole(true)}>{t('moreAnswer')}</button> : null}
        <p className={cn(NOTE, 'break-keep')}>{t(note)}</p>
        {isOlder ? chat : null}
      </> : null}
      {fix && !proposal ? (
        <div className="space-y-2 pt-1">
          <PromptDisclosure prompt={masked === '' ? null : fix.promptWith(masked)} beside={<Button variant="outline" size="sm" busy={busy} onClick={fix.onAsk}>{t('askFix')}</Button>}>
            {masked === run.answer ? null : <p className={cn(NOTE, 'break-keep')}>{t('promptMasked')}</p>}
          </PromptDisclosure>
          <p className={cn(NOTE, 'break-keep')}>{t('askFixNote', { agent: agentLabel })}</p>
        </div>
      ) : null}
    </section>
  );
}
