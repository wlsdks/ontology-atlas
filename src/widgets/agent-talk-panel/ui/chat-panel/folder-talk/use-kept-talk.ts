import { useEffect, useState } from 'react';

import type { KeptTalk } from '@/features/acp-session';

import type { FolderTalk } from '../chat-panel-props';

interface KeptTalkOptions {
  folderTalk: FolderTalk | null;
  /** The panel is on show, in a folder that no other conversation holds, with nothing said in it. */
  mayLook: boolean;
  /** Absent where nothing can be shown without starting an agent. */
  readKeptTalk: (() => Promise<KeptTalk>) | undefined;
  /** The session has its conversation, or has said why not. */
  hasBegun: boolean;
}

/**
 * Whether the panel stays empty: from its first drawing until it is known whether the folder has a talk to go
 * on with, and then until that talk's rows are there. Wakes the panel nobody went into where going on ends no agent.
 */
export function useKeptTalk({ folderTalk, mayLook, readKeptTalk, hasBegun }: KeptTalkOptions): boolean {
  const [found, setFound] = useState<KeptTalk | null>(null);
  const enter = folderTalk?.enter;
  const waits = mayLook && !hasBegun && readKeptTalk !== undefined;
  const looks = waits && found === null;
  useEffect(() => {
    if (!looks) return undefined;
    let isCurrent = true;
    const tell = (kept: KeptTalk) => {
      if (isCurrent) setFound(kept);
    };
    readKeptTalk().then(tell, () => tell('none'));
    return () => {
      isCurrent = false;
    };
  }, [looks, readKeptTalk]);
  const isAsleep = folderTalk?.isAsleep ?? false;
  const wakes = waits && isAsleep && found === 'goesOn';
  useEffect(() => {
    if (wakes) enter?.();
  }, [enter, wakes]);
  return looks || (waits && (found === 'goesOn' || (found === 'endsAnother' && !isAsleep)));
}
