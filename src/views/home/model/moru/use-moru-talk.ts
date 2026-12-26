import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { buildChatNodeIndex, type KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { AgentLiveWorkInput } from '@/features/agent-activity';
import type { MoruAsk, MoruRequest, MoruTalk } from '@/features/moru';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { chatWaits, type ChatWait } from '@/shared/lib/agent-chat/chat-waits';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { readUntilInTime } from '@/shared/lib/work-status/late-read';
import { readCommandLine } from '@/shared/lib/work-status/tauri-work-status';

import { moruTold } from './moru-told';

interface MoruTalkSources {
  folder: string | null;
  nodes: readonly KnowledgeGraphNode[] | null | undefined;
  liveWork: AgentLiveWorkInput | null;
  /** The built-in agent's turn, whose steps are not told. */
  isBuiltInAtWork: boolean;
  isPanelOpen: boolean;
}

/** All Moru shows of the map's talk, from what its panel told and the requests that wait in this app. */
export function useMoruTalk({ folder, nodes, liveWork, isBuiltInAtWork, isPanelOpen }: MoruTalkSources): MoruTalk {
  const told = useSyncExternalStore(moruTold.subscribe, moruTold.read, moruTold.readServer);
  const waits = useSyncExternalStore(chatWaits.subscribe, chatWaits.read, chatWaits.readServer);
  const waiting = useMemo(() => newestWaitOf(waits, folder), [waits, folder]);
  const command = waiting?.wait.answer?.kind === 'command' ? waiting.wait.answer.command : null;
  const isCommandWhole = useWholeCommand(command);
  const builtInSince = useSince(isBuiltInAtWork);
  const { ended } = told;
  useEffect(() => {
    if (isPanelOpen && ended) moruTold.markRead();
  }, [isPanelOpen, ended]);
  const ids = useMemo(() => (nodes ? buildChatNodeIndex(nodes) : null), [nodes]);

  return useMemo(() => {
    const isOurs = told.folder === folder;
    const running = isOurs ? told.running : null;
    const unread = isOurs ? told.ended : null;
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
  }, [builtInSince, folder, ids, isCommandWhole, liveWork, nodes, told, waiting]);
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

function requestOf(key: string, wait: ChatWait, isCommandWhole: boolean): MoruRequest {
  const { answer } = wait;
  const ask: MoruAsk = answer?.kind === 'command'
    ? { kind: 'command', command: answer.command, folder: answer.cwd ? answer.cwd.split('/').at(-1) ?? null : wait.folderName }
    : answer?.kind === 'outsideAccess'
      ? { kind: 'outsideAccess', path: answer.path }
      : { kind: 'inThePanel' };
  return { key, ask, isWhole: ask.kind === 'command' ? isCommandWhole : ask.kind === 'outsideAccess' };
}

/** Whether Rust reads the command whole, with nothing cut or masked; false until it has. */
function useWholeCommand(command: string | null): boolean {
  const [whole, setWhole] = useState<string | null>(null);
  useEffect(() => {
    if (command === null) return;
    return readUntilInTime({
      read: () => readCommandLine(command),
      answered: (read) => setWhole(read?.whole === true ? command : null),
      failed: ({ code }) => {
        reportWebviewError('unhandledrejection', code);
        setWhole(null);
      },
    });
  }, [command]);
  return command !== null && whole === command;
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
