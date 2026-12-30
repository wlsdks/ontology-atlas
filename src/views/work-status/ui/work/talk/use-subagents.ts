import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { createHeardSubagents, linesThatHanded, subagentRows, type SubagentRow, type SubagentsNow } from '../../../model/work/subagents';
import type { AgentTalk } from './use-agent-talk';

const NOTHING_TO_HEAR = () => () => {};
const NONE: ReadonlyMap<string, string> = new Map();
const MOST_KEPT = 500;
/** By subagent, the line of the conversation that handed it its work: seen while it runs, said once it is done. It holds ids and no words. */
const handed = new Map<string, string>();

function keep(lines: ReadonlyMap<string, string>): void {
  for (const [id, line] of lines) {
    handed.set(id, line);
    if (handed.size > MOST_KEPT) handed.delete(handed.keys().next().value!);
  }
}

export interface Subagents {
  rows: SubagentRow[];
  /** Its conversation says that the lead is at a turn. */
  isTurnOpen: boolean;
}

/** The subagents of the open conversation. A word more in it draws nothing again. */
export function useSubagents({ offer, talk }: Pick<AgentTalk, 'offer' | 'talk'>, { running, readAtMs }: SubagentsNow): Subagents {
  const [heardOf] = useState(createHeardSubagents);
  const read = useCallback(() => {
    const now = offer === 'both' ? talk?.read().talk : null;
    return now ? heardOf(now) : null;
  }, [heardOf, offer, talk]);
  const heard = useSyncExternalStore(talk?.subscribe ?? NOTHING_TO_HEAR, read);
  const lines = useMemo(() => (heard ? linesThatHanded(heard, running, handed) : NONE), [heard, running]);
  useEffect(() => keep(lines), [lines]);
  const rows = useMemo(() => subagentRows(heard, { running, readAtMs }, lines), [heard, running, readAtMs, lines]);
  return { rows, isTurnOpen: heard?.isTurnOpen === true };
}
