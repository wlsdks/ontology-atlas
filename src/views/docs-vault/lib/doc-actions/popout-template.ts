import {
  DOC_COLUMN_GUTTER_PX,
  PROSE_MEASURE_REM,
} from "@/shared/ui/tokens/reading-measure";

import { escapeHtml } from "../persistence";

/**
 * The page is standalone, so `var(--color-*)` tokens do not resolve: colours are the tokens' literal
 * values, kept equal to `docs/DESIGN-SYSTEM.md`. Sizes are `rem` so it follows the reader's zoom.
 */
const POPOUT_TOKENS = {
  canvas: "#1d1c1b",
  panel: "#232221",
  textPrimary: "#eceae3",
  textSecondary: "#d2d0c9",
  textTertiary: "#b3b1a9",
  borderSoft: "rgba(255,255,255,0.08)",
  indigoAlphaStrong: "rgba(160,188,236,0.95)",
  indigoAlphaBorder: "rgba(233,231,224,0.21)",
  indigoAlphaSurface: "rgba(139,151,255,0.08)",
} as const;

const LEADS_OUT = /^(?:https?:|mailto:|#)/i;

/** The page's text as a file of its own: under its name, and with only the links that lead somewhere outside the app. */
export function standaloneArticle(article: Element, title: string): string {
  const copy = article.cloneNode(true) as Element;
  for (const link of copy.querySelectorAll("a")) {
    if (!LEADS_OUT.test(link.getAttribute("href") ?? "")) link.replaceWith(...link.childNodes);
  }
  if (!copy.querySelector("h1")) {
    const heading = copy.ownerDocument.createElement("h1");
    heading.textContent = title;
    copy.prepend(heading);
  }
  return copy.outerHTML;
}

export function buildDocsVaultPopoutHtml(
  title: string,
  htmlBody: string,
): string {
  const t = POPOUT_TOKENS;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
body {
  font-family: system-ui, -apple-system, "Apple SD Gothic Neo", Inter, "Segoe UI", sans-serif;
  background: ${t.panel};
  color: ${t.textSecondary};
  margin: 0;
  padding: 40px 24px;
  line-height: 1.65;
}
[data-docs-viewer] { max-width: calc(${PROSE_MEASURE_REM.toFixed(4)}rem + ${2 * DOC_COLUMN_GUTTER_PX}px); margin: 0 auto; }
[data-docs-viewer] h1 { font-size: 1.625rem; font-weight: 600; color: ${t.textPrimary}; margin-top: 0; margin-bottom: 24px; }
[data-docs-viewer] h2 { font-size: 1.125rem; font-weight: 600; color: ${t.textPrimary}; margin: 32px 0 12px; }
[data-docs-viewer] h3 { font-size: 0.9375rem; font-weight: 600; color: ${t.textPrimary}; margin: 20px 0 8px; }
[data-docs-viewer] p { font-size: 0.875rem; color: ${t.textSecondary}; margin: 12px 0; }
[data-docs-viewer] a { color: ${t.indigoAlphaStrong}; text-decoration: underline; }
[data-docs-viewer] ul, [data-docs-viewer] ol { padding-left: 24px; color: ${t.textSecondary}; }
[data-docs-viewer] code { background: ${t.indigoAlphaSurface}; padding: 2px 4px; border-radius: 3px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.78125rem; color: ${t.textPrimary}; }
[data-docs-viewer] pre { background: ${t.canvas}; border: 1px solid ${t.borderSoft}; padding: 12px; border-radius: 6px; overflow: auto; }
[data-docs-viewer] blockquote { border-left: 2px solid ${t.indigoAlphaBorder}; padding-left: 16px; color: ${t.textTertiary}; font-style: italic; margin: 16px 0; }
[data-docs-viewer] table { width: 100%; border-collapse: collapse; font-size: 0.8125rem; }
[data-docs-viewer] th, [data-docs-viewer] td { border-bottom: 1px solid ${t.borderSoft}; padding: 6px 10px; text-align: left; }
[data-docs-viewer] img { max-width: 100%; border-radius: 6px; }
button { display: none; }
</style>
</head>
<body>
${htmlBody}
</body>
</html>`;
}
