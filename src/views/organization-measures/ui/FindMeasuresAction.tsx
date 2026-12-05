import { FileSearch, Plug } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { Button, controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * "Find measures in the sources": the stage's primary action, or the header's quiet one beside a
 * list. With no agent set up it is the app's sentence for that, linking to Agents; while an agent
 * is being found it says so. While this screen's request runs it says so and cannot be pressed,
 * and while another screen's turn holds the folder it says why on hover. `describedBy` names the
 * line that says what a press sends out of the computer, when it stands apart from the action.
 */
export function FindMeasuresAction({ place, dockReady, connecting, finding, running, describedBy, onPress }: {
  place: 'stage' | 'header';
  dockReady: boolean;
  connecting: boolean;
  finding: boolean;
  running: boolean;
  describedBy?: string;
  onPress: () => void;
}) {
  const t = useTranslations('organization');
  const tConnect = useTranslations('agentConnect');
  const stage = place === 'stage';
  if (!dockReady && connecting) {
    return (
      <p data-testid="measures-agent-connecting" role="status" className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
        <Plug size={ICON_SIZE.sm} aria-hidden />
        {tConnect('connecting')}
      </p>
    );
  }
  if (!dockReady) {
    return (
      <Link
        {...DESTINATION_ADDRESS.agents}
        data-testid="measures-agent-setup"
        className={cn(controlClass({ shape: 'link', size: stage ? 'lg' : 'md', tone: 'accent', hoverInk: 'strong' }), 'atlas-touch-floor gap-1.5')}
      >
        <Plug size={ICON_SIZE.sm} aria-hidden />
        {tConnect('title')}
      </Link>
    );
  }
  return (
    <Button
      type="button"
      size={stage ? 'lg' : 'sm'}
      variant={stage ? 'primary' : 'outline'}
      data-testid={stage ? 'measures-find' : 'measures-find-more'}
      data-finding={finding || undefined}
      aria-busy={finding || undefined}
      aria-describedby={describedBy}
      disabled={running}
      title={running && !finding ? t('turnRunning') : undefined}
      onClick={onPress}
      className={cn('gap-2', stage ? 'atlas-touch-floor atlas-touch-floor-wide' : 'atlas-touch-floor')}
    >
      <FileSearch size={ICON_SIZE.sm} aria-hidden />
      {finding ? t('measures.finding') : t(stage ? 'measures.find' : 'measures.findMore')}
    </Button>
  );
}
