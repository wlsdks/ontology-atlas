import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ clear: vi.fn() }));
vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/shared/lib/git/tauri-change-briefing', () => ({ gitBriefingClearSavedPulls: native.clear }));
import { SavedPullCopies } from './SavedPullCopies';

it('says a failed delete failed and does not report the copies as cleared', async () => {
  native.clear.mockRejectedValue(new Error('denied'));
  const onCleared = vi.fn();
  render(<SavedPullCopies onCleared={onCleared} />);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'prClearSaved' })); });
  expect(screen.getByRole('status').textContent).toBe('prClearFailed');
  expect(onCleared).not.toHaveBeenCalled();
});
