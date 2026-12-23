import { useMemo } from "react";
import { useTranslations } from "use-intl";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { sourceCitations } from "@/shared/lib/library/citation-tree";
import { normalizeOriginalPaths, parseWikilinkHref, resolveSourceCitation, rewriteWikilinks } from "@/shared/lib/library/source-citation";
import { SourceCitation } from "@/shared/ui/citation/source-citation";
import type { ReaderCitation } from "@/shared/ui/citation/citation-popover";

/** One sentence of an answer with its citations, which open their passage as the page's do. */
export function AnswerSentence({ text, knownOriginalPaths, onCitationPress }: {
  text: string;
  knownOriginalPaths: ReadonlySet<string>;
  onCitationPress: (citation: ReaderCitation, button: HTMLButtonElement) => void;
}) {
  const t = useTranslations("library");
  const known = useMemo(() => normalizeOriginalPaths(knownOriginalPaths), [knownOriginalPaths]);
  const remarkPlugins = useMemo(() => [remarkGfm, () => sourceCitations({ ownSource: null, t })], [t]);
  return (
    <ReactMarkdown
      skipHtml
      remarkPlugins={remarkPlugins}
      components={{
        p: ({ children }) => <>{children}</>,
        img: () => null,
        a: ({ href, children, ...rest }) => {
          const wikilink = href ? parseWikilinkHref(href) : null;
          const citation = wikilink ? resolveSourceCitation(wikilink.rawSlug, wikilink.rawAnchor, known, true) : null;
          if (!citation) return <>{children}</>;
          return (
            <SourceCitation
              citation={citation}
              isNext={"data-citation-next" in rest}
              isLabelled={wikilink?.labelled === true}
              onPress={(button) => onCitationPress({ path: citation.path, rawPath: citation.rawPath, anchor: citation.anchor }, button)}
            >
              {children}
            </SourceCitation>
          );
        },
      }}
    >
      {rewriteWikilinks(text)}
    </ReactMarkdown>
  );
}
