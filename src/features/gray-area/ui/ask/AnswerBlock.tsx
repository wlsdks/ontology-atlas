import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { CHAT_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';
import { chatMarkdownFrames } from '@/shared/ui/chat-markdown/chat-markdown-frames';

import type { InvestigationMatch } from '../../model/investigation-record';
import { NOTE, TEXT_ACT, useDays } from '../panel-parts';

/** Past this an answer opens on its beginning, so the three answers below stay near. */
const SHORT = 360;
const JUST_NOW_MS = 60_000;

/** The agent's last answer about this finding, and how far it can be relied on. */
export function AnswerBlock({ match, agentLabel, onOpenChat, onAskFix, busy }: {
  match: InvestigationMatch;
  agentLabel: string;
  onOpenChat: () => void;
  /** Absent where the answer no longer describes these files, or nobody could take the request. */
  onAskFix?: () => void;
  busy: boolean;
}) {
  const t = useTranslations('grayArea');
  const { moment } = useDays();
  const { run, status } = match;
  const [whole, setWhole] = useState(false);
  const frames = useMemo(() => chatMarkdownFrames({ copy: t('copyAnswer'), copied: t('copied') }), [t]);
  const [openedAt] = useState(() => Date.now());
  const long = run.answer.length > SHORT;
  const recent = openedAt - Date.parse(run.createdAt) < JUST_NOW_MS;
  const when = recent ? t('answerNow') : moment(run.createdAt);
  return (
    <section data-testid="gray-area-answer" data-status={status} className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className={NOTE}>{status === 'current' ? t('answer', { agent: agentLabel, when }) : t('continuation.previousResult', { time: moment(run.createdAt) })}</p>
        <button type="button" className={TEXT_ACT} onClick={onOpenChat}>{t('openChat')}</button>
      </div>
      <div className={cn(CHAT_MARKDOWN, 'text-body leading-body text-[color:var(--map-panel-text-primary)] [overflow-wrap:anywhere]', long && !whole && 'max-h-40 overflow-hidden')}>
        <ChatMarkdown text={run.answer} components={frames} />
      </div>
      {long && !whole ? <button type="button" className={TEXT_ACT} onClick={() => setWhole(true)}>{t('moreAnswer')}</button> : null}
      <p className={cn(NOTE, 'break-keep')}>{run.origin.outcome === 'completed' ? t('answerNote') : t('continuation.partial')}</p>
      {onAskFix ? <Button variant="outline" size="sm" busy={busy} onClick={onAskFix}>{t('askFix')}</Button> : null}
    </section>
  );
}
