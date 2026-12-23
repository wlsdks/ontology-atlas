import { Copy } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { GrayAreaAgent } from '../../model/investigation/run';
import { NOTE, SECONDARY, TEXT_ACT } from '../panel-parts';
import { PromptDisclosure } from './PromptDisclosure';

interface Props {
  agent: GrayAreaAgent;
  /** The whole text that would be sent; null while the changed code is still being read. */
  prompt: string | null;
  busy: boolean;
  /** Which code the text carries. */
  code: 'lines' | 'read' | 'none';
  onSend?: () => void;
  onCopy: () => Promise<boolean>;
  /** Puts the text in the conversation, not sent. */
  onDraft?: () => void;
}

/** What would be sent, to whom, and the press that sends it. */
export function AskBlock({ agent, prompt, busy, code, onSend, onCopy, onDraft }: Props) {
  const t = useTranslations('grayArea');
  const [told, setTold] = useState<'copied' | 'copyFailed' | null>(null);
  const copy = () => void onCopy().then((copied) => setTold(copied ? 'copied' : 'copyFailed'));
  const waits = prompt === null;
  const see = (
    <PromptDisclosure prompt={prompt}>
      <div className="flex flex-wrap items-center gap-x-4">
        {agent.label ? <button type="button" className={TEXT_ACT} onClick={copy}>{t('copyPrompt')}</button> : null}
        {agent.label && onDraft ? <button type="button" className={TEXT_ACT} onClick={onDraft}>{t('prepare')}</button> : null}
      </div>
    </PromptDisclosure>
  );
  let content: ReactNode;
  if (!agent.label) {
    content = <>
      <Button size="sm" busy={waits || busy} busyLabel={waits ? t('codeReading') : undefined} onClick={copy}><Copy size={ICON_SIZE.md} aria-hidden />{t('copyPrompt')}</Button>
      <p className={cn(NOTE, 'break-keep')}>{t('copyNote')} <Link {...AGENTS_CHAT_ADDRESS} data-testid="gray-area-connect-agent" className={cn(TEXT_ACT, 'min-h-0')}>{t('connect')}</Link></p>
      {see}
    </>;
  } else {
    content = <>
      {agent.busy ? <p className={cn(SECONDARY, 'break-keep')}>{t('continuation.busy')}</p> : <p className={cn(SECONDARY, 'break-keep')}>{t('askNote', { agent: agent.label, code })}</p>}
      {see}
      {agent.busy
        ? <div><button type="button" className={TEXT_ACT} onClick={agent.onOpenChat}>{t('openChat')}</button></div>
        : <Button size="sm" busy={waits || busy} busyLabel={waits ? t('codeReading') : undefined} disabled={!onSend} onClick={onSend}>{t('send')}</Button>}
    </>;
  }
  return (
    <div data-testid="gray-area-ask" className="flex flex-col items-start gap-2">
      {content}
      <span role="status" className={cn(NOTE, !told && 'sr-only')}>{told ? t(told) : null}</span>
    </div>
  );
}
