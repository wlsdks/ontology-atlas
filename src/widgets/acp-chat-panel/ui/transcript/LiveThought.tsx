import { useTranslations } from 'use-intl';

import type { AcpEvent } from '@/features/acp-session';

import { thoughtHeading } from '../chat-panel/transcript-pane/transcript-thoughts';
import { workingShimmer } from '@/shared/lib/agent-chat/working-ink';

/** What the agent is thinking about right now, as one line; it leaves the flow when the agent moves on. */
export function LiveThought({ events }: { events: readonly Extract<AcpEvent, { kind: 'thought' }>[] }) {
  const t = useTranslations('acpChat');
  const heading = thoughtHeading(events.at(-1)?.text ?? '');
  return (
    <p
      data-acp-entry="live-thought"
      data-testid="acp-chat-live-thought"
      className="truncate text-body leading-body text-[color:var(--color-text-tertiary)]"
    >
      <span className={workingShimmer(true)}>{heading || t('workGroup')}</span>
    </p>
  );
}
