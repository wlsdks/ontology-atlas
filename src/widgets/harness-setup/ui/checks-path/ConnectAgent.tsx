import { Plug } from 'lucide-react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** Stands in a request's place while no agent is ready: the way to Agents, and which ones it needs. */
export function ConnectAgent({ say, testId }: { say: (key: string) => string; testId: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <Link
        {...DESTINATION_ADDRESS.agents}
        data-testid={testId}
        className={cn(controlClass({ shape: 'link', size: 'lg', tone: 'accent', hoverInk: 'strong' }), 'gap-1.5')}
      >
        <Plug size={ICON_SIZE.sm} aria-hidden />
        {say('checks.missed.connect')}
      </Link>
      <span className="text-label text-[color:var(--color-text-tertiary)]">{say('checks.missed.connectReach')}</span>
    </div>
  );
}
