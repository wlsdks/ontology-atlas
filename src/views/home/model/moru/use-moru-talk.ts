import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { buildChatNodeIndex, type KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { AgentLiveWorkInput } from '@/features/agent-activity';
import type { MoruAsk, MoruRequest, MoruTalk } from '@/features/moru';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { chatWaits, type ChatWait } from '@/shared/lib/agent-chat/chat-waits';
import { useWholeCommands } from '@/shared/lib/work-status/use-whole-commands';
import { useBuiltInEnd } from '@/widgets/vault-agent-panel';

import { moruTold } from './moru-told';

interface MoruTalkSources {
  folder: string | null;
  nodes: readonly KnowledgeGraphNode[] | null | undefined;
  liveWork: AgentLiveWorkInput | null;
  /** The built-in agent's turn, whose steps are not told. */
  isBuiltInAtWork: boolean;
  /** The talk the panel draws now, by whose it is; null while it is hidden or draws a fix's. */
  drawnTalk: 'coding' | 'builtIn' | null;
}

/** All Moru shows of the map's talk, from what its panel told and the requests that wait in this app. */
export function useMoruTalk({ folder, nodes, liveWork, isBuiltInAtWork, drawnTalk }: MoruTalkSources): MoruTalk {
  const told = useSyncExternalStore(moruTold.subscribe, moruTold.read, moruTold.readServer);
  const waits = useSyncExternalStore(chatWaits.subscribe, chatWaits.read, chatWaits.readServer);
  const waiting = useMemo(() => newestWaitOf(waits, folder), [waits, folder]);
  const command = waiting?.wait.answer?.kind === 'command' ? waiting.wait.answer.command : null;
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
  useEffect(() => (isBuiltInAtWork ? moruTold.builtInEnded : undefined), [isBuiltInAtWork]);
  const ids = useMemo(() => (nodes ? buildChatNodeIndex(nodes) : null), [nodes]);

  return useMemo(() => {
    const isOurs = told.folder === folder;
    const running = isOurs ? told.running : null;
    const ends = [isOurs ? told.ended : null, builtInEnd && !told.readBuiltIn.has(builtInEnd.key) ? builtInEnd : null].filter((end) => end !== null);
    const unread = ends.find((end) => end.failed) ?? ends[0] ?? null;
    const id = liveWork?.targetSlug ? ids?.get(liveWork.targetSlug) ?? null : null;
    const node = id === null ? undefined : nodes?.find((candidate) => candidate.id === id);
    return {
      facts: {
        waiting: waiting !== null,
        failedUnread: unread?.failed === true,
        doneUnread: unread?.failed === false,
        working: running ?? (builtInSince === null ? null : { startedAt: builtInSince, newestStepAt: null }),
      },
      doing: {
        kind: liveWork === null ? 'any' : liveWork.phase === 'editing' ? 'changing' : 'reading',
        concept: node ? { id: node.id, name: node.display ?? node.title } : null,
      },
      stepKey: isOurs ? told.stepKey : null,
      request: waiting && requestOf(waiting.key, waiting.wait, isCommandWhole),
      endedKey: unread?.key ?? null,
    };
  }, [builtInEnd, builtInSince, folder, ids, isCommandWhole, liveWork, nodes, told, waiting]);
}

/** The newest request of the map's own talk; a fix's is answered beside the fix. O(waits). */
function newestWaitOf(waits: ReadonlyMap<string, ChatWait>, folder: string | null) {
  let newest: { key: string; wait: ChatWait } | null = null;
  for (const [key, wait] of waits) {
    if (folder === null || wait.folderRoot !== folder || wait.fixId || wait.door?.to !== DESTINATION_ADDRESS.map.to) continue;
    if (newest === null || wait.since >= newest.wait.since) newest = { key, wait };
  }
  return newest;
}

function requestOf(key: string, wait: ChatWait, isCommandWhole: boolean | undefined): MoruRequest {
  const { answer, ask: asked } = wait;
  const ask: MoruAsk = answer?.kind === 'command'
    ? { kind: 'command', command: answer.command, folder: answer.cwd }
    : answer?.kind === 'outsideAccess'
      ? { kind: 'outsideAccess', path: answer.path }
      : { kind: 'inThePanel', action: asked?.action ?? 'other', files: filesOf(asked) };
  const read = ask.kind !== 'command' ? 'whole' : isCommandWhole === undefined ? 'reading' : isCommandWhole ? 'whole' : 'notWhole';
  return { key, ask, read };
}

/** The files a request names; none when it leaves one unnamed. */
function filesOf(asked: ChatWait['ask']): readonly string[] {
  if (!asked) return [];
  if (asked.card) return asked.card.isWhole ? asked.card.files : [];
  return asked.target === null ? [] : [asked.target];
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
