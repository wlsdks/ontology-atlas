import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { OverviewClaim } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { ClaimLine } from './ClaimLine';

const claimOn = (when: string) => ({ basis: 'written', by: null, when, quote: 'A refund above 300 needs approval.', source: 'sources/manual.md' }) as unknown as OverviewClaim;

describe('ClaimLine', () => {
  beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-15T09:00:00') }); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    ['2025-06-01', '18 months ago'],
    ['2023-12-01', '3 years ago'],
    ['2026-11-12', '1 month ago'],
  ])('tells the age of a claim from %s as %s', (when, age) => {
    render(
      <IntlProvider locale="en" messages={en}>
        <ClaimLine claim={claimOn(when)} documents={new Map()} titleOf={(slug) => slug} />
      </IntlProvider>,
    );
    expect(screen.getByTestId('organization-claim-when')).toHaveTextContent(`${when} · ${age}`);
  });
});
