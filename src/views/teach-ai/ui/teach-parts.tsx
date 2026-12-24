import { useEffect, useRef, type ReactNode } from 'react';
import { Plug, Square, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { Button, buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { TeachAgent } from '../model/use-teach-folder';

export const TERTIARY = 'text-label leading-label text-[color:var(--color-text-tertiary)]';
export const BODY = 'text-body leading-body text-[color:var(--color-text-primary)]';
export const STRONG_TITLE = 'text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]';
/** One grid for the results and the rules: the case or question at the left, what became of it at the right. */
export const TWO_PARTS = 'grid min-w-0 gap-x-10 gap-y-2 @min-[60rem]:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]';

/** Whether a person is in a field, which nothing that opens or arrives may take the focus from. A closing panel's field is left already. */
export function isTyping(): boolean {
  const active = document.activeElement;
  return (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) && active.closest('[inert]') === null;
}

/** Something is wrong, said in a sentence. */
export function Trouble({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className={cn(BODY, 'flex items-start gap-2')}>
      <TriangleAlert size={ICON_SIZE.sm} aria-hidden className="mt-1 flex-none text-[color:var(--color-status-warning)]" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

/** A press that waits on its row, `group/row`: quiet until the pointer is on the row or the keyboard on the press. */
export const ROW_PRESS =
  'text-[color:var(--color-text-tertiary)] group-hover/row:text-[color:var(--color-text-secondary)] focus-visible:text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)] group-hover/row:hover:text-[color:var(--color-text-primary)]';
/** One that asks for something. */
export const ASKING_PRESS = 'text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]';

/** Why nothing was kept, whole, where the person pressed keep. */
export function KeepFailure({ why }: { why: string }) {
  return (
    <p role="alert" data-testid="teach-keep-failed" className={cn(BODY, 'motion-swap-in flex items-start gap-2')}>
      <TriangleAlert size={ICON_SIZE.sm} aria-hidden className="mt-1 flex-none text-[color:var(--color-status-danger)]" />
      <span className="min-w-0 break-words">{why}</span>
    </p>
  );
}

/** A second press of what began the run lands here: it stands where that press stood. */
const STOP_DEAF_MS = 600;

export function StopButton({ onStop }: { onStop: () => void }) {
  const t = useTranslations('teachAi');
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = performance.now();
  }, []);
  const press = () => {
    if (performance.now() - shownAt.current >= STOP_DEAF_MS) onStop();
  };
  return (
    <Button size="sm" variant="outline" className="flex-none gap-1.5" onClick={press} data-testid="teach-stop">
      <Square size={ICON_SIZE.sm} aria-hidden />
      {t('stop')}
    </Button>
  );
}

/** Stands where the press that would send stands, while no program can take it. */
export function ConnectAgent() {
  const t = useTranslations('teachAi');
  return (
    <Link {...AGENTS_CHAT_ADDRESS} data-testid="teach-connect-agent" className={cn(buttonVariants({ size: 'sm' }), 'flex-none gap-1.5')}>
      <Plug size={ICON_SIZE.sm} aria-hidden />
      {t('first.connect')}
    </Link>
  );
}

/** Who receives the text, what is masked in it, and what stays with them. A case loses more than the words a person teaches with. */
export function useSentLine(agent: TeachAgent, text: 'teaching' | 'case'): string | null {
  const t = useTranslations('teachAi');
  if (agent.state === 'checking') return null;
  if (agent.state === 'missing') return t('first.noAgent');
  const line = agent.keepsConversation ? 'sentAndKept' : 'sent';
  return t(text === 'teaching' ? `first.${line}` : line, { agent: agent.name });
}
