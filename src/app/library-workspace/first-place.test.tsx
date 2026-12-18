import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

type Manifest = { docs: { slug: string }[]; sources: { path: string }[] };

const vault = vi.hoisted(() => ({
  current: { status: 'loaded', handle: null, partialTotal: 0, manifest: null as Manifest | null },
}));

vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key, useFormatter: () => ({ number: String }) }));
vi.mock('@/views/docs-vault', () => ({ DocsVaultPage: () => null }));
vi.mock('@/views/library', () => ({
  LibraryConstellations: () => null,
  LibraryPage: ({ segment }: { segment: string }) => <div data-testid="library-place" data-segment={segment} />,
}));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => vault.current }));
// Every document in this test's manifests is a wiki page.
vi.mock('@/entities/docs-vault', () => ({ countWikiPages: (docs: unknown[]) => docs.length }));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { navigateRecorder } = await import('@/tests/helpers/navigate-recorder');
  return { ...(await importOriginal<typeof import('@tanstack/react-router')>()), useNavigate: () => navigateRecorder({ push: vi.fn(), replace: vi.fn() }) };
});
vi.mock('@/shared/lib/vault-folder/select-open-vault-handle', () => ({ selectOpenVaultHandle: () => null }));
vi.mock('@/shared/ui', () => ({
  PageHeaderBar: ({ tabs, actions }: { tabs: React.ReactNode; actions: React.ReactNode }) => <div>{tabs}{actions}</div>,
  TabBar: () => <div role="tablist" />,
  RouteLoadingFallback: () => null,
}));
const fadeIn = vi.hoisted(() => vi.fn());
vi.mock('./panel-arrival', () => ({ fadeIn, prefersReducedMotion: () => false }));

const { LibraryWorkspace } = await import('./index');

const manifest = (wikiPages: number): Manifest => ({
  sources: [{ path: 'sources/plan.md' }],
  docs: Array.from({ length: wikiPages }, (_, index) => ({ slug: `wiki/page-${index}` })),
});

describe('the Wiki place a folder first opens on', () => {
  afterEach(() => window.localStorage.clear());

  it('stays on Sources when the first compile writes page 1 and no place was ever picked', () => {
    vault.current = { ...vault.current, manifest: manifest(0) };
    const { rerender } = render(<LibraryWorkspace search={{}} />);
    expect(screen.getByTestId('library-place')).toHaveAttribute('data-segment', 'sources');

    vault.current = { ...vault.current, manifest: manifest(1) };
    rerender(<LibraryWorkspace search={{}} />);
    expect(screen.getByTestId('library-place')).toHaveAttribute('data-segment', 'sources');
  });
});

describe('switching between Wiki and Sources', () => {
  it('never fades the whole pane, which costs the WebView three more screen buffers', () => {
    vault.current = { ...vault.current, manifest: manifest(1) };
    const { rerender } = render(<LibraryWorkspace search={{ tab: 'wiki' }} />);
    fadeIn.mockClear();
    rerender(<LibraryWorkspace search={{ tab: 'sources' }} />);
    expect(screen.getByTestId('library-place')).toHaveAttribute('data-segment', 'sources');
    rerender(<LibraryWorkspace search={{ tab: 'wiki' }} />);
    expect(fadeIn).not.toHaveBeenCalled();
  });
});
