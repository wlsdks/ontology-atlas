import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { TEXT_SIZES, useTextSize, writeTextSize } from '@/shared/lib/preferences/text-size';
import en from '../../../../messages/en.json';
import {
  Choice,
  SettingsDoorRow,
  SettingsRow,
  Slider,
  ArmedChip,
  markLandedRow,
  SETTING_LANDED_ATTRIBUTE,
} from './settings-primitives';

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
  it('anchors every row kind by its setting id', () => {
    const { container } = render(
      <>
        <SettingsRow label="Row" control={null} settingId="screen-guides" />
        <Slider
          label="Speed"
          value={1}
          range={{ min: 0, max: 2, step: 1 }}
          format={String}
          onChange={() => {}}
          testId="slider"
          settingId="pan-zoom-speed"
        />
        <Choice
          label="Mode"
          value="a"
          options={[{ value: 'a', label: 'A' }]}
          onChange={() => {}}
          testId="choice"
          settingId="view-mode"
        />
        <SettingsDoorRow settingId="door-models" label="Models" address={{ to: "/$locale/agents/" }} onLeave={() => {}} />
      </>,
    );
    const ids = [...container.querySelectorAll('[data-setting-id]')].map((element) =>
      element.getAttribute('data-setting-id'),
    );
    expect(ids).toEqual(['screen-guides', 'pan-zoom-speed', 'view-mode', 'door-models']);
  });

  it('door row leaves the sheet before navigating, and is never indigo', () => {
    const order: string[] = [];
    push.mockImplementation(() => order.push('push'));
    render(
      <SettingsDoorRow
        settingId="door-mcp"
        label="MCP"
        caption="2 connected"
        address={{ to: '/$locale/agents/' }}
        onLeave={() => order.push('leave')}
        testId="door"
      />,
    );
    const door = screen.getByTestId('door');
    expect(door.className.split(/\s+/).filter((c) => !c.startsWith('focus-visible:'))).not.toContainEqual(
      expect.stringMatching(/indigo/),
    );
    expect(door).toHaveTextContent('2 connected');
    fireEvent.click(door);
    expect(order).toEqual(['leave', 'push']);
    expect(push.mock.calls[0]?.[0]).toBe('/agents/?focus=main');
  });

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

  it('a row at its default shows no changed mark and no reset', () => {
    const { container } = render(<TextSizeRow />);
    expect(container.querySelector('[data-setting-changed]')).toBeNull();
    expect(screen.queryByTestId('app-settings-reset-type-size')).toBeNull();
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

  it('a landed row carries its mark for the hold and drops it after', () => {
    vi.useFakeTimers();
    const row = document.createElement('div');
    document.body.append(row);
    markLandedRow(row, true);
    expect(row.hasAttribute(SETTING_LANDED_ATTRIBUTE)).toBe(true);
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(row.hasAttribute(SETTING_LANDED_ATTRIBUTE)).toBe(false);
    const clear = markLandedRow(row, false);
    clear();
    expect(row.hasAttribute(SETTING_LANDED_ATTRIBUTE), 'a cleanup ends the mark at once').toBe(false);
    row.remove();
  });
});
