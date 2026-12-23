import { useMemo } from 'react';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useTranslations } from 'use-intl';

import { linkWikiAddresses, sourceCitations } from '@/shared/lib/library/citation-tree';
import { citedSourcePaths } from '@/shared/lib/library/citation-words';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';

/** An address the agent is still writing; shown whole, as a citation, once it closes. */
const OPEN_ADDRESS = /\[\[[^\]\n]*\]?$/u;

/** An agent's message, with the sources and wiki pages it names as the links the Wiki draws. */
export function CitedChatMarkdown({ text, components, isStreaming = false }: {
  text: string;
  components: Components;
  isStreaming?: boolean;
}) {
  const t = useTranslations('library');
  // By value, so a message parses its settled blocks again only when it cites one more file.
  const cited = useMemo(() => citedSourcePaths(text).join('\n'), [text]);
  const remarkPlugins = useMemo(
    () => [remarkGfm, linkWikiAddresses, () => sourceCitations({ ownSource: null, citedElsewhere: cited ? cited.split('\n') : [], t })],
    [cited, t],
  );
  return <ChatMarkdown text={isStreaming ? text.replace(OPEN_ADDRESS, '') : text} components={components} remarkPlugins={remarkPlugins} />;
}
