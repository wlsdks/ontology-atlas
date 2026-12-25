import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TabBar } from './tab-bar';

const ITEMS = [
  { key: 'overview', label: '개요', count: 296 },
  { key: 'relations', label: '관계', count: 508 },
  { key: 'freshness', label: '신선도', count: '12주' },
];

function InteractiveTabBar({
  initialKey,
  onSelect,
}: {
  initialKey: string;
  onSelect: (key: string) => void;
}) {
  const [activeKey, setActiveKey] = useState(initialKey);
  return (
    <TabBar
      items={ITEMS}
      activeKey={activeKey}
      onSelect={(key) => {
        onSelect(key);
        setActiveKey(key);
      }}
      ariaLabel="탭"
    />
  );
}

describe('TabBar', () => {
  it('reports a press on the tab already shown as a reselect, never as a selection or an arrow move', () => {
    const onSelect = vi.fn();
    const onReselect = vi.fn();
    render(<TabBar items={ITEMS} activeKey="overview" onSelect={onSelect} onReselect={onReselect} ariaLabel="탭" />);
    const active = screen.getByRole('tab', { name: /개요/ });
    fireEvent.click(active);
    expect(onReselect).toHaveBeenCalledWith('overview');
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.keyDown(active, { key: 'Home' });
    expect(onReselect).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('tab', { name: /관계/ }));
    expect(onSelect).toHaveBeenCalledWith('relations');
    expect(onReselect).toHaveBeenCalledTimes(1);
  });

  it('cuts a long label in the toolbar row alone and says it whole on hover', () => {
    const items = [{ key: 'a', label: 'A job someone named at length', title: 'A job someone named at length' }];
    const show = (placement?: 'toolbar') => render(<TabBar items={items} activeKey="a" onSelect={() => {}} ariaLabel="tabs" placement={placement} />);
    show('toolbar');
    expect(screen.getByRole('tab')).toHaveAttribute('title', items[0]!.title);
    expect(screen.getByText(items[0]!.label)).toHaveClass('truncate');
    cleanup();
    show();
    expect(screen.getByText(items[0]!.label)).not.toHaveClass('truncate');
  });

  it('closes a tab by its cross or by Delete, without showing it, and no tab that cannot be closed', () => {
    const [onClose, onSelect] = [vi.fn(), vi.fn()];
    render(<TabBar items={[ITEMS[0]!, { ...ITEMS[1]!, close: { label: 'Close', onClose } }]} activeKey="overview" onSelect={onSelect} ariaLabel="탭" />);
    fireEvent.click(screen.getByTitle('Close'));
    fireEvent.keyDown(screen.getByRole('tab', { name: /관계/ }), { key: 'Delete' });
    fireEvent.keyDown(screen.getByRole('tab', { name: /개요/ }), { key: 'Delete' });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('keeps a pinned tab out of the scroll, with a line of its own', () => {
    const { container } = render(<TabBar items={[{ ...ITEMS[0]!, pinned: true }, ITEMS[1]!]} activeKey="overview" onSelect={() => {}} ariaLabel="탭" placement="toolbar" />);
    expect(screen.getByRole('tab', { name: /개요/ })).toHaveClass('sticky');
    expect(screen.getByRole('tab', { name: /관계/ })).not.toHaveClass('sticky');
    expect(container.querySelector('[data-selection-indicator]')).toBeNull();
  });

  it('renders every tab with its label and engraved count', () => {
    render(<TabBar items={ITEMS} activeKey="overview" onSelect={() => {}} ariaLabel="탭" />);
    expect(screen.getByRole('tab', { name: /개요/ })).toBeInTheDocument();
    expect(screen.getByText('508')).toBeInTheDocument();
    expect(screen.getByText('12주')).toBeInTheDocument();
  });

  it('marks the active tab and exposes one roving tab stop', () => {
    render(<TabBar items={ITEMS} activeKey="relations" onSelect={() => {}} ariaLabel="탭" />);
    const active = screen.getByRole('tab', { name: /관계/ });
    const inactive = screen.getByRole('tab', { name: /개요/ });
    expect(active).toHaveAttribute('aria-selected', 'true');
    expect(active).toHaveAttribute('tabindex', '0');
    expect(inactive).toHaveAttribute('aria-selected', 'false');
    expect(inactive).toHaveAttribute('tabindex', '-1');
  });

  it('keeps its first tab in the focus order when the view on show has no tab', () => {
    render(<TabBar items={ITEMS} activeKey="not-drawn" onSelect={() => {}} ariaLabel="탭" />);
    expect(screen.getAllByRole('tab').map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
    expect(screen.queryByRole('tab', { selected: true })).toBeNull();
  });

  it('drops its edge fade once the thumb has finished shrinking into a narrower strip', () => {
    render(<TabBar items={ITEMS} activeKey="overview" onSelect={() => {}} ariaLabel="탭" variant="segmented" />);
    const strip = screen.getByRole('tablist');
    let content = 120;
    Object.defineProperty(strip, 'clientWidth', { configurable: true, get: () => 100 });
    Object.defineProperty(strip, 'scrollWidth', { configurable: true, get: () => content });
    fireEvent.scroll(strip);
    expect(strip).toHaveAttribute('data-edge-overflow', 'right');
    content = 100;
    fireEvent.transitionEnd(strip);
    expect(strip).not.toHaveAttribute('data-edge-overflow');
  });

  it('keeps focus without navigating again when the active tab is clicked', () => {
    const onSelect = vi.fn();
    render(<TabBar items={ITEMS} activeKey="overview" onSelect={onSelect} ariaLabel="탭" />);
    const overview = screen.getByRole('tab', { name: /개요/ });

    fireEvent.click(overview);

    expect(overview).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('a vertical tab list moves on Up and Down, ignores Left and Right, and marks the selection by surface', () => {
    function Vertical() {
      const [activeKey, setActiveKey] = useState('overview');
      return (
        <TabBar
          items={ITEMS}
          activeKey={activeKey}
          onSelect={setActiveKey}
          ariaLabel="탭"
          orientation="vertical"
        />
      );
    }
    render(<Vertical />);
    const list = screen.getByRole('tablist');
    expect(list).toHaveAttribute('aria-orientation', 'vertical');
    // A column of names is not a sideways strip, so the overflow audit must not exempt it.
    expect(list).not.toHaveAttribute('data-scroll-x');

    const overview = screen.getByRole('tab', { name: /개요/ });
    const relations = screen.getByRole('tab', { name: /관계/ });
    const freshness = screen.getByRole('tab', { name: /신선도/ });
    overview.focus();
    fireEvent.keyDown(overview, { key: 'ArrowRight' });
    expect(overview).toHaveFocus();
    fireEvent.keyDown(overview, { key: 'ArrowDown' });
    expect(relations).toHaveFocus();
    expect(relations).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(relations, { key: 'ArrowUp' });
    fireEvent.keyDown(overview, { key: 'ArrowUp' });
    expect(freshness).toHaveFocus();

    // The rail's active tile, not an edge stripe or an underline.
    const surface = list.querySelector('[data-selection-indicator]');
    expect(surface).toHaveAttribute('data-selection-indicator', 'surface-y');
    expect(surface?.className).toContain('bg-[color:var(--color-indigo-a14)]');
    expect(freshness.className).not.toMatch(/border-b-|border-l-/);
  });

  it('a reading-size vertical list sets its labels a step larger on touch-height rows', () => {
    render(
      <TabBar items={ITEMS} activeKey="overview" onSelect={() => {}} ariaLabel="탭" orientation="vertical" size="reading" />,
    );
    const tab = screen.getByRole('tab', { name: /개요/ });
    expect(tab.className).toContain('min-h-[var(--touch-target-min)]');
    expect(screen.getByText('개요').className).toContain('text-body-lg');
  });

  it('keeps the default size on a horizontal strip even when reading size is asked for', () => {
    render(<TabBar items={ITEMS} activeKey="overview" onSelect={() => {}} ariaLabel="탭" size="reading" />);
    expect(screen.getByText('개요').className).toContain('text-body ');
  });

  it('a toolbar strip fills the toolbar row with body-lg labels and underlines the label, not the padding', () => {
    render(<TabBar items={ITEMS} activeKey="relations" onSelect={() => {}} ariaLabel="탭" placement="toolbar" />);
    const tab = screen.getByRole('tab', { name: /관계/ });
    expect(tab.className).toContain('min-h-[calc(var(--page-toolbar-height)-1px)]');
    expect(screen.getByText('개요').className).toContain('text-body-lg');
    expect(tab.className).toContain('font-[var(--font-weight-strong)]');
    expect(screen.getByRole('tab', { name: /개요/ }).className).toContain('font-[var(--font-weight-emphasis)]');
    // The indicator measures the label's box, which stands the tab's full height inside its padding.
    expect(tab.hasAttribute('data-indicator-item')).toBe(false);
    expect(tab.querySelector('[data-indicator-item]')).toContainElement(screen.getByText('관계'));
  });

  it('keeps its stretched underline in its own stacking context, which bounds the layer WebKit gives it', () => {
    for (const placement of ['default', 'header', 'toolbar'] as const) {
      const { unmount } = render(
        <TabBar items={ITEMS} activeKey="relations" onSelect={() => {}} ariaLabel="탭" placement={placement} />,
      );
      expect(screen.getByRole('tablist')).toHaveClass('isolate');
      unmount();
    }
  });

  it('a segmented strip keeps the tab roles and slides one raised thumb, with no underline', () => {
    render(
      <TabBar items={ITEMS} activeKey="relations" onSelect={() => {}} ariaLabel="탭" variant="segmented" />,
    );
    const list = screen.getByRole('tablist');
    expect(list).toHaveAttribute('aria-orientation', 'horizontal');
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    const thumb = list.querySelector('[data-selection-indicator]');
    expect(thumb).toHaveAttribute('data-selection-indicator', 'surface-x');
    expect(screen.getByRole('tab', { name: /관계/ }).className).not.toMatch(/border-b-/);
  });

  it('moves focus and activates tabs with horizontal arrow keys, wrapping at both ends', () => {
    const onSelect = vi.fn();
    render(<InteractiveTabBar initialKey="overview" onSelect={onSelect} />);
    const overview = screen.getByRole('tab', { name: /개요/ });
    const relations = screen.getByRole('tab', { name: /관계/ });
    const freshness = screen.getByRole('tab', { name: /신선도/ });

    overview.focus();
    fireEvent.keyDown(overview, { key: 'ArrowRight' });
    expect(relations).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith('relations');

    fireEvent.keyDown(relations, { key: 'ArrowLeft' });
    expect(overview).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith('overview');

    fireEvent.keyDown(overview, { key: 'ArrowLeft' });
    expect(freshness).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith('freshness');
  });

  it('restores focus to the activated tab after the activeKey commit', () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <>
        <button type="button">바깥 포커스</button>
        <TabBar items={ITEMS} activeKey="overview" onSelect={onSelect} ariaLabel="탭" />
      </>,
    );
    const overview = screen.getByRole('tab', { name: /개요/ });
    const relations = screen.getByRole('tab', { name: /관계/ });

    overview.focus();
    fireEvent.keyDown(overview, { key: 'ArrowRight' });
    screen.getByRole('button', { name: '바깥 포커스' }).focus();

    rerender(
      <>
        <button type="button">바깥 포커스</button>
        <TabBar items={ITEMS} activeKey="relations" onSelect={onSelect} ariaLabel="탭" />
      </>,
    );

    expect(relations).toHaveAttribute('aria-selected', 'true');
    expect(relations).toHaveAttribute('tabindex', '0');
    expect(overview).toHaveAttribute('tabindex', '-1');
    expect(relations).toHaveFocus();
  });

  it('moves focus and activates the first or last tab with Home and End', () => {
    const onSelect = vi.fn();
    render(<TabBar items={ITEMS} activeKey="relations" onSelect={onSelect} ariaLabel="탭" />);
    const overview = screen.getByRole('tab', { name: /개요/ });
    const relations = screen.getByRole('tab', { name: /관계/ });
    const freshness = screen.getByRole('tab', { name: /신선도/ });

    relations.focus();
    fireEvent.keyDown(relations, { key: 'End' });
    expect(freshness).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith('freshness');

    fireEvent.keyDown(freshness, { key: 'Home' });
    expect(overview).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith('overview');
  });

  it('titles a badge with what it counts and leaves badgeless tabs untitled', () => {
    render(
      <TabBar
        items={[
          { key: 'overview', label: '개요', count: 296, countTitle: '개념 수' },
          { key: 'freshness', label: '신선도', countTitle: '붙으면 안 되는 설명' },
        ]}
        activeKey="overview"
        onSelect={() => {}}
        ariaLabel="탭"
      />,
    );

    expect(screen.getByRole('tab', { name: /개요/ })).toHaveAttribute('title', '개념 수');
    // Without a count, a tooltip would promise a badge that is not there.
    expect(screen.getByRole('tab', { name: /신선도/ })).not.toHaveAttribute('title');
  });

  /*
   * The label and count spans would otherwise concatenate into one word (`Connectors0`) that
   * someone hunting for "Connectors" cannot find.
   */
  it('names a badged tab as label, comma, number', () => {
    render(
      <TabBar
        items={[{ key: 'connectors', label: 'Connectors', count: 2, countTitle: '켜 둔 개수' }]}
        activeKey="connectors"
        onSelect={() => {}}
        ariaLabel="탭"
      />,
    );

    const tab = screen.getByRole('tab', { name: 'Connectors, 2' });
    expect(tab).toBeInTheDocument();
    expect(
      screen.queryByRole('tab', { name: 'Connectors2' }),
      'the label and number read as one word',
    ).toBeNull();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('keeps the plain label as the name when there is no badge', () => {
    render(
      <TabBar
        items={[{ key: 'share', label: 'Share this folder' }]}
        activeKey="share"
        onSelect={() => {}}
        ariaLabel="탭"
      />,
    );

    const tab = screen.getByRole('tab', { name: 'Share this folder' });
    expect(tab).not.toHaveAttribute('aria-label');
  });
});
