import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { IntlProvider, useTranslations } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../../messages/ko.json';
import type { VaultDoc } from '@/entities/docs-vault';
import { renderInAppRouter } from '@/tests/helpers/app-router';

import { missedKinds } from '../../model/checks-path/repeated-fixes-kinds';
import { kindKey, MissedKinds } from './MissedKinds';

// The opened kind's own press reads the open vault; the list under test does not.
vi.mock('./MissedKindDetail', () => ({ MissedKindDetail: () => null }));
vi.mock('@/shared/lib/agent-chat/agent-runtimes', () => ({ detectAgentRuntimes: vi.fn().mockResolvedValue([]) }));

const NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const doc = (name: string, frontmatter: Record<string, unknown>) =>
  ({ path: `repeated-fixes/${name}.md`, slug: `repeated-fixes/${name}`, title: `Kind ${name}`, frontmatter }) as unknown as VaultDoc;
const PAGES = NAMES.map((name) => doc(name, { repeated_fixes_schema: 'repeated-fixes/v1', fixes: [] }));
const OVERVIEW = doc('overview', { repeated_fixes_schema: 'repeated-fixes-overview/v1', found_by: 'Codex', looks: ['2026-12-19'], order: NAMES });

function List({ docs }: { docs: readonly VaultDoc[] }) {
  const say = useTranslations('harness') as never;
  const kinds = missedKinds(docs);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(kindKey(kinds[0]!));
  const control = { openKey, focusKey, onToggle: (key: string) => { setFocusKey(key); setOpenKey(key); } };
  return <MissedKinds kinds={kinds} place={{ vaultRoot: '/work/atlas', repository: '/work', docs }} control={control} onFocusKey={setFocusKey} say={say} />;
}

const show = (docs: readonly VaultDoc[]) =>
  renderInAppRouter(
    <IntlProvider locale="ko" messages={koMessages} now={new Date(2026, 11, 29, 12)}>
      <List docs={docs} />
    </IntlProvider>,
    { address: '/ko/architecture/?view=checks' },
  );
const rows = () => screen.getAllByRole('button').filter((button) => button.dataset.optionKey);

describe('MissedKinds', () => {
  it('folds again even when the open kind stands past the fold', async () => {
    await show([...PAGES, OVERVIEW]);
    expect(rows()).toHaveLength(5);
    fireEvent.click(screen.getByTestId('checks-missed-toggle'));
    fireEvent.click(rows()[6]!);
    fireEvent.click(screen.getByTestId('checks-missed-toggle'));
    expect(rows()).toHaveLength(5);
    expect(rows()[0], 'Tab reaches the first row again').toHaveAttribute('tabindex', '0');
  });

  it('claims no order and no failure while the agent has not written its overview', async () => {
    await show(PAGES);
    const missed = screen.getByTestId('checks-missed');
    expect(missed).toHaveTextContent('더 있을 수 있어요');
    expect(missed).not.toHaveTextContent('심한 것부터');
    expect(missed).not.toHaveTextContent('끝내지 못');
  });
});
