import { useEffect, useState } from 'react';

import { call } from '@/shared/lib/atlas-client/call';
import { cn } from '@/shared/lib/cn';

import type { AppName, HandAtWork } from '../contract';

const SIZE = { rail: 'size-5', strip: 'size-6', row: 'size-8', card: 'size-12' } as const;
const RING_SIZE = { rail: 'size-8.5', strip: 'size-10' } as const;

/** By app: an icon does not change while Atlas runs, and the same app stands in many places. */
const icons = new Map<string, Promise<string | null>>();

function iconOf(id: string): Promise<string | null> {
  const known = icons.get(id);
  if (known) return known;
  const asked = call('hand_app_icon', { id }).then((reply) => {
    if (reply.kind === 'ok') return reply.value.png;
    icons.delete(id);
    return null;
  });
  icons.set(id, asked);
  return asked;
}

/** The app's own icon, or the first letter of its name where it has none. The name stands beside it, so this says nothing. */
export function AppIcon({ app, size }: { app: AppName; size: keyof typeof SIZE }) {
  const [read, setRead] = useState<{ id: string; png: string | null } | null>(null);
  useEffect(() => {
    let isGone = false;
    void iconOf(app.id).then((png) => {
      if (!isGone) setRead({ id: app.id, png });
    });
    return () => {
      isGone = true;
    };
  }, [app.id]);
  const png = read?.id === app.id ? read.png : null;
  if (png !== null) return <img src={`data:image/png;base64,${png}`} alt="" draggable={false} className={cn('shrink-0', SIZE[size])} />;
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center rounded-card bg-[color:var(--color-overlay-3)] text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]', SIZE[size])}>
      {read?.id === app.id ? /[\p{L}\p{N}]/u.exec(app.name)?.[0] : null}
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
