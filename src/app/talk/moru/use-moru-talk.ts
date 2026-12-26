import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { buildChatNodeIndex, type KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { AgentLiveWorkInput } from '@/features/agent-activity';
import { requestIdOf, seenRequest, type MoruAsk, type MoruRequest, type MoruStop, type MoruTalk } from '@/features/moru';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { chatWaits, type ChatWait } from '@/shared/lib/agent-chat/chat-waits';
import type { TurnErrorCode } from '@/shared/lib/llm-connection/agent-turn-protocol';
import { useWholeCommands } from '@/shared/lib/work-status/use-whole-commands';
import { useAgentMarks } from '@/widgets/ontology-map';
import { useBuiltInEnd } from '@/widgets/vault-agent-panel';

import { moruTold } from './moru-told';

const BUILT_IN_STOP: Partial<Record<TurnErrorCode, MoruStop>> = {
  'network-failed': 'network', 'timed-out': 'timeout', 'rate-limited': 'limit', rejected: 'key', 'key-unreadable': 'key',
};

interface MoruTalkSources {
  folder: string | null;
  nodes: readonly KnowledgeGraphNode[] | null | undefined;
  liveWork: AgentLiveWorkInput | null;
  /** The built-in agent's turn, whose steps are not told. */
  isBuiltInAtWork: boolean;
  /** The talk the panel draws now, by whose it is; null while it is hidden or draws a fix's. */
  drawnTalk: 'coding' | 'builtIn' | null;
}

/** All Moru shows of the app's talk, from what its panel told and the requests that wait in this app. */
export function useMoruTalk({ folder, nodes, liveWork, isBuiltInAtWork, drawnTalk }: MoruTalkSources): MoruTalk {
  const told = useSyncExternalStore(moruTold.subscribe, moruTold.read, moruTold.readServer);
  const waits = useSyncExternalStore(chatWaits.subscribe, chatWaits.read, chatWaits.readServer);
  const waiting = useMemo(() => newestWaitOf(waits, folder), [waits, folder]);
  const answer = waiting && answerOf(waiting.wait);
  const command = answer?.kind === 'command' ? answer.command : null;
  const whole = useWholeCommands(useMemo(() => [{ command }], [command]));
  const isCommandWhole = command === null ? undefined : whole.get(command);
  const builtInEnd = useBuiltInEnd(folder);
  const builtInSince = useSince(isBuiltInAtWork);
  const { ended } = told;
  useEffect(() => {
    if (drawnTalk === 'coding' && ended) moruTold.markRead();
  }, [drawnTalk, ended]);
  useEffect(() => {
    if (drawnTalk === 'builtIn' && builtInEnd) moruTold.markBuiltInRead(builtInEnd.key);
  }, [drawnTalk, builtInEnd]);
  const askedId = waiting && requestIdOf({ key: waiting.key, openedAt: waiting.wait.since });
  useEffect(() => {
    // Seen in the panel, so it stands beside him folded once the panel hides.
    if (drawnTalk === 'coding' && askedId !== null) seenRequest.mark(askedId);
  }, [askedId, drawnTalk]);
  useEffect(() => (isBuiltInAtWork ? moruTold.builtInEnded : undefined), [isBuiltInAtWork]);
  const { runs } = useAgentMarks(folder);
  const ids = useMemo(() => (nodes ? buildChatNodeIndex(nodes) : null), [nodes]);

  return useMemo(() => {
    const isOurs = told.folder === folder;
    const running = isOurs ? told.running : null;
    const own = isOurs ? told.ended : null;
    const ends: NonNullable<MoruTalk['ended']>[] = own ? [{ key: own.key, stop: own.stop, changed: runs.find((run) => run.turnId === own.turnId)?.changed.length ?? 0 }] : [];
    if (builtInEnd && !told.readBuiltIn.has(builtInEnd.key)) {
      const { key, status, code } = builtInEnd;
      ends.push({ key, changed: 0, stop: status === 'done' ? null : status === 'aborted' ? 'stopped' : (code && BUILT_IN_STOP[code]) ?? 'other' });
    }
    const unread = ends.find((end) => end.stop !== null) ?? ends[0] ?? null;
    const id = liveWork?.targetSlug ? ids?.get(liveWork.targetSlug) ?? null : null;
    const node = id === null ? undefined : nodes?.find((candidate) => candidate.id === id);
    return {
      facts: {
        waiting: waiting !== null,
        failedUnread: unread !== null && unread.stop !== null,
        doneUnread: unread !== null && unread.stop === null,
        working: running ?? (builtInSince === null ? null : { startedAt: builtInSince, newestStepAt: null }),
      },
      doing: {
        kind: liveWork === null ? 'any' : liveWork.phase === 'editing' ? 'changing' : 'reading',
        concept: node ? { id: node.id, name: node.display ?? node.title } : null,
      },
      stepKey: isOurs ? told.stepKey : null,
      request: waiting && requestOf(waiting.key, waiting.wait, isCommandWhole),
      ended: unread,
    };
  }, [builtInEnd, builtInSince, folder, ids, isCommandWhole, liveWork, nodes, runs, told, waiting]);
}

/** The newest request of the app's own talk, whose door is the map; a fix's is answered beside the fix. O(waits). */
function newestWaitOf(waits: ReadonlyMap<string, ChatWait>, folder: string | null) {
  let newest: { key: string; wait: ChatWait } | null = null;
  for (const [key, wait] of waits) {
    if (folder === null || wait.folderRoot !== folder || wait.fixId || wait.door?.to !== DESTINATION_ADDRESS.map.to) continue;
    if (newest === null || wait.since >= newest.wait.since) newest = { key, wait };
  }
  return newest;
}

/** What may be answered in place, now or once a review still being read lets it. */
const answerOf = ({ answer }: ChatWait) => (answer?.kind === 'openThere' ? answer.becomes ?? null : answer ?? null);

const IS_ABSOLUTE = /^(?:\/|[a-z]:[\\/]|\\\\)/i;

function requestOf(key: string, wait: ChatWait, isCommandWhole: boolean | undefined): MoruRequest {
  const answer = answerOf(wait);
  const ask: MoruAsk = answer?.kind === 'command'
    ? { kind: 'command', command: answer.command, folder: answer.cwd && IS_ABSOLUTE.test(answer.cwd) ? answer.cwd : null, ownFolder: wait.folderRoot ?? null }
    : answer?.kind === 'outsideAccess'
      ? { kind: 'outsideAccess', path: answer.path }
      : { kind: 'inThePanel', action: wait.ask?.action ?? 'other', ...namedIn(wait.ask) };
  const isHeldBack = wait.answer?.kind === 'openThere' && answer !== null;
  const read = isHeldBack || (ask.kind === 'command' && isCommandWhole === undefined) ? 'reading' : ask.kind !== 'command' || isCommandWhole ? 'whole' : 'notWhole';
  return { key, openedAt: wait.since, ask, read };
}

/** The files a request names, none when it leaves one unnamed; else the agent's own words for it. */
function namedIn(asked: ChatWait['ask']): { files: readonly string[]; title: string | null } {
  if (asked?.card) return { files: asked.card.isWhole ? asked.card.files : [], title: null };
  const target = asked?.target ?? null;
  return asked?.targetIs === 'file' && target !== null ? { files: [target], title: null } : { files: [], title: target };
}

function useSince(isOn: boolean): number | null {
  const [since, setSince] = useState<number | null>(null);
  useEffect(() => {
    if (!isOn) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock may not be read while rendering
    setSince(Date.now());
    return () => setSince(null);
  }, [isOn]);
  return isOn ? since : null;
}
