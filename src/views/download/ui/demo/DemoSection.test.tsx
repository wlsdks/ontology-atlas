import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../messages/en.json';
import { setMotionPaused } from '@/shared/motion/motion-pause';
import { DemoSection } from './DemoSection';

const LABELS = { pause: 'Pause motion', play: 'Play motion' };

function stubReducedMotion(reduced: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduced && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  );
}

const renderSection = () =>
  render(
    <IntlProvider locale="en" messages={messages}>
      <DemoSection motionLabels={LABELS} />
    </IntlProvider>,
  );

beforeEach(() => {
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn(async () => undefined) });
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() });
});

afterEach(() => {
  setMotionPaused(false);
  vi.unstubAllGlobals();
});

describe('DemoSection', () => {
  it('offers the page pause beside the looping take, so stopping it needs no trip to the footer', () => {
    stubReducedMotion(false);
    renderSection();
    const toggle = within(screen.getByTestId('gateway-demo-section')).getByTestId('gateway-demo-motion-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggle).toHaveTextContent(LABELS.play);
  });

  it('offers no pause under reduced motion, where the take does not loop', () => {
    stubReducedMotion(true);
    renderSection();
    expect(screen.queryByTestId('gateway-demo-motion-toggle')).toBeNull();
  });
});
