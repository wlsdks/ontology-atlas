import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { withoutErrorEcho } from '@/features/agent-talk';

import { groupEvents } from '../../group-events';
import { chatMarkdownComponents } from '../../chat-markdown/chat-markdown-components';
import { transcriptThoughts } from './transcript-thoughts';
import type { SessionState } from '../chat-panel-props';

const TERMINAL: ReadonlySet<string> = new Set(['completed', 'failed', 'cancelled']);

interface TranscriptModelOptions {
  events: SessionState['events'];
  /** A command that the agent started goes on while it works on nothing. */
  commandsRun: boolean;
  error: SessionState['error'];
  status: SessionState['status'];
  lastUserEventIndex: number;
  /** The open folder's root: a file is named by its path below it. */
  vaultRoot: string | null;
  /** The request whose turn the person stopped, or null. */
  stoppedRequestId: string | null;
  knownSlugs?: ReadonlySet<string>;
  onHoverSlug?: (slug: string | null) => void;
  answerFold: { request: string } | null;
  /** The calls whose turn already shows what they did in words of its own. */
  toldCalls: ReadonlySet<string>;
}

/** The calls of the request `requestId` that never reached an end. */
function openCallsOf(events: SessionState['events'], requestId: string | null): ReadonlySet<string> {
  const ids = new Set<string>();
  const start = requestId === null ? -1 : events.findIndex((event) => event.id === requestId);
  if (start < 0) return ids;
  for (let index = start + 1; index < events.length; index += 1) {
    const event = events[index]!;
    if (event.kind === 'user') break;
    if (event.kind === 'tool' && !TERMINAL.has(event.status)) ids.add(event.id);
  }
  return ids;
}

export function useTranscriptModel({
  events,
  commandsRun,
  error,
  status,
  lastUserEventIndex,
  vaultRoot,
  stoppedRequestId,
  knownSlugs,
  onHoverSlug,
  answerFold,
  toldCalls,
}: TranscriptModelOptions) {
  const transcriptItems = useMemo(() => {
    const shown = toldCalls.size === 0 ? events : events.filter(({ id }) => !toldCalls.has(id));
    return groupEvents(withoutErrorEcho(shown, error), vaultRoot);
  }, [events, error, toldCalls, vaultRoot]);

  // Stable renderers: a new function per render is a new component type, which remounts every row.
  const t = useTranslations('agentTalk');
  const copyLabel = t('codeCopy');
  const copiedLabel = t('codeCopied');
  const markdownComponents = useMemo(
    () => chatMarkdownComponents(knownSlugs, onHoverSlug, { copy: copyLabel, copied: copiedLabel }),
    [knownSlugs, onHoverSlug, copyLabel, copiedLabel],
  );

  const foldedAnswerIds = useMemo(() => {
    const ids = new Set<string>();
    if (!answerFold) return ids;
    const wanted = answerFold.request.trim();
    if (!wanted) return ids;
    let inside = false;
    // Several texts can answer one request: a report in the reader is the last, and what led to it stays.
    let standsInReader: string | null = null;
    const closeRequest = () => {
      if (standsInReader !== null) ids.add(standsInReader);
      standsInReader = null;
    };
    for (const item of transcriptItems) {
      if (item.kind !== 'event') continue;
      if (item.event.kind === 'user') {
        closeRequest();
        inside = item.event.text.trim() === wanted;
        continue;
      }
      if (!inside || item.event.kind !== 'agent') continue;
      if ('inReader' in answerFold) standsInReader = item.event.id;
      else ids.add(item.event.id);
    }
    closeRequest();
    return ids;
  }, [answerFold, transcriptItems]);
  const thoughts = useMemo(() => transcriptThoughts(transcriptItems, status === 'thinking'), [transcriptItems, status]);

  const liveToolIds = useMemo(() => {
    const ids = new Set<string>();
    if (status !== 'thinking') return ids;
    for (let index = lastUserEventIndex + 1; index < events.length; index += 1) {
      const event = events[index];
      if (event.kind === 'tool' && !TERMINAL.has(event.status)) {
        ids.add(event.id);
      }
    }
    return ids;
  }, [events, lastUserEventIndex, status]);
  // The agent keeps such a call open for as long as its command may run.
  const leftToolIds = useMemo(() => new Set(status === 'thinking' || !commandsRun ? []
    : events.filter((event) => event.kind === 'tool' && event.toolKind === 'execute' && event.status === 'in_progress').map(({ id }) => id)),
  [commandsRun, events, status]);
  const stoppedToolIds = useMemo(() => openCallsOf(events, stoppedRequestId), [events, stoppedRequestId]);
  return { transcriptItems, markdownComponents, foldedAnswerIds, thoughts, liveToolIds, leftToolIds, stoppedToolIds };
}
