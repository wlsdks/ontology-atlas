import { useEffect, useState } from 'react';

import type { FolderTalk } from '../chat-panel-props';

interface KeptTalkOptions {
  folderTalk: FolderTalk | null;
  /** Nobody went into the panel yet, and it is on show in a folder that no other conversation holds. */
  mayLook: boolean;
  /** Absent where nothing can be shown without starting an agent. */
  hasKeptTalk: (() => Promise<boolean>) | undefined;
  /** The session has its conversation, or is about to say why not. */
  hasBegun: boolean;
}

/** Wakes the open panel where the folder has a talk to go on with. `true` until that is known and its rows are there. */
export function useKeptTalk({ folderTalk, mayLook, hasKeptTalk, hasBegun }: KeptTalkOptions): boolean {
  const [found, setFound] = useState<boolean | null>(null);
  const enter = folderTalk?.enter;
  const looks = mayLook && found === null && hasKeptTalk !== undefined;
  useEffect(() => {
    if (!looks) return undefined;
    let isCurrent = true;
    const tell = (isThere: boolean) => {
      if (!isCurrent) return;
      setFound(isThere);
      if (isThere) enter?.();
    };
    hasKeptTalk().then(tell, () => tell(false));
    return () => {
      isCurrent = false;
    };
  }, [enter, hasKeptTalk, looks]);
  return looks || (found === true && !hasBegun);
}
