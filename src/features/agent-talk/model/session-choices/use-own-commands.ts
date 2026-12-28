import { useEffect, useState } from 'react';

import type { ListedCommand } from './command-list';
import { talkProgramOf } from '../talk/program-of-talk';
import { pageTalkWire } from '../talk/page-talk-wire';

const NONE: readonly ListedCommand[] = [];

/** The person's own commands of the agent, asked for each time a person begins to type one. Codex tells none. */
export function useOwnCommands(runtimeId: string, folder: string | null, fix: string | null, isTyped: boolean): readonly ListedCommand[] {
  const [told, setTold] = useState<{ of: string; commands: readonly ListedCommand[] } | null>(null);
  const of = JSON.stringify([runtimeId, folder, fix]);
  const isAsked = isTyped && folder !== null && talkProgramOf(runtimeId) === 'claude-code';
  useEffect(() => {
    if (!isAsked) return;
    let isLeft = false;
    void pageTalkWire.commands({ folder, fix }).then((commands) => {
      if (!isLeft) setTold({ of, commands });
    });
    return () => { isLeft = true; };
  }, [isAsked, folder, fix, of]);
  return told?.of === of ? told.commands : NONE;
}
