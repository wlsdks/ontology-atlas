import { useLayoutEffect, useRef } from 'react';
import { Bot } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { focusWithoutTooltip } from '@/shared/ui/hints/tooltip';
import { CHROME_SEGMENT_COUNT_CLASS, ChromeSegment } from '@/shared/ui/controls/chrome-group';

export const AGENT_CHANGES_PANEL_ID = 'agent-changes-panel';

/** What agents changed on this map: the number is the turns the person has not marked seen. */
export function AgentChangesChip({ unseen, isAwaited, isOpen, mapPanelOpen, onToggle }: {
  unseen: number;
  /** An agent outside this app waits for an answer, which only this list tells. */
  isAwaited: boolean;
  isOpen: boolean;
  /** A list stands on the map, which the hint would cover. */
  mapPanelOpen: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations('agentActivity');
  const chipRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(isOpen);
  useLayoutEffect(() => {
    const closed = wasOpenRef.current && !isOpen;
    wasOpenRef.current = isOpen;
    // The keyboard comes back from the list, never from a control the person has moved on to.
    const { activeElement } = document;
    if (closed && (activeElement === document.body || activeElement?.closest(`#${AGENT_CHANGES_PANEL_ID}`))) focusWithoutTooltip(chipRef.current);
  }, [isOpen]);
  const said = [t('changes.title'), isAwaited ? t('changes.waiting') : null, unseen > 0 ? t('changes.unseen', { count: unseen }) : null];
  return (
    <ChromeSegment
      ref={chipRef}
      data-testid="agent-changes-chip"
      data-awaited={isAwaited || undefined}
      active={isOpen}
      aria-expanded={isOpen}
      aria-controls={isOpen ? AGENT_CHANGES_PANEL_ID : undefined}
      aria-label={said.filter((part) => part !== null).join('. ')}
      title={mapPanelOpen ? undefined : t('changes.what')}
      onClick={onToggle}
      className="pointer-events-auto"
      icon={<Bot aria-hidden />}
      badge={isAwaited || unseen > 0 ? (
        <>
          {isAwaited ? <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-[color:var(--color-status-warning)]" /> : null}
          {unseen > 0 ? <span data-testid="agent-changes-unseen" className={cn(CHROME_SEGMENT_COUNT_CLASS, 'motion-swap-in')}>{unseen > 99 ? '99+' : unseen}</span> : null}
        </>
      ) : null}
    >
      <span className="group-data-[toolbar-folded~=changes-word]/map-toolbar:sr-only">{t('changes.title')}</span>
    </ChromeSegment>
  );
}
