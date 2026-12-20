import { useId } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Cpu, KeyRound, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { AgentSetupCard } from '@/features/agent-setup';
import type { FirstWordsChip } from '@/features/vault-agent';
import { AGENTS_MODELS_ADDRESS } from '@/shared/config/destinations';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { Disclosure } from '@/shared/ui';
import { CHAT_CHOICE_CLASS, ChatChoiceFace, followChoicePointer } from '@/shared/ui/agent-dock/chat-choice-card';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { AgentFirstWords } from './AgentFirstWords';

/**
 * Nothing answers here yet: what can be asked, then one recommended way in, Claude set up by
 * Atlas, with the other ways (an API key, a local model, Codex) folded under it and the write
 * promise last. When the setup ends ready, the dock asks detection again and opens the chat.
 */
export function AgentChooseConnection({ chips }: { chips: readonly FirstWordsChip[] }) {
  const t = useTranslations('vaultAgentPanel');
  const tSetup = useTranslations('agentSetup');
  const navigate = useNavigate({ from: '/$locale' });
  const headingId = useId();
  return (
    <div className="flex flex-col gap-4">
      <AgentFirstWords chips={chips} title={t('locked.examplesTitle')} />
      <section aria-labelledby={headingId} data-testid="agent-choose-connection" className="flex flex-col gap-3">
        <p id={headingId} className="sr-only">
          {t('choose.heading')}
        </p>
        <AgentSetupCard runtimeId="claude-acp" onReady={announceAcpRuntimesChanged} />
        <Disclosure summary={tSetup('card.other')} summaryTestId="vault-agent-other-ways">
          <div className="mt-2 flex flex-col gap-2">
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
            {/* Codex signs in only from the terminal for now, so it gets the sentence and no press that cannot finish. */}
            <p data-testid="vault-agent-codex-terminal" className="flex min-w-0 items-start gap-2 px-1 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
              <SquareTerminal size={ICON_SIZE.sm} aria-hidden className="mt-0.5 shrink-0" />
              <span>{tSetup('codex.terminal')}</span>
            </p>
          </div>
        </Disclosure>
        <p data-testid="vault-agent-consent-promise" className="break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">
          {t('locked.consentPromise')}
        </p>
      </section>
    </div>
  );
}
