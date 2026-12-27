import { useEffect, useState } from 'react';

import { talkProgramOf } from '@/features/agent-talk';

import type { AgentTalkPanelBodyProps } from './AgentTalkPanelBody';
import { ProgramOfPanel } from './chat-panel/talk/program-context';

type ChatPanelBody = typeof import('./AgentTalkPanelBody').AgentTalkPanelBody;
type BodyLoad = { body: ChatPanelBody } | { failure: unknown };

/** Kept once the module has arrived, so a panel mounted later draws the body in its first render. */
let loadedBody: BodyLoad | null = null;

/** A failed fetch is not kept: the next panel tries again. */
export async function loadPanelBody(): Promise<BodyLoad> {
  try {
    loadedBody = { body: (await import('./AgentTalkPanelBody')).AgentTalkPanelBody };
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
export function PanelBody({ load, ...props }: { load: BodyLoad } & AgentTalkPanelBodyProps) {
  if ('failure' in load) throw load.failure;
  return (
    <ProgramOfPanel value={talkProgramOf(props.runtimeId) ?? 'claude-code'}>
      <load.body {...props} />
    </ProgramOfPanel>
  );
}
