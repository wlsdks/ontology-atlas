import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { Button } from '@/shared/ui';
import { buttonVariants } from '@/shared/ui/controls/button';
import { TextPress } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { ExternalLink } from '../agent-actions';

export function OpenChatPress({ entry, quiet = false, disabled = false, onOpenChat }: {
  entry: ChatAgentEntry;
  /** Its words alone, where the press beside it goes first. */
  quiet?: boolean;
  disabled?: boolean;
  onOpenChat: (runtimeId: string) => void;
}) {
  const t = useTranslations('agents');
  const press = {
    disabled,
    'aria-label': t('board.chatAction.chatName', { agent: entry.label }),
    'data-testid': `app-settings-runtime-chat-${entry.id}`,
    'data-primary-action': true,
    onClick: () => onOpenChat(entry.id),
    children: t('board.chatAction.chat'),
  };
  return quiet ? <TextPress {...press} /> : <Button variant="fill" size="sm" {...press} />;
}

/** To the page of the maker, which says how its program is installed. */
export function InstallGuideLink({ href, testId }: { href: string; testId: string }) {
  const t = useTranslations('agents.board.chatAction');
  return <ExternalLink href={href} testId={testId} className={cn(buttonVariants({ variant: 'fill', size: 'sm' }), 'gap-1')}>{t('installGuide')}</ExternalLink>;
}

/** A command or a path inside a sentence. */
export function Code({ children }: { children: ReactNode }) {
  return <code className="font-mono text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{children}</code>;
}

/** Said while the computer is asked, and only once that takes long enough to notice. */
export function Asking({ children }: { children: ReactNode }) {
  const shown = useDelayedVisible(true, 200);
  return <span role="status">{shown ? children : null}</span>;
}
