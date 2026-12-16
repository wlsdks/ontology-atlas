import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { FolderCrumbContext } from './folder-crumb';
import { PageHeaderBar } from './page-header-bar';

const bar = () => document.querySelector<HTMLElement>('[data-page-header-bar]')!;
const row = () => document.querySelector<HTMLElement>('[data-page-header-row]')!;

describe('PageHeaderBar', () => {
  it('holds the title in one title-bar-high row that moves the window, the actions beside it', () => {
    render(<PageHeaderBar frame="page" title="Agents" actions={<button type="button">New</button>} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Agents' })).toBeInTheDocument();
    expect(bar().className).toContain('h-[var(--app-title-bar-height)]');
    expect(bar().className).toContain('border-b');
    // `deep`: a press on the bar's background or text drags; a press on a control does not.
    expect(bar().getAttribute('data-tauri-drag-region')).toBe('deep');
    expect(bar()).toContainElement(screen.getByRole('button', { name: 'New' }));
    expect(document.querySelector('[data-page-toolbar]')).toBeNull();
  });

  it('moves the views and the actions to a toolbar row under the title bar', () => {
    render(
      <PageHeaderBar
        frame="page"
        title="Agents"
        tabsTestId="tabs-slot"
        tabs={<div role="tablist" aria-label="Views" />}
        actions={<button type="button">New</button>}
      />,
    );
    const toolbar = document.querySelector<HTMLElement>('[data-page-toolbar]')!;
    expect(toolbar.className).toContain('h-[var(--page-toolbar-height)]');
    expect(toolbar.className).toContain('border-b');
    expect(bar()).not.toContainElement(screen.getByRole('tablist'));
    expect(screen.getByTestId('tabs-slot')).toContainElement(screen.getByRole('tablist'));
    expect(toolbar).toContainElement(screen.getByRole('button', { name: 'New' }));
    expect(screen.getByRole('button', { name: 'New' }).parentElement!.className).toContain('ml-auto');
    expect(screen.getByRole('heading', { level: 1, name: 'Agents' })).toBeVisible();
  });

  it('maps each frame to the body inset it shares', () => {
    const { rerender } = render(<PageHeaderBar frame="page" title="A" />);
    expect(row().className).toContain('var(--page-max)');
    rerender(<PageHeaderBar frame="harness" title="A" />);
    expect(row().className).toContain('100cqw');
  });

  it('reads as a breadcrumb: the folder the shell hands down, a separator, then the page', () => {
    render(
      <FolderCrumbContext.Provider value={(place) => <button type="button">{`folder at ${place}`}</button>}>
        <PageHeaderBar frame="page" title="Agents" />
      </FolderCrumbContext.Provider>,
    );
    const crumbs = document.querySelector('[data-page-header-crumbs]')!;
    expect(crumbs.textContent).toBe('folder at bar/Agents');
    expect(crumbs.className).toContain('items-baseline');
  });

  it('draws no crumb outside the shell, as on the website', () => {
    render(<PageHeaderBar frame="page" title="Agents" />);
    expect(document.querySelector('[data-page-header-crumbs]')!.textContent).toBe('Agents');
  });

  it('sets a meta fact on the title baseline right after the title, fading in', () => {
    render(<PageHeaderBar frame="page" title="Projects" meta={<span data-testid="count">3</span>} />);
    const meta = screen.getByTestId('count').parentElement!;
    expect(meta.previousElementSibling).toBe(screen.getByRole('heading', { level: 1, name: 'Projects' }));
    expect(meta.parentElement!.className).toContain('items-baseline');
    expect(meta.className).toContain('motion-swap-in');
  });
});
