import { useTranslations } from 'use-intl';

import { ConnectInAgents } from '@/shared/ui/agent-dock/connect-in-agents';

/** Stands over the composer while this chat has no Claude sign-in: nobody signs in here, and the typed words stay. */
export function NeedsConnecting({ runtimeId }: { runtimeId: string }) {
  const t = useTranslations('agentSetup.inAgents');
  return (
    <section data-testid="acp-chat-needs-connecting" className="grid shrink-0 justify-items-start gap-3">
      <p className="break-keep text-body-lg leading-prose text-[color:var(--color-text-primary)]">{t('why')}</p>
      <ConnectInAgents runtimeId={runtimeId} />
    </section>
  );
}
