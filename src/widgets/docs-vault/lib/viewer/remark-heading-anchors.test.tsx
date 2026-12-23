import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import { describe, expect, it } from 'vitest';
import { noteDetailOf } from '@/tests/helpers/ontology-through-rust';
import { remarkHeadingAnchors, remarkWithoutTitle } from './remark-heading-anchors';

const BODY = ['## Setup', '## Setup', '## 検索', '## Café', '## Use `pnpm` — **fast**'].join('\n\n');

function renderedIds(markdown: string): string[] {
  const html = renderToStaticMarkup(<ReactMarkdown remarkPlugins={[remarkHeadingAnchors]}>{markdown}</ReactMarkdown>);
  return [...html.matchAll(/<h2 id="([^"]*)"/g)].map((match) => decodeURIComponent(match[1]!));
}

describe('remarkHeadingAnchors', () => {
  it('gives every heading the id its outline entry links to, repeats and every script included', async () => {
    const outline = (await noteDetailOf(BODY)).headings.map((heading) => heading.slug);
    expect(outline).toEqual(['setup', 'setup-1', '検索', 'café', 'use-pnpm-fast']);
    expect(renderedIds(BODY)).toEqual(outline);
  });

  it('adds the GitHub-rule id only where it differs, as an empty span', () => {
    const html = renderToStaticMarkup(
      <ReactMarkdown remarkPlugins={[remarkHeadingAnchors]}>{'## The library — three kinds'}</ReactMarkdown>,
    );
    expect(html).toBe(
      '<h2 id="the-library-three-kinds"><span id="the-library--three-kinds" aria-hidden="true"></span>The library — three kinds</h2>',
    );
  });

  it('leaves the first top-level heading to the page, and keeps the ids the others had beside it', () => {
    const html = renderToStaticMarkup(
      <ReactMarkdown remarkPlugins={[remarkHeadingAnchors, remarkWithoutTitle]}>{'Before\n\n# Setup\n\n## Setup\n\n# Again'}</ReactMarkdown>,
    );
    expect(html).toBe('<p>Before</p>\n<h2 id="setup-1">Setup</h2>\n<h1 id="again">Again</h1>');
  });
});
