import fs from 'node:fs/promises';
import type { Plugin } from 'vite';

import { markdownBody } from '../lib/frontmatter-codec.mjs';

const QUERY = '?body';

/** `import '/docs/guide/trust.md?body'` is the file's Markdown without its frontmatter, so no page reads frontmatter. */
export function atlasMarkdownBody(): Plugin {
  return {
    name: 'atlas-markdown-body',
    enforce: 'pre',
    async load(id) {
      if (!id.endsWith(QUERY)) return null;
      const file = id.slice(0, -QUERY.length);
      this.addWatchFile(file);
      return `export default ${JSON.stringify(markdownBody(await fs.readFile(file, 'utf8')))}`;
    },
  };
}
