import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { TEXT_SIZES, useTextSize, writeTextSize } from '@/shared/lib/preferences/text-size';
import en from '../../../../messages/en.json';
import { SettingsRow } from './settings-primitives';
import { ArmedChip } from '@/shared/ui/controls/armed-chip';

const push = vi.fn();
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push }) };
});

afterEach(() => {
  push.mockReset();
  vi.useRealTimers();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-text-size');
});

function TextSizeRow() {
  const value = useTextSize();
  return (
    <IntlProvider locale="en" messages={en}>
      <SettingsRow
        settingId="type-size"
        label="Text size"
        control={
          <SegmentedControl
            ariaLabel="Text size"
            value={value}
            onChange={writeTextSize}
            options={TEXT_SIZES.map((size) => ({ value: size, label: size, testId: `size-${size}` }))}
          />
        }
      />
    </IntlProvider>
  );
}

describe('settings primitives', () => {
  it('armed chip confirms only on the second press and disarms after a pause', async () => {
    vi.useFakeTimers();
    const onConfirm = vi.fn();
    render(<ArmedChip label="Forget" armedLabel="Press again" onConfirm={onConfirm} testId="chip" />);
    const chip = screen.getByTestId('chip');
    fireEvent.click(chip);
    expect(chip).toHaveTextContent('Press again');
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(chip).toHaveTextContent('Forget');
    fireEvent.click(chip);
    fireEvent.click(chip);
    expect(onConfirm, 'a double-click must not confirm').not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.click(chip);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(chip).toHaveTextContent('Forget');
  });

  it('a changed row shows the mark and a labelled reset that restores the default and keeps focus in the row', () => {
    const { container } = render(<TextSizeRow />);
    fireEvent.click(screen.getByTestId('size-larger'));
    expect(container.querySelector('[data-setting-changed]')).toHaveTextContent('Changed');
    const reset = screen.getByRole('button', { name: 'Reset Text size to its default' });
    expect(
      reset.className.split(/\s+/).filter((name) => !name.startsWith('focus-visible:')),
      'the reset is achromatic',
    ).not.toContainEqual(expect.stringMatching(/indigo/));
    fireEvent.click(reset);
    expect(window.localStorage.getItem('atlas.appearance.text-size')).toBe('default');
    expect(document.documentElement.hasAttribute('data-text-size')).toBe(false);
    expect(container.querySelector('[data-setting-changed]')).toBeNull();
    expect(screen.queryByTestId('app-settings-reset-type-size')).toBeNull();
    expect(screen.getByTestId('size-default')).toHaveFocus();
  });
});
