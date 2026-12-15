import { useId } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Cpu, KeyRound, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { FirstWordsChip } from '@/features/vault-agent';
import { AGENTS_CHAT_ADDRESS, AGENTS_MODELS_ADDRESS } from '@/shared/config/destinations';
import { badgeClass } from '@/shared/ui/badge-class';
import { CHAT_CHOICE_CLASS, ChatChoiceFace, followChoicePointer } from '@/shared/ui/agent-dock/chat-choice-card';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { useFirstCodingAgent } from '../model/first-coding-agent';
import { AgentFirstWords } from './AgentFirstWords';

/**
 * Nothing answers here yet: what can be asked, then the three ways in, in order (the coding agent
 * first, an API key, a local model), with the write promise under them. No box is drawn, since
 * nothing could be sent from it.
 */
export function AgentChooseConnection({ open, chips }: { open: boolean; chips: readonly FirstWordsChip[] }) {
  const t = useTranslations('vaultAgentPanel');
  const navigate = useNavigate({ from: '/$locale' });
  const agent = useFirstCodingAgent(open);
  const headingId = useId();
  return (
    <div className="flex flex-col gap-4">
      <AgentFirstWords chips={chips} title={t('locked.examplesTitle')} />
      <section aria-labelledby={headingId} data-testid="agent-choose-connection" className="flex flex-col gap-2">
        <p id={headingId} className="text-label leading-label text-[color:var(--color-text-secondary)]">
          {t('choose.heading')}
        </p>
        <button
          type="button"
          data-testid="vault-agent-connect-agent"
          data-agent-found={agent.found ? 'true' : 'false'}
          aria-label={t('degraded.noKeyConnectAction', { agent: agent.name })}
          onPointerMove={followChoicePointer}
          onClick={() => void navigate(AGENTS_CHAT_ADDRESS)}
          className={CHAT_CHOICE_CLASS}
        >
          <ChatChoiceFace
            glyph={<SquareTerminal size={ICON_SIZE.md} aria-hidden />}
            label={t('degraded.noKeyConnectAction', { agent: agent.name })}
            detail={agent.found ? t('choose.agentFound') : t('choose.agentNotFound')}
            tone={agent.found ? 'accent' : 'neutral'}
            wraps
            badge={
              agent.found ? (
                <span className={badgeClass({ shape: 'micro', className: 'shrink-0 bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-secondary)]' })}>
                  {t('choose.found')}
                </span>
              ) : null
            }
          />
        </button>
        <button
          type="button"
          data-testid="vault-agent-open-settings"
          aria-label={t('choose.key')}
          onPointerMove={followChoicePointer}
          onClick={() => void navigate(AGENTS_MODELS_ADDRESS)}
          className={CHAT_CHOICE_CLASS}
        >
          <ChatChoiceFace glyph={<KeyRound size={ICON_SIZE.md} aria-hidden />} label={t('choose.key')} detail={t('choose.keyLine')} tone="neutral" wraps />
        </button>
        <button
          type="button"
          data-testid="vault-agent-use-local"
          aria-label={t('choose.local')}
          onPointerMove={followChoicePointer}
          onClick={() => void navigate(AGENTS_MODELS_ADDRESS)}
          className={CHAT_CHOICE_CLASS}
        >
          <ChatChoiceFace glyph={<Cpu size={ICON_SIZE.md} aria-hidden />} label={t('choose.local')} detail={t('choose.localLine')} tone="neutral" wraps />
        </button>
        <p data-testid="vault-agent-consent-promise" className="break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">
          {t('locked.consentPromise')}
        </p>
      </section>
    </div>
  );
}
