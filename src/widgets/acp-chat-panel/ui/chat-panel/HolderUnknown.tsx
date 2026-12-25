import { RotateCcw } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { Chip } from '@/shared/ui';
import { CHAT_ERROR_ACTIONS_CLASS, CHAT_ERROR_RAW_CLASS, ChatErrorCard, ChatErrorDetails } from '@/shared/ui/agent-dock/chat-error-card';
import { RETRY_CHIP_CLASS } from '@/shared/ui/agent-dock/retry-chip-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** Without the app's word a chat here could start beside one that the app still holds. */
export function HolderUnknown({ code, onRetry }: { code: string; onRetry: () => void }) {
  const t = useTranslations('acpChat.trouble');
  const sentenceOf = useFailureSentence();
  return (
    <div className="grid content-end p-3">
      <ChatErrorCard testId="acp-chat-holder-unknown" title={t('unknown.title')} hint={sentenceOf({ code }, t('unknown.hint')).sentence}>
        <div className={CHAT_ERROR_ACTIONS_CLASS}>
          <Chip size="lg" tone="accent" onClick={onRetry} className={RETRY_CHIP_CLASS}>
            <RotateCcw size={ICON_SIZE.md} aria-hidden />
            {t('retry')}
          </Chip>
        </div>
        <ChatErrorDetails summary={t('details')} summaryTestId="acp-chat-holder-unknown-details">
          <p className={CHAT_ERROR_RAW_CLASS}>{code}</p>
        </ChatErrorDetails>
      </ChatErrorCard>
    </div>
  );
}
