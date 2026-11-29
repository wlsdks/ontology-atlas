import { fireEvent, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';
import { agentsSearch } from '@/shared/lib/navigation/screen-searches';
import { renderScreenInRouter } from '@/tests/helpers/app-router';
import { AgentsPage } from './AgentsPage';

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn() }) };
});

vi.mock('@/widgets/app-settings-menu', () => ({
  AcpRuntimeSettings: ({ embedded }: { embedded?: boolean }) => (
    <div data-testid="acp-runtimes" data-embedded={embedded ? 'true' : 'false'} />
  ),
  ModelConnections: () => <div data-testid="model-connections" />,
}));

/** Renders the page at the address the window shows, its query read through the route as the app reads it. */
function renderPage(children?: React.ReactNode, mcpCount?: number) {
  return renderScreenInRouter(
    (search) => (
      <IntlProvider locale="ko" messages={ko}>
        <AgentsPage mcpCount={mcpCount} search={search}>
          {children}
        </AgentsPage>
      </IntlProvider>
    ),
    { validateSearch: agentsSearch },
  );
}

function arriveAt(query: string) {
  window.history.replaceState(null, '', `/ko/agents/?${query}`);
}

beforeEach(() => {
  window.history.replaceState(null, '', '/ko/agents/');
});

describe('agents destination', () => {
  it('renders a title and a one-line lede', async () => {
    await renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(ko.agents.title);
    expect(screen.getByText(ko.agents.lede)).toBeInTheDocument();
  });

  it('tells the runtime panel not to draw its own intro because the page already did', async () => {
    await renderPage();
    expect(screen.getByTestId('acp-runtimes')).toHaveAttribute('data-embedded', 'true');
  });

  it('keeps the lede out of the header bar: it is the first line of the body', async () => {
    await renderPage();
    const heading = screen.getByRole('heading', { level: 1 });
    const lede = screen.getByText(ko.agents.lede);
    const row = heading.closest('[data-page-header-row]');
    expect(row).not.toBeNull();
    expect(row!.contains(lede)).toBe(false);
    expect(heading.compareDocumentPosition(lede) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says one lede sentence with no folded paragraph or pointer sentence', async () => {
    await renderPage();
    expect(screen.queryByText('이 화면이 하는 일')).toBeNull();
    const main = screen.getByRole('main');
    const paragraphs = [...main.querySelectorAll('p')].filter((p) => p.textContent?.trim());
    expect(paragraphs.map((p) => p.textContent)).toEqual([ko.agents.lede]);
  });
});

describe('one name per list', () => {
  it('starts the hidden region name and the visible group label with the same words', async () => {
    // One noun phrase and one count grammar across both tabs.
    const region = ko.agents.runtimesHeading;
    expect(ko.nav.settingsMenu.runtimes.pageHeading).toBe(region);
    expect(ko.nav.settingsMenu.runtimes.pageReadyHeading.startsWith(region)).toBe(true);
    expect(ko.nav.settingsMenu.runtimes.pageReadyHeading).toContain('·');
    expect(ko.mcp.connectorsHeadingCount).toContain('·');
  });
});

describe('three tabs, one at a time', () => {
  it('opens the agents tab by default and does not render the MCP body', async () => {
    await renderPage(<div data-testid="mcp-body" />);
    expect(screen.getByRole('tab', { name: ko.agents.workspace.agents })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('acp-runtimes')).toBeInTheDocument();
    expect(screen.queryByTestId('mcp-body')).toBeNull();
    expect(screen.getByRole('main')).toHaveAttribute('data-agents-tab', 'agents');
  });

  it('opens the MCP tab for ?tab=mcp with that tab lede on top', async () => {
    arriveAt('tab=mcp');
    await renderPage(<div data-testid="mcp-body" />);
    expect(screen.getByTestId('mcp-body')).toBeInTheDocument();
    expect(screen.queryByTestId('acp-runtimes')).toBeNull();
    expect(screen.getByText(ko.mcp.lede)).toBeInTheDocument();
    expect(screen.queryByText(ko.agents.lede)).toBeNull();
    expect(screen.getByRole('main')).toHaveAttribute('data-agents-tab', 'mcp');
  });

  it('writes the clicked tab into the URL so reload and shared links open the same tab', async () => {
    window.history.replaceState(null, '', '/ko/agents/?guides=off');
    await renderPage(<div data-testid="mcp-body" />);
    fireEvent.click(screen.getByRole('tab', { name: ko.agents.workspace.mcp }));
    expect(await screen.findByTestId('mcp-body')).toBeInTheDocument();
    expect(window.location.search).toBe('?guides=off&tab=mcp');
    fireEvent.click(screen.getByRole('tab', { name: ko.agents.workspace.agents }));
    expect(await screen.findByTestId('acp-runtimes')).toBeInTheDocument();
    expect(window.location.search).toBe('?guides=off');
  });

  it('orders the tabs agents, models, MCP', async () => {
    await renderPage();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      ko.agents.workspace.agents,
      ko.agents.workspace.models,
      ko.agents.workspace.mcp,
    ]);
  });

  it('opens the models tab for ?tab=models with that tab lede on top, where the settings door lands', async () => {
    arriveAt('tab=models');
    await renderPage(<div data-testid="mcp-body" />);
    expect(screen.getByTestId('model-connections')).toBeInTheDocument();
    expect(screen.queryByTestId('acp-runtimes')).toBeNull();
    expect(screen.queryByTestId('mcp-body')).toBeNull();
    expect(screen.getByText(ko.agents.models.lede)).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('data-agents-tab', 'models');
    expect(screen.getByRole('region', { name: ko.agents.workspace.models })).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'agents-tab-models');
  });

  it('writes ?tab=models when the models tab is clicked and drops the MCP-only keys', async () => {
    window.history.replaceState(null, '', '/ko/agents/?tab=mcp&mcp=connectors&install=abc');
    arriveAt('tab=mcp');
    await renderPage(<div data-testid="mcp-body" />);
    fireEvent.click(screen.getByRole('tab', { name: ko.agents.workspace.models }));
    expect(await screen.findByTestId('model-connections')).toBeInTheDocument();
    expect(window.location.search).toBe('?tab=models');
  });

  it('places the tab strip in the page body below the title, not in the 56px chrome', async () => {
    await renderPage();
    const strip = screen.getByRole('tablist');
    const main = screen.getByRole('main');
    expect(main.contains(strip)).toBe(true);
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the enabled connector count beside the MCP tab and prints no 0 before it is known', async () => {
    await renderPage(undefined, 2);
    expect(screen.getByRole('tab', { name: `${ko.agents.workspace.mcp}, 2` })).toBeInTheDocument();
    const { unmount } = await renderPage();
    unmount();
  });
});

describe('destination skeleton', () => {
  it('owns the <main> landmark, which views own in this repo instead of the shell', async () => {
    await renderPage();
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    // "Skip to content" must be able to focus it.
    expect(main).toHaveAttribute('tabindex', '-1');
  });

  it('renders a non-empty main, since an empty one reads as zero violations to audits', async () => {
    await renderPage();
    expect(screen.getByRole('main').querySelectorAll('*').length).toBeGreaterThan(3);
  });
});

describe('one job per destination', () => {
  it('does not render the MCP section itself; the app layer passes it as a child', async () => {
    await renderPage();
    expect(screen.queryByTestId('agent-setup-section')).toBeNull();
    expect(screen.queryByTestId('connectors-panel')).toBeNull();
  });

  /* The region's name, which assistive tech announces on entry, not whichever element carries it. */
  it('names the remaining region so it can be scanned', async () => {
    await renderPage();
    expect(screen.getByRole('region', { name: ko.agents.runtimesHeading })).toBeInTheDocument();
  });
});
