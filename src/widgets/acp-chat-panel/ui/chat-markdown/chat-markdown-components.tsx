import type { Components } from 'react-markdown';

import type { ChatCodeLabels } from '@/shared/ui/chat-markdown/chat-code-block';
import { chatMarkdownFrames } from '@/shared/ui/chat-markdown/chat-markdown-frames';

import { ChatLink } from './ChatLink';
import { slugMarkComponents } from './slug-marks';

export function chatMarkdownComponents(
  known: ReadonlySet<string> | undefined,
  onHoverSlug: ((slug: string | null) => void) | undefined,
  codeLabels: ChatCodeLabels,
): Components {
  const marked = slugMarkComponents(known, onHoverSlug) ?? {};
  return { ...marked, ...chatMarkdownFrames(codeLabels), a: ChatLink };
}
