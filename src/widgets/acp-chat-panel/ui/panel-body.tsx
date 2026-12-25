import { useEffect, useState } from 'react';

import { askProgramsInApp, useIsInApp } from '@/features/acp-session';

import type { AcpChatPanelBodyProps } from './AcpChatPanelBody';

type ChatPanelBody = typeof import('./AcpChatPanelBody').AcpChatPanelBody;
type HeldPanelBody = typeof import('./AcpChatPanelBody').HeldChatPanelBody;
type BodyLoad = { body: ChatPanelBody; held: HeldPanelBody } | { failure: unknown };

/** Kept once the module has arrived, so a panel mounted later draws the body in its first render. */
let loadedBody: BodyLoad | null = null;

/** A failed fetch is not kept: the next panel tries again. */
export async function loadPanelBody(): Promise<BodyLoad> {
  try {
    void askProgramsInApp();
    const module = await import('./AcpChatPanelBody');
    loadedBody = { body: module.AcpChatPanelBody, held: module.HeldChatPanelBody };
    return loadedBody;
  } catch (failure) {
    return { failure };
  }
}

/**
 * The panel body's module, no part of the first screen: fetched once a panel first needs it. It is
 * held in state, not behind `lazy`: a lazy component suspends on its first render even when its
 * module is already loaded, and React reveals it no sooner than 300 ms later, after a dock has
 * stopped waiting to focus the composer.
 */
export function usePanelBody(needed: boolean): BodyLoad | null {
  const [load, setLoad] = useState(loadedBody);
  useEffect(() => {
    if (!needed || load) return;
    let current = true;
    void loadPanelBody().then((loaded) => {
      if (current) setLoad(loaded);
    });
    return () => {
      current = false;
    };
  }, [needed, load]);
  return load ?? loadedBody;
}

/** Drawn inside an error boundary, so a module that failed to load shows the panel's failure. */
export function PanelBody({ load, ...props }: { load: BodyLoad } & AcpChatPanelBodyProps) {
  if ('failure' in load) throw load.failure;
  return props.mapsTheRest ? <MapPanelBody {...load} {...props} /> : <load.body {...props} />;
}

/** The conversation of the map, which the app holds for some programs. One that a screen has rules over stays with the page. */
function MapPanelBody({ body: InPage, held: InApp, ...props }: { body: ChatPanelBody; held: HeldPanelBody } & AcpChatPanelBodyProps) {
  const isInApp = useIsInApp(props.runtimeId);
  const { autoDecide, fixId, ...ofMap } = props;
  if (isInApp === null) return null;
  return isInApp && !autoDecide && !fixId ? <InApp {...ofMap} /> : <InPage {...props} />;
}
