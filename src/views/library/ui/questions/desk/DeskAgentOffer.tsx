import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { AgentDoor } from '../../agent/AgentDoor';

/** What an agent would do with this search, beside the press for it: the work itself, or connecting one. */
export function DeskAgentOffer({ says, action }: {
  says: string;
  /** The press that starts the work; null where no agent is connected. */
  action: ReactNode;
}) {
  const t = useTranslations('library');
  return <div data-testid="question-desk-agent-offer" className="flex min-w-0 items-center gap-4">
    <span className="flex-none">{action ?? <AgentDoor testId="question-desk-connect-agent" label={t('start.noAgentLink')} />}</span>
    <p className="min-w-0 text-body leading-body text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{says}</p>
  </div>;
}
