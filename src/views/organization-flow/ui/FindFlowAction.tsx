import { Plug, Route } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { Button, controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * "Find the flow in the sources": the stage's primary action, a quiet one at the drawing's top
 * right or beside a work with no steps. With no agent set up the stage or the drawing holds the
 * app's sentence for that, linking to Agents, or says an agent is being found; the list stays quiet. While this screen's request runs it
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
  // The drawing or the stage beside the list already offers the one way to connect.
  if (!dockReady && place === 'list') return null;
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
        className={cn(controlClass({ shape: 'link', size: stage ? 'lg' : 'md', tone: 'accent', hoverInk: 'strong' }), 'gap-1.5')}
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
        className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'accent' }), 'flex-none')}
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
      busy={finding}
      busyLabel={t('flow.finding')}
      aria-describedby={describedBy}
      disabled={running}
      title={running && !finding ? t('turnRunning') : undefined}
      onClick={onPress}
      className="gap-2"
    >
      <Route size={ICON_SIZE.sm} aria-hidden />
      {t('flow.find')}
    </Button>
  );
}
