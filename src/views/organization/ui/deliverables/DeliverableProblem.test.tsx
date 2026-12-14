import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import ja from '../../../../../messages/ja.json';
import ko from '../../../../../messages/ko.json';
import zh from '../../../../../messages/zh.json';
import fieldNote from '../../../../../src-tauri/crates/organization-documents/tests/fixtures/deliverable-2026-11-22-field-note.json';
import type { Deliverable } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { DeliverableProblem } from './DeliverableDocument';

const broken = fieldNote as unknown as Deliverable;

const reasonIn = (locale: string, messages: typeof en, deliverable: Deliverable) => {
  const view = render(
    <IntlProvider locale={locale} messages={messages}>
      <DeliverableProblem deliverable={deliverable} actions={null} />
    </IntlProvider>,
  );
  const words = screen.getByTestId('deliverable-problem-reason').textContent ?? '';
  view.unmount();
  return words;
};

describe('a deliverable whose shape is wrong', () => {
  it.each([['en', en], ['ko', ko], ['ja', ja], ['zh', zh]] as const)('says in %s how many sections its kind has and how many it holds, by the name the list uses', (locale, messages) => {
    const words = reasonIn(locale, messages as typeof en, broken);
    expect(words).toContain(messages.organization.deliverables.kinds['field-note'].name);
    expect(words).toMatch(/5.*4/);
    expect(words).not.toContain(broken.problem!.detail);
  });

  it('names the keys the shape does not have', () => {
    expect(reasonIn('ko', ko as unknown as typeof en, { ...broken, problem: { code: 'unknownKeys', values: ['author, kind'], detail: '' } })).toContain('author, kind');
  });

  it('says a file it cannot read alone, without judging its shape', () => {
    const words = reasonIn('ko', ko as unknown as typeof en, { ...broken, problem: { code: 'unreadable', values: [], detail: 'not UTF-8' } });
    expect(words).toBe(ko.organization.deliverables.problemReasons.unreadable);
  });
});
