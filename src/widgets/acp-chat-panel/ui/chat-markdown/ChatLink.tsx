import { useNavigate } from '@tanstack/react-router';
import { useMemo, useRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import type { ExtraProps } from 'react-markdown';
import { useTranslations } from 'use-intl';

import type { VaultManifest } from '@/entities/docs-vault';
import { useLocalVaultState } from '@/entities/vault-session';
import {
  decodeWikilinkSlug, normalizeOriginalPaths, parseWikilinkHref, resolveSourceCitation, type WikilinkHref,
} from '@/shared/lib/library/source-citation';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { CitationPopover, type CitationPopoverHandle } from '@/shared/ui/citation/citation-popover';
import { PAGE_LINK_CLASS } from '@/shared/ui/citation/page-link-class';
import { SourceCitation } from '@/shared/ui/citation/source-citation';

/** Sent up from a link in the chat that opened something in the Wiki, so a dock that covers it can step aside. */
export const CHAT_OPENED_WIKI = 'ontology-atlas:chat-opened-wiki';

interface ListedFiles {
  sources: ReadonlyMap<string, string> | undefined;
  bytes: ReadonlyMap<string, number>;
  pageTitles: ReadonlyMap<string, string>;
}

const listed = new WeakMap<VaultManifest, ListedFiles>();

/** What a chat's links need of the folder's listing, built once per listing however many links there are. */
function filesOf(manifest: VaultManifest): ListedFiles {
  let files = listed.get(manifest);
  if (!files) {
    const sources = manifest.sources ?? [];
    files = {
      sources: normalizeOriginalPaths(new Set(sources.map((source) => source.path))),
      bytes: new Map(sources.map((source) => [source.path, source.bytes])),
      pageTitles: new Map(manifest.docs.filter((doc) => doc.slug.startsWith('wiki/')).map((doc) => [doc.slug.normalize('NFC'), doc.title])),
    };
    listed.set(manifest, files);
  }
  return files;
}

/** A link in an agent's message: a source citation, a wiki page, or an address on the web. */
export function ChatLink({ href, children, node: _node, ...rest }: ComponentPropsWithoutRef<'a'> & ExtraProps) {
  const wikilink = href ? parseWikilinkHref(href) : null;
  if (!wikilink) return <a href={href} {...rest}>{children}</a>;
  return <WikiLink wikilink={wikilink} isNext={'data-citation-next' in rest}>{children}</WikiLink>;
}

function WikiLink({ wikilink, isNext, children }: { wikilink: WikilinkHref; isNext: boolean; children: ReactNode }) {
  const t = useTranslations('library');
  const navigate = useNavigate({ from: '/$locale' });
  const { handle, manifest } = useLocalVaultState('handle', 'manifest');
  const files = useMemo(() => (manifest ? filesOf(manifest) : null), [manifest]);
  const popoverRef = useRef<CitationPopoverHandle>(null);
  const pressedRef = useRef<HTMLButtonElement | null>(null);
  const openInWiki = (search: { tab: 'wiki'; page: string } | { tab: 'sources'; source: string; at?: string }) => {
    pressedRef.current?.dispatchEvent(new CustomEvent(CHAT_OPENED_WIKI, { bubbles: true }));
    void navigate({ to: '/$locale/library/', search });
  };

  const citation = resolveSourceCitation(wikilink.rawSlug, wikilink.rawAnchor, files?.sources, files !== null);
  if (!citation) {
    const slug = decodeWikilinkSlug(wikilink.rawSlug);
    const title = files?.pageTitles.get(slug);
    if (title === undefined) return <>{children}</>;
    return (
      <button type="button" title={slug} className={`inline whitespace-normal text-left ${PAGE_LINK_CLASS}`}
        onClick={(event) => {
          pressedRef.current = event.currentTarget;
          openInWiki({ tab: 'wiki', page: slug });
        }}>
        {wikilink.labelled ? children : title}
      </button>
    );
  }
  const onPress = citation.status === 'unavailable' ? undefined : (button: HTMLButtonElement) => {
    pressedRef.current = button;
    popoverRef.current?.open({ path: citation.path, rawPath: citation.rawPath, anchor: citation.anchor }, button);
  };
  return (
    <>
      <SourceCitation citation={citation} isNext={isNext} isLabelled={wikilink.labelled} onPress={onPress}>{children}</SourceCitation>
      {citation.status !== 'unavailable' && files ? (
        <CitationPopover
          ref={popoverRef}
          rootPath={handle ? getTauriVaultRootPath(handle) ?? null : null}
          listedBytes={files.bytes}
          onOpenSource={(source, at) => openInWiki({ tab: 'sources', source, at })}
          t={t}
        />
      ) : null}
    </>
  );
}
