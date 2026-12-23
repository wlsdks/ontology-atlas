import { memo, useState } from 'react';
import ReactMarkdown, { type Components, type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { detachedCopy } from '@/shared/lib/detached-copy';

import { splitMarkdownBlocks } from '@/shared/lib/agent-chat/markdown-blocks';

type RemarkPlugins = NonNullable<Options['remarkPlugins']>;

const REMARK_PLUGINS: RemarkPlugins = [remarkGfm];

const MarkdownBlock = memo(function MarkdownBlock({
  text,
  components,
  remarkPlugins,
}: {
  text: string;
  components: Components;
  remarkPlugins: RemarkPlugins;
}) {
  return (
    <ReactMarkdown remarkPlugins={remarkPlugins} components={components}>
      {text}
    </ReactMarkdown>
  );
});

function settleBlocks(text: string, previous: readonly string[]): readonly string[] {
  return splitMarkdownBlocks(text).map((piece, index) =>
    previous[index] === piece ? previous[index] : detachedCopy(piece),
  );
}

export const ChatMarkdown = memo(function ChatMarkdown({
  text,
  components,
  remarkPlugins = REMARK_PLUGINS,
}: {
  text: string;
  components: Components;
  /** In place of GFM alone; a new list parses every block again, so hold it still. */
  remarkPlugins?: RemarkPlugins;
}) {
  const [settled, setSettled] = useState(() => ({ text, blocks: settleBlocks(text, []) }));
  let blocks = settled.blocks;
  if (settled.text !== text) {
    blocks = settleBlocks(text, settled.blocks);
    setSettled({ text, blocks });
  }
  return blocks.map((block, index) => (
    <MarkdownBlock key={index} text={block} components={components} remarkPlugins={remarkPlugins} />
  ));
});
