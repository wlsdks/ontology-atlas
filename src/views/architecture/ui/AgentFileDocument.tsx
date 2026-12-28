import { useCallback, useMemo } from 'react';

import type { VaultDoc } from '@/entities/docs-vault';
import { stringHash } from '@/shared/lib/string-hash';
import { DocsVaultViewer } from '@/widgets/docs-vault';

const NO_SLUGS = new Set<string>();
const goNowhere = () => {};
const RADIX = 36;

/** An agent file's text in the app's document reader. Its version is its text, so no other folder's `AGENTS.md` shows for it. */
export function AgentFileDocument({ path, text }: { path: string; text: string }) {
  const doc = useMemo<VaultDoc>(() => ({
    slug: path.replace(/\.md$/, ''),
    path,
    title: path,
    tags: [],
    frontmatter: {},
    updatedAt: '',
    linksOut: [],
    mtime: Number.parseInt(stringHash(text), RADIX),
  }), [path, text]);
  const getDocContent = useCallback(() => Promise.resolve(text), [text]);
  return <DocsVaultViewer doc={doc} vaultSlugs={NO_SLUGS} onNavigate={goNowhere} getDocContent={getDocContent} isPlainText />;
}
