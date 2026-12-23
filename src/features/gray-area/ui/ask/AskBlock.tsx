import { ChevronDown, Copy } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { GrayAreaAgent } from '../../model/investigation/run';
import { CODE, NOTE, SECONDARY, TEXT_ACT, WELL } from '../panel-parts';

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
  const block = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [told, setTold] = useState<'copied' | 'copyFailed' | null>(null);
  // Opened, the text is longer than the room above the answers.
  useEffect(() => {
    const room = block.current?.parentElement;
    if (seen && room) room.scrollTop = room.scrollHeight;
  }, [seen]);
  const copy = () => void onCopy().then((copied) => setTold(copied ? 'copied' : 'copyFailed'));
  const waits = prompt === null;
  const see = (
    <button type="button" aria-expanded={seen} className={cn(TEXT_ACT, 'no-underline')} onClick={() => setSeen(!seen)}>
      {t('seePrompt')}<ChevronDown size={ICON_SIZE.sm} aria-hidden className={cn(seen && 'rotate-180')} />
    </button>
  );
  const whole = seen && prompt ? (
    <div className="space-y-2">
      <pre data-testid="gray-area-exact-request" tabIndex={0} className={cn(CODE, WELL, 'atlas-scroll-quiet max-h-40 overflow-y-auto whitespace-pre-wrap p-2 text-[color:var(--map-panel-text-secondary)] [overflow-wrap:anywhere]')}>{prompt}</pre>
      <div className="flex flex-wrap items-center gap-x-4">
        {agent.label ? <button type="button" className={TEXT_ACT} onClick={copy}>{t('copyPrompt')}</button> : null}
        {agent.label && onDraft ? <button type="button" className={TEXT_ACT} onClick={onDraft}>{t('prepare')}</button> : null}
      </div>
    </div>
  ) : null;
  let content: ReactNode;
  if (!agent.label) {
    content = <>
      <Button size="sm" busy={waits || busy} busyLabel={waits ? t('codeReading') : undefined} onClick={copy}><Copy size={ICON_SIZE.md} aria-hidden />{t('copyPrompt')}</Button>
      <p className={cn(NOTE, 'break-keep')}>{t('copyNote')} <Link {...AGENTS_CHAT_ADDRESS} data-testid="gray-area-connect-agent" className={cn(TEXT_ACT, 'min-h-0')}>{t('connect')}</Link></p>
      {see}{whole}
    </>;
  } else {
    content = <>
      {agent.busy ? <p className={cn(SECONDARY, 'break-keep')}>{t('continuation.busy')}</p> : <p className={cn(SECONDARY, 'break-keep')}>{t('askNote', { agent: agent.label, code })}</p>}
      {see}{whole}
      {agent.busy
        ? <div><button type="button" className={TEXT_ACT} onClick={agent.onOpenChat}>{t('openChat')}</button></div>
        : <Button size="sm" busy={waits || busy} busyLabel={waits ? t('codeReading') : undefined} disabled={!onSend} onClick={onSend}>{t('send')}</Button>}
    </>;
  }
  return (
    <div ref={block} data-testid="gray-area-ask" className="flex flex-col items-start gap-2">
      {content}
      <span role="status" className={cn(NOTE, !told && 'sr-only')}>{told ? t(told) : null}</span>
    </div>
  );
}
