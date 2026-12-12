import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAP_CATALOG } from '../../model/catalog/map';
import { MapPane } from './MapPane';

vi.mock('use-intl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('use-intl')>()),
  useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}`,
}));
vi.mock('../pane-settings/appearance-pickers', () => ({
  CanvasBackgroundPicker: ({ settingId }: { settingId?: string }) => (
    <div data-testid="app-settings-canvas-background" data-setting-id={settingId} />
  ),
}));

beforeEach(() => window.localStorage.clear());

describe('MapPane', () => {
  // Hex relief has a row only while Hex is the view, so the catalog is read as Hex sees it.
  it('anchors every map catalog entry when INDEX controls are injected and Hex is the view', () => {
    window.localStorage.setItem('atlas.appearance.hex-board', 'on');
    const { container } = render(
      <MapPane screenControls={{ indexCollapsed: false, onIndexCollapsedChange: vi.fn() }} />,
    );
    const anchored = [...container.querySelectorAll('[data-setting-id]')].map((element) => element.getAttribute('data-setting-id'));
    expect(anchored).toEqual(MAP_CATALOG.map((entry) => entry.id));
  });

  it('leaves INDEX default out when no screen controls are given', () => {
    const { container } = render(<MapPane />);
    expect(container.querySelector('[data-setting-id="index-default"]')).toBeNull();
    expect(screen.getByTestId('app-settings-map-drag-speed-1')).toBeInTheDocument();
  });

  it('passes the INDEX choice back to the screen that owns it', () => {
    const onIndexCollapsedChange = vi.fn();
    render(<MapPane screenControls={{ indexCollapsed: false, onIndexCollapsedChange }} />);
    const collapsed = [...screen.getByTestId('app-settings-index-default').querySelectorAll('[role="radio"]')].find(
      (option) => option.textContent === 'nav.settingsMenu.indexDefaultCollapsed',
    );
    fireEvent.click(collapsed!);
    expect(onIndexCollapsedChange).toHaveBeenCalledWith(true);
  });
});
