import { act, render, renderHook, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ available: true, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.available, invoke: native.invoke }));

import messages from '@/messages/en.json';
import { ToastProvider } from '@/shared/ui';
import { useSaveTextFile } from './use-save-text-file';

const report = { fileName: 'report.md', text: '# Report\n' };

async function save() {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <IntlProvider locale="en" messages={messages}>{children}</IntlProvider>
  );
  render(<ToastProvider>{null}</ToastProvider>, { wrapper });
  const { result } = renderHook(() => useSaveTextFile(), { wrapper });
  await act(() => result.current(report));
}

beforeEach(() => {
  native.available = true;
  native.invoke.mockReset();
});

describe('saving a file', () => {
  it('hands the text to the app with a name to offer, and says the name it was saved under', async () => {
    native.invoke.mockResolvedValue('my report.md');
    await save();
    expect(native.invoke).toHaveBeenCalledWith('save_text_file', { dialogTitle: 'Save the file', ...report });
    expect(await screen.findByText('Saved: my report.md')).toBeVisible();
  });

  it('says nothing when the person closed the panel', async () => {
    native.invoke.mockResolvedValue(null);
    await save();
    expect(document.querySelector('[data-sonner-toast]')).toBeNull();
  });

  it.each([['the app could not write it', true], ['there is no app to ask', false]])('says it was not saved when %s', async (_why, available) => {
    native.available = available;
    native.invoke.mockRejectedValue('save-file-failed: No space left on device');
    await save();
    expect(await screen.findByText(messages.saveTextFile.failed)).toBeVisible();
  });
});
