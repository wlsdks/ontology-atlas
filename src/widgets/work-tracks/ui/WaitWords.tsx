import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { Link } from '@/shared/ui/routing/link';

const LINK_CLASS =
  'underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/**
 * A waiting session's state words, which open Needs input: Agents keeps no list of waits of its own,
 * so every place it says a session waits points at the one screen where the person answers. Words
 * of any other state, or in a face that is leaving, stay plain text.
 */
export function WaitWords({ waiting, children, className }: { waiting: boolean; children: ReactNode; className?: string }) {
  const nav = useTranslations('navRail');
  if (!waiting) return <>{children}</>;
  return (
    <Link {...DESTINATION_ADDRESS.forYou} data-testid="work-room-wait" data-room-wait title={nav('forYou')} className={cn(LINK_CLASS, className)}>
      {children}
    </Link>
  );
}
