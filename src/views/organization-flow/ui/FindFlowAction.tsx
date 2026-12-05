import { Plug, Route } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { Button, controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * "Find the flow in the sources": the stage's primary action, a quiet one at the drawing's top
 * right or beside a work with no steps. With no agent set up it is the app's sentence for that,
 * linking to Agents; while an agent is being found it says so. While this screen's request runs it
 * says so and cannot be pressed, and while another turn holds the folder it says why on hover.
 */
export function FindFlowAction({ place, dockReady, connecting, finding, running, describedBy, label, onPress, testId }: {
  place: 'stage' | 'drawing' | 'list';
  dockReady: boolean;
  connecting: boolean;
  /** This screen's request for this work is being prepared or runs. */
  finding: boolean;
  running: boolean;
  describedBy?: string;
  /** The words a press names, when they differ from the action's own. */
  label?: string;
  onPress: () => void;
  testId: string;
}) {
  const t = useTranslations('organization');
  const tConnect = useTranslations('agentConnect');
  const stage = place === 'stage';
  if (!dockReady && connecting) {
    return (
      <p data-testid="flow-agent-connecting" role="status" className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
        <Plug size={ICON_SIZE.sm} aria-hidden />
        {tConnect('connecting')}
      </p>
    );
  }
  if (!dockReady) {
    return (
      <Link
        {...DESTINATION_ADDRESS.agents}
        data-testid="flow-agent-setup"
        className={cn(controlClass({ shape: 'link', size: stage ? 'lg' : 'md', tone: 'accent', hoverInk: 'strong' }), 'atlas-touch-floor gap-1.5')}
      >
        <Plug size={ICON_SIZE.sm} aria-hidden />
        {tConnect('title')}
      </Link>
    );
  }
  if (place === 'list') {
    return (
      <button
        type="button"
        data-testid={testId}
        data-finding={finding || undefined}
        aria-busy={finding || undefined}
        aria-label={label}
        disabled={running}
        title={running && !finding ? t('turnRunning') : undefined}
        onClick={onPress}
        className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'accent' }), 'atlas-touch-floor flex-none')}
      >
        {finding ? t('flow.finding') : t('flow.find')}
      </button>
    );
  }
  return (
    <Button
      type="button"
      size={stage ? 'lg' : 'sm'}
      variant={stage ? 'primary' : 'outline'}
      data-testid={testId}
      data-finding={finding || undefined}
      aria-busy={finding || undefined}
      aria-describedby={describedBy}
      disabled={running}
      title={running && !finding ? t('turnRunning') : undefined}
      onClick={onPress}
      className={cn('gap-2', stage ? 'atlas-touch-floor atlas-touch-floor-wide' : 'atlas-touch-floor')}
    >
      <Route size={ICON_SIZE.sm} aria-hidden />
      {finding ? t('flow.finding') : t('flow.find')}
    </Button>
  );
}
