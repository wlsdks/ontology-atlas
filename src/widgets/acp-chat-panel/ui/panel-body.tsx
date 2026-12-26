import { useEffect, useState } from 'react';

import { talkProgramOf } from '@/features/acp-session';

import { panelEngineOf } from '../model/panel-engine';
import type { AcpChatPanelBodyProps } from './AcpChatPanelBody';
import { ProgramOfPanel } from './chat-panel/talk/program-context';

type ChatPanelBody = typeof import('./AcpChatPanelBody').AcpChatPanelBody;
type BodyLoad = { body: ChatPanelBody; usePanelTalk: typeof import('../model/use-panel-talk').usePanelTalk } | { failure: unknown };

/** Kept once the module has arrived, so a panel mounted later draws the body in its first render. */
let loadedBody: BodyLoad | null = null;

/** A failed fetch is not kept: the next panel tries again. */
export async function loadPanelBody(): Promise<BodyLoad> {
  try {
    const [{ AcpChatPanelBody }, { usePanelTalk }] = await Promise.all([import('./AcpChatPanelBody'), import('../model/use-panel-talk')]);
    loadedBody = { body: AcpChatPanelBody, usePanelTalk };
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
  // Another carrier is another conversation, and each holds its own state.
  const engine = panelEngineOf(props.runtimeId);
  if (engine === 'acp') return <load.body key={engine} {...props} />;
  return (
    <ProgramOfPanel value={talkProgramOf(props.runtimeId) ?? 'claude-code'}>
      <load.body key={engine} {...props} useSession={load.usePanelTalk} />
    </ProgramOfPanel>
  );
}
