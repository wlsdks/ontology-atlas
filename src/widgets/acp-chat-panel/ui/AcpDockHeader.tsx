import { useTranslations } from 'use-intl';

import { AgentDockHeader } from '@/shared/ui/agent-dock/agent-dock-header';

/**
 * The host owns closing: the meaning workbench has its own close band; the chat panel draws none.
 * A dock with no band of its own wears this one.
 */
export function AcpDockHeader({ title, caption, onClose }: { title: string; caption?: string; onClose: () => void }) {
  const t = useTranslations('acpChat');
  return (
    <AgentDockHeader
      title={title}
      caption={caption}
      closeLabel={t('close')}
      onClose={onClose}
      testId="acp-dock-header"
      closeTestId="acp-dock-close"
    />
  );
}
