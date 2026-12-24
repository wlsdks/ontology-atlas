import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'use-intl';

import { holdRunning } from '@/shared/lib/navigation/running-things';
import { WidgetErrorFallback } from '@/shared/ui';
import { ErrorBoundary } from '@/shared/ui/fallbacks/error-boundary';
import { folderHolds } from '@/shared/lib/agent-chat/folder-holds';

import { awayProps, heldProps, keptPanels, leftAtRest, onScreen } from '../model/kept-panels';
import { useSayNotSent, useSayWorkEnded } from '../model/say-not-sent';

type ChatPanelBody = typeof import('./AcpChatPanel').AcpChatPanelBody;
type BodyLoad = { body: ChatPanelBody } | { failure: unknown };

/** Kept once the module has arrived, so a keeper mounted later draws the body in its first render. */
let loadedBody: BodyLoad | null = null;

/**
 * The panel body's module, fetched once a panel first exists. It is held in state, not behind `lazy`:
 * a lazy component suspends on its first render even when its module is already loaded, and React
 * reveals it no sooner than 300 ms later, after a dock has stopped waiting to focus the composer.
 */
function usePanelBody(needed: boolean): BodyLoad | null {
  const [load, setLoad] = useState(loadedBody);
  useEffect(() => {
    if (!needed || load) return;
    let current = true;
    import('./AcpChatPanel').then(
      (module) => {
        loadedBody = { body: module.AcpChatPanelBody };
        if (current) setLoad(loadedBody);
      },
      (failure: unknown) => {
        if (current) setLoad({ failure });
      },
    );
    return () => {
      current = false;
    };
  }, [needed, load]);
  return load;
}

/** Inside the panel's error boundary, so a module that failed to load shows the panel's failure. */
function PanelBody({ load, ...props }: { load: BodyLoad } & ComponentProps<ChatPanelBody>) {
  if ('failure' in load) throw load.failure;
  const Body = load.body;
  return <Body {...props} />;
}

function passEscapeToSeat(event: KeyboardEvent<HTMLElement>, node: HTMLElement) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  event.stopPropagation();
  const relayed = new window.KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
  if (!node.dispatchEvent(relayed)) event.preventDefault();
}

export function AcpChatPanelKeeper() {
  const panels = useSyncExternalStore(keptPanels.subscribe, keptPanels.read, keptPanels.readNone);
  // A turn outside the keeper takes or leaves the folder: `heldProps` reads it at each draw.
  useSyncExternalStore(folderHolds.subscribe, folderHolds.read, folderHolds.read);
  const load = usePanelBody(panels.length > 0);
  const t = useTranslations('topology.widgetError');
  const parkingRef = useRef<HTMLDivElement>(null);
  const sayNotSent = useSayNotSent();
  const sayWorkEnded = useSayWorkEnded();
  useLayoutEffect(() => {
    keptPanels.sayThrough(sayNotSent);
  });
  const atWork = panels.filter((panel) => panel.busy).length;
  useEffect(() => {
    holdRunning('chats', atWork);
    return () => holdRunning('chats', 0);
  }, [atWork]);
  // Once the panels as they now stand are committed, a panel left at rest that no seat took back goes.
  useEffect(() => {
    keptPanels.dropLeft();
  }, [panels]);
  useLayoutEffect(() => {
    keptPanels.park(parkingRef.current);
    return () => {
      keptPanels.park(null);
      keptPanels.sayThrough(null);
      keptPanels.reset();
    };
  }, []);
  return (
    <>
      <div ref={parkingRef} hidden inert aria-hidden data-kept-agent-parking="" />
      {panels.map((panel) =>
        createPortal(
          <div className="contents" onKeyDown={(event) => passEscapeToSeat(event, panel.node)}>
            <ErrorBoundary
              resetKey={`${panel.key}:${panel.round}`}
              onError={() => keptPanels.crashed(panel.key)}
              fallback={({ error, reset }) => (
                <WidgetErrorFallback
                  error={error}
                  onReset={reset}
                  title={t('panelTitle')}
                  body={t('body')}
                  retryLabel={t('retry')}
                  className="min-h-0 flex-1"
                />
              )}
            >
              {load && (
                <PanelBody
                  load={load}
                  {...(panel.seated ? heldProps(panel.key, panel.props) : awayProps(panel.props))}
                  leftAtRest={leftAtRest(panel)}
                  onWorkEnded={sayWorkEnded}
                  onAgentUpChange={keptPanels.agentReporter(panel.key)}
                  onTurnStarted={keptPanels.turnReporter(panel.key)}
                  onBusyChange={keptPanels.busyReporter(panel.key)}
                  onOpeningRequestSent={keptPanels.sentReporter(panel.key)}
                  onOpeningRequestStuck={keptPanels.stuckReporter(panel.key)}
                  onOpeningRequestUnsent={keptPanels.unsentReporter(panel.key)}
                  onRuntimeChange={panel.seated && panel.props.onRuntimeChange ? keptPanels.toolPicker(panel.key) : undefined}
                  onTypedRequestChange={keptPanels.typedReporter(panel.key)}
                  onTypedRequestSettled={keptPanels.typedSettledReporter(panel.key)}
                  onStoppedRequest={keptPanels.stopReporter(panel.key)}
                  handedRequests={onScreen(panel) ? panel.handed : undefined}
                  takeHandedRequests={keptPanels.handedTaker(panel.key)}
                />
              )}
            </ErrorBoundary>
          </div>,
          panel.node,
          panel.key,
        ),
      )}
    </>
  );
}
