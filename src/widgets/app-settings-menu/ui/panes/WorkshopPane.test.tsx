import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkshopPane } from './WorkshopPane';

const mocks = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock('use-intl', () => ({
  useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}`,
}));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { navigateRecorder } = await import('@/tests/helpers/navigate-recorder');
  return { ...(await importOriginal<typeof import('@tanstack/react-router')>()), useNavigate: () => navigateRecorder({ push: mocks.push }) };
});

beforeEach(() => mocks.push.mockReset());

describe('WorkshopPane', () => {
  it('leads with a door to the Workshop that names its key, above the arrangement', () => {
    const { container } = render(<WorkshopPane onClose={vi.fn()} />);
    const ids = [...container.querySelectorAll('[data-setting-id]')].map((element) => element.getAttribute('data-setting-id'));
    expect(ids[0]).toBe('workshop-open');
    const door = screen.getByTestId('app-settings-workshop-open');
    expect(door).toHaveTextContent('settingsGathered.workshop.openLabel');
    expect(door).toHaveTextContent('settingsGathered.workshop.openCaption');
  });

  it('closes the sheet, then opens the Workshop', () => {
    const onClose = vi.fn();
    render(<WorkshopPane onClose={onClose} />);
    fireEvent.click(screen.getByTestId('app-settings-workshop-open'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mocks.push.mock.calls[0]?.[0]).toContain('/work-status/');
  });
});
