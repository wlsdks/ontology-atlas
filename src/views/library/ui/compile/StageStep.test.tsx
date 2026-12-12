import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { IntlProvider, useTranslations } from 'use-intl';

import messages from '../../../../../messages/en.json';
import type { LibraryStepState } from '../../lib/compile/stage-steps';
import { StageStep } from './StageStep';

function Step({ state, lead }: { state: LibraryStepState; lead: boolean }) {
  const t = useTranslations('library');
  return <StageStep index={2} title="Compile" caption="caption" state={state} lead={lead} action={null} testId="step" t={t} />;
}

function step(state: LibraryStepState, lead: boolean) {
  render(<IntlProvider locale="en" messages={messages}><ol><Step state={state} lead={lead} /></ol></IntlProvider>);
  return screen.getByTestId('step');
}

afterEach(cleanup);

describe('the word a stage step prints', () => {
  it('prints `next` only on the lead step', () => {
    expect(step('next', true).querySelector('[data-testid="library-stage-state-next"]')).not.toBeNull();
  });

  it('prints `waiting` on a later step that is also next, and keeps its derived state', () => {
    const later = step('next', false);
    expect(later.getAttribute('data-step-state')).toBe('next');
    expect(later.querySelector('[data-testid="library-stage-state-waiting"]')).not.toBeNull();
    expect(later.querySelector('[data-testid="library-stage-state-next"]')).toBeNull();
  });

  it('prints a done step as done whether or not it leads', () => {
    expect(step('done', false).querySelector('[data-testid="library-stage-state-done"]')).not.toBeNull();
  });
});
