import { useMemo } from 'react';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useTranslations } from 'use-intl';

import { linkWikiAddresses, sourceCitations, type MarkdownNode } from '@/shared/lib/library/citation-tree';
import { citedSourcePaths } from '@/shared/lib/library/citation-words';
import { nameWikiSection, readsAsWikiPage, wikiSectionLabels } from '@/shared/lib/library/wiki-sections';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';

/** An address the agent is still writing; shown whole, as a citation, once it closes. */
const OPEN_ADDRESS = /\[\[[^\]\n]*\]?$/u;

/**
 * An agent's message, with the sources and wiki pages it names as the links the Wiki draws. Atlas asks
 * for a new answer under a wiki page's English headings, so one that comes back so reads as its page
 * will, in the reader's language.
 */
export function CitedChatMarkdown({ text, components, isStreaming = false }: {
  text: string;
  components: Components;
  isStreaming?: boolean;
}) {
  const t = useTranslations('library');
  // By value, so a message parses its settled blocks again only when it cites one more file.
  const cited = useMemo(() => citedSourcePaths(text).join('\n'), [text]);
  const isPage = readsAsWikiPage(text);
  const remarkPlugins = useMemo(() => {
    const labels = wikiSectionLabels(t);
    const nameSections = () => (tree: MarkdownNode) => tree.children?.forEach((node) => nameWikiSection(node, labels));
    return [
      remarkGfm, linkWikiAddresses, () => sourceCitations({ ownSource: null, citedElsewhere: cited ? cited.split('\n') : [], t }),
      ...(isPage ? [nameSections] : []),
    ];
  }, [cited, isPage, t]);
  return <ChatMarkdown text={isStreaming ? text.replace(OPEN_ADDRESS, '') : text} components={components} remarkPlugins={remarkPlugins} />;
}
