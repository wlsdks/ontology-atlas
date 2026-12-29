import { withPictureLines } from '@/shared/lib/agent-chat/chat-pictures';

import type { StartPlace } from '../../ui/work/start-place';

/** What the agent is told first: the person's words, and in plain words behind them the place of the map they chose. */
export function startMessage(text: string, place: Pick<StartPlace, 'title' | 'folder'> | null): string {
  const message = withPictureLines(text);
  if (place === null || text.trim() === '') return message;
  return `${message.trimEnd()}\n\nPlace: ${place.title} (${place.folder})`;
}
