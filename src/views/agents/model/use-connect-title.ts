import { useTranslations } from 'use-intl';

import type { ChatAgentEntry } from './chat-agents';

/** The id of the one tile that names no agent. */
export const UNLISTED = 'unlisted';

/** What the press on an agent leads to, which is also the title of the sheet it opens; null is one the list does not hold. */
export function useConnectTitle(): (entry: ChatAgentEntry | null) => string {
  const t = useTranslations('agents.chat.connect');
  return (entry) => {
    if (entry === null) return t('titleUnlisted');
    return t(entry.install === 'app' || entry.install === 'guide' ? 'titleInstall' : 'title', { agent: entry.label });
  };
}
