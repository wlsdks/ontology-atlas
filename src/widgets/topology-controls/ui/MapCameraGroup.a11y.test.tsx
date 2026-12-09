import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import koMessages from '../../../../messages/ko.json';
import { TooltipProvider } from '@/shared/ui';
import { MapCameraGroup } from './MapCameraGroup';

function render(ui: React.ReactElement) {
  return rtlRender(
    <IntlProvider locale="ko" messages={koMessages}>
      <TooltipProvider>{ui}</TooltipProvider>
    </IntlProvider>,
  );
}

describe('MapCameraGroup', () => {
  it('names Fit and Shortcuts with their words and runs each one', () => {
    const onFitView = vi.fn();
    const onOpenShortcuts = vi.fn();
    render(<MapCameraGroup onFitView={onFitView} onOpenShortcuts={onOpenShortcuts} />);

    fireEvent.click(screen.getByRole('button', { name: '전체 맞추기' }));
    fireEvent.click(screen.getByRole('button', { name: '단축키' }));
    expect(onFitView).toHaveBeenCalledTimes(1);
    expect(onOpenShortcuts).toHaveBeenCalledTimes(1);
  });

  it('teaches the keys the map already answers to', () => {
    render(<MapCameraGroup onFitView={() => {}} onOpenShortcuts={() => {}} />);
    expect(screen.getByTestId('topology-fit-control').querySelector('[data-chip-kbd]')).toHaveTextContent('0');
    expect(screen.getByTestId('topology-shortcuts-help-button').querySelector('[data-chip-kbd]')).toHaveTextContent('?');
  });

  it('is one named chrome group with a focus ring on each segment', () => {
    render(<MapCameraGroup onFitView={() => {}} onOpenShortcuts={() => {}} />);
    expect(screen.getByRole('group', { name: '화면 맞춤' })).toHaveAttribute('data-chrome-group', 'camera-help');
    expect(screen.getByTestId('topology-fit-control').className).toMatch(/focus-visible:ring-2/);
  });

  it('keeps the shortcuts segment off phones unless the map has room for it there', () => {
    const { rerender } = render(<MapCameraGroup onFitView={() => {}} onOpenShortcuts={() => {}} />);
    expect(screen.getByTestId('topology-shortcuts-help-button')).toHaveClass('max-md:hidden');
    rerender(
      <IntlProvider locale="ko" messages={koMessages}>
        <TooltipProvider>
          <MapCameraGroup onFitView={() => {}} onOpenShortcuts={() => {}} shortcutsOnPhone />
        </TooltipProvider>
      </IntlProvider>,
    );
    expect(screen.getByTestId('topology-shortcuts-help-button')).not.toHaveClass('max-md:hidden');
  });
});
