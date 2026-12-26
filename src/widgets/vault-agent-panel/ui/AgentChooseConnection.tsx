import { useEffect, useId, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Cpu, KeyRound, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { AgentSetupCard } from '@/features/agent-setup';
import type { FirstWordsChip } from '@/features/vault-agent';
import { IS_CLAUDE_IN_TERMINAL } from '@/shared/config/agent/claude-in-terminal';
import { AGENTS_CHAT_ADDRESS, AGENTS_MODELS_ADDRESS } from '@/shared/config/destinations';
import { selectOnAgentsPage } from '@/shared/lib/agent-chat/agents-page-selection';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { detectAcpRuntimes } from '@/shared/lib/agent-chat/tauri-acp';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { Disclosure } from '@/shared/ui';
import { ChatChoice } from '@/shared/ui/agent-dock/chat-choice-card';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { AgentFirstWords } from './AgentFirstWords';

const CLAUDE = 'claude-acp';
const CODEX = 'codex-acp';

/** `--agent-panel-reflow-duration`: the card stays drawn while the dock narrows shut. */
const DOCK_CLOSE_MS = 260;

/** The map hears it, finds the agent and turns this dock into its chat, with a request that waits for one. */
const openChat = () => announceAcpRuntimesChanged(CLAUDE);

/** Codex's program is here and nothing on this computer can run it, which no terminal sign-in changes. */
function useCodexNeedsNode(asked: boolean): boolean {
  const [needsNode, setNeedsNode] = useState(false);
  useEffect(() => {
    if (!asked) return undefined;
    let alive = true;
    void detectAcpRuntimes().then((list) => {
      if (alive) setNeedsNode(list?.some((runtime) => runtime.id === CODEX && runtime.state === 'node-missing') ?? false);
    });
    return () => {
      alive = false;
    };
  }, [asked]);
  return needsNode;
}

/**
 * Nothing answers here yet: what can be asked, then one recommended way in, Claude set up by
 * Atlas or, in a terminal, by the person, with the other ways (an API key, a local model, Codex) folded under it and the write
 * promise last. When a setup pressed here ends ready, the chat opens; found ready, it waits for a press.
 * The dock stays mounted while shut, and the setup card does not: it asks `claude` about the sign-in, and
 * follows an install to a browser page nobody asked to see.
 */
export function AgentChooseConnection({ open, chips, onPrefill }: { open: boolean; chips: readonly FirstWordsChip[]; onPrefill: (text: string) => void }) {
  const t = useTranslations('vaultAgentPanel');
  const tSetup = useTranslations('agentSetup');
  const navigate = useNavigate({ from: '/$locale' });
  const headingId = useId();
  const { mounted: onShow } = usePanelPresence(open, DOCK_CLOSE_MS);
  const codexNeedsNode = useCodexNeedsNode(onShow);
  return (
    <div className="flex flex-col gap-4">
      <AgentFirstWords chips={chips} title={t('locked.examplesTitle')} onPrefill={onPrefill} />
      <section aria-labelledby={headingId} data-testid="agent-choose-connection" className="flex flex-col gap-3">
        <p id={headingId} className="sr-only">
          {t('choose.heading')}
        </p>
        {IS_CLAUDE_IN_TERMINAL ? (
          <ChatChoice
            data-testid="vault-agent-claude-in-terminal"
            aria-label={t('choose.claude')}
            onChoose={() => {
              selectOnAgentsPage(CLAUDE);
              void navigate(AGENTS_CHAT_ADDRESS);
            }}
            glyph={<SquareTerminal size={ICON_SIZE.md} aria-hidden />}
            label={t('choose.claude')}
            detail={t('choose.claudeLine')}
            wraps
          />
        ) : onShow ? <AgentSetupCard runtimeId={CLAUDE} onReady={openChat} onOpenChat={openChat} opensOnRequest signsInOnAgents /> : null}
        <Disclosure summary={tSetup('card.other')} summaryTestId="vault-agent-other-ways">
          <div className="mt-2 flex flex-col gap-2">
            <ChatChoice
              data-testid="vault-agent-open-settings"
              aria-label={t('choose.key')}
              onChoose={() => void navigate(AGENTS_MODELS_ADDRESS)}
              glyph={<KeyRound size={ICON_SIZE.md} aria-hidden />}
              label={t('choose.key')}
              detail={t('choose.keyLine')}
              tone="neutral"
              wraps
            />
            <ChatChoice
              data-testid="vault-agent-use-local"
              aria-label={t('choose.local')}
              onChoose={() => void navigate(AGENTS_MODELS_ADDRESS)}
              glyph={<Cpu size={ICON_SIZE.md} aria-hidden />}
              label={t('choose.local')}
              detail={t('choose.localLine')}
              tone="neutral"
              wraps
            />
            {codexNeedsNode ? (
              <ChatChoice
                data-testid="vault-agent-codex-set-up"
                aria-label={tSetup('codex.setUp')}
                onChoose={() => {
                  selectOnAgentsPage(CODEX);
                  void navigate(AGENTS_CHAT_ADDRESS);
                }}
                glyph={<SquareTerminal size={ICON_SIZE.md} aria-hidden />}
                label={tSetup('codex.setUp')}
                detail={tSetup('codex.needsNode')}
                tone="neutral"
                wraps
              />
            ) : (
              // Codex signs in only from the terminal for now, so it gets the sentence and no press that cannot finish.
              <p data-testid="vault-agent-codex-terminal" className="flex min-w-0 items-start gap-2 px-1 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
                <SquareTerminal size={ICON_SIZE.sm} aria-hidden className="mt-0.5 shrink-0" />
                <span>{tSetup('codex.terminal')}</span>
              </p>
            )}
            <p data-testid="vault-agent-codex-account" className="pl-6 pr-1 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
              {tSetup('codex.account')}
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
