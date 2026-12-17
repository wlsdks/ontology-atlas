import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';

import { GUIDE_PAGES } from '../model/guide-pages';
import { PROSE_COMPONENTS } from './GatewayDocPage';

/**
 * Guide bodies write internal links without a locale and the renderer attaches the reader's; the
 * destinations themselves are checked against the routes by `guide-inbody-links.contract.test.ts`.
 */
function hrefsOf(markdown: string, locale: string): string[] {
  const html = renderToStaticMarkup(
    <IntlProvider locale={locale} messages={{}}>
      <ReactMarkdown components={PROSE_COMPONENTS}>{markdown}</ReactMarkdown>
    </IntlProvider>,
  );
  return [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1]!);
}

const CHAPTER = GUIDE_PAGES[1]!.segment;

describe('guide body links', () => {
  it.each(['ko', 'en'])('carry the reader locale %s on a chapter link, with or without a trailing slash', (locale) => {
    expect(hrefsOf(`[a](/guide/${CHAPTER}) and [b](/guide/${CHAPTER}/)`, locale)).toEqual([
      `/${locale}/guide/${CHAPTER}`,
      `/${locale}/guide/${CHAPTER}`,
    ]);
  });

  it('keeps the reader locale on a root-absolute link that is not a chapter, so its 404 stays in that language', () => {
    expect(hrefsOf('[a](/download?from=guide)', 'ko')).toEqual(['/ko/download']);
  });

  it('leaves an external link as written', () => {
    expect(hrefsOf('[a](https://github.com/example/repo)', 'ko')).toEqual(['https://github.com/example/repo']);
  });
});
