import type { Components } from 'react-markdown';

import { CHAT_MARKDOWN_FRAMES } from '@/shared/ui/chat-markdown/chat-markdown-frames';

import { slugMarkComponents } from './slug-marks';

export function chatMarkdownComponents(
  known: ReadonlySet<string> | undefined,
  onHoverSlug: ((slug: string | null) => void) | undefined,
): Components {
  const marked = slugMarkComponents(known, onHoverSlug) ?? {};
  return { ...marked, ...CHAT_MARKDOWN_FRAMES };
}
