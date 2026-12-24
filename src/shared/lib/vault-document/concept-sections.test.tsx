import { renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import ReactMarkdown from 'react-markdown';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en/conceptSections.json';
import ko from '../../../../messages/ko/conceptSections.json';
import { remarkSectionHeadings, type SectionHeading } from './concept-sections';
import { useSectionHeading } from './use-section-heading';

const KOREAN_BODY = '# \uD658\uBD88\n\n## Includes\n\n- \uB3C8\uC744 \uB3CC\uB824\uC8FC\uB294 \uC77C\n\n## Rollout\n\n### Includes\n';
const ENGLISH_BODY = '# Refund\n\n## Includes\n\n- Giving money back\n';

function headingFor(locale: 'en' | 'ko', body: string): SectionHeading {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <IntlProvider locale={locale} messages={{ conceptSections: locale === 'ko' ? ko : en }}>{children}</IntlProvider>
  );
  return renderHook(() => useSectionHeading(body), { wrapper }).result.current;
}

const drawn = (locale: 'en' | 'ko', body: string) =>
  renderToStaticMarkup(<ReactMarkdown remarkPlugins={[() => remarkSectionHeadings(headingFor(locale, body))]}>{body}</ReactMarkdown>);

describe('our own section headings in a concept document', () => {
  it('stand in the language the document is written in', () => {
    const html = drawn('ko', KOREAN_BODY);
    expect(html).toContain(`<h2>${ko.includes}</h2>`);
    expect(html).toContain('<h2>Rollout</h2>');
    expect(html).toContain('<h3>Includes</h3>');
  });

  it('stay as written over a text in another language, whichever language the app speaks', () => {
    expect(drawn('ko', ENGLISH_BODY)).toContain('<h2>Includes</h2>');
    expect(drawn('en', KOREAN_BODY)).toContain('<h2>Includes</h2>');
  });
});
