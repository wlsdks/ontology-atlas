import { call } from '@/shared/lib/atlas-client/call';
import { cn } from '@/shared/lib/cn';
import { AppPicture, useAppIcon } from '@/shared/ui/app-icon/app-icon';

import type { AppName, HandAtWork } from '../contract';

const SIZE = { rail: 'size-5', strip: 'size-6', row: 'size-8', card: 'size-12' } as const;
const RING_SIZE = { rail: 'size-8.5', strip: 'size-10' } as const;

const askIcon = async (id: string): Promise<string | null> => {
  const reply = await call('hand_app_icon', { id });
  return reply.kind === 'ok' ? reply.value.png : null;
};

/** The app's own icon, or the first letter of its name where it has none. The name stands beside it, so this says nothing. */
export function AppIcon({ app, size }: { app: AppName; size: keyof typeof SIZE }) {
  const png = useAppIcon(app.id, askIcon);
  if (png) return <AppPicture png={png} className={SIZE[size]} />;
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center rounded-card bg-[color:var(--color-overlay-3)] text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]', SIZE[size])}>
      {png === null ? /[\p{L}\p{N}]/u.exec(app.name)?.[0] : null}
    </span>
  );
}

/** The app an agent works in, in the ring the hand draws round that app's window; without it while the person has not said yes or has stopped it, as no hand is in there. */
export function AppIconAtWork({ work, size }: { work: Pick<HandAtWork, 'app' | 'waits' | 'isStopped'>; size: keyof typeof RING_SIZE }) {
  const { app, waits, isStopped } = work;
  return (
    <span className={cn(waits === 'person' || isStopped ? 'grid flex-none place-items-center' : 'hand-ring', RING_SIZE[size])}>
      <AppIcon app={app} size={size} />
    </span>
  );
}
