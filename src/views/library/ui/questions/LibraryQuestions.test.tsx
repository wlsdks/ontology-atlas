import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { IntlProvider } from 'use-intl';
import en from '../../../../../messages/en.json';
import { useTranslations } from 'use-intl';
import type { AnswerReview } from '@/shared/lib/open-vault/library-protocol';
import type { AnswerRewrite } from '../../lib/questions/answer-rewrites';
import { LibraryQuestions } from './LibraryQuestions';

const ASKS: AnswerReview = { slug: 'wiki/answers/one', changed: ['sources/policy.md'], missing: [], pages: [], arrived: [] };
const DRAFT = { phase: 'ready' } as AnswerRewrite;

function Fixture({ onOpen }: { onOpen: (slug: string) => void }) {
  const t = useTranslations('library');
  const answers = [
    ...['one', 'two'].map((name) => ({ slug: `wiki/answers/${name}`, title: `Which policy? (${name})`, alternatives: 2, frontmatter: { answer_thread: 'wiki/answers/base', answer_previous: 'wiki/answers/base', sources: ['sources/policy.md'], answer_source_observations: { 'sources/policy.md': 'a'.repeat(64) } } })),
  ];
  return <LibraryQuestions answers={answers} reviews={new Map([['wiki/answers/one', ASKS], ['wiki/answers/two', ASKS]])} rewrites={new Map([['wiki/answers/two', DRAFT]])} onOpen={onOpen} onAsk={null} askBlockedReason={null} t={t} />;
}

describe('the retained question entrance', () => {
  it('keeps alternative heads reachable and says what waits on each: a new answer before what moved', () => {
    const onOpen = vi.fn();
    render(<IntlProvider locale="en" messages={en}><Fixture onOpen={onOpen} /></IntlProvider>);
    expect(screen.getAllByText('2 alternative revisions')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Which policy? (two)' })).toHaveAccessibleDescription('New answer ready 2 alternative revisions');
    expect(screen.getByRole('button', { name: 'Which policy? (one)' })).toHaveAccessibleDescription('A source changed since this answer 2 alternative revisions');
    fireEvent.click(screen.getByRole('button', { name: 'Which policy? (two)' }));
    expect(onOpen).toHaveBeenCalledWith('wiki/answers/two');
  });

  it('hides its heading from sight when the host already names it, and keeps it for the accessibility tree', () => {
    render(
      <IntlProvider locale="en" messages={en}>
        <LibraryQuestions answers={[]} reviews={new Map()} rewrites={new Map()} onOpen={() => {}} onAsk={null} askBlockedReason={null} headingHidden t={((key: string) => key) as never} />
      </IntlProvider>,
    );
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.className).toContain('sr-only');
    expect(screen.getByTestId('library-questions')).toHaveAttribute('aria-labelledby', heading.id);
  });
});
