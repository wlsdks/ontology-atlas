import { openLibrary, press } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const FILES = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n',
  'planning/roadmap.md': '# Roadmap\n',
};

/** The keychain and the connector runtime answered in memory, beside the agent's bridge. */
function connectorCommands() {
  const stored = new Set<string>();
  return (command: string, args: Record<string, unknown>) => {
    if (command === 'resolve_connector_runtimes') return [{ name: 'npx', path: '/test/runtime/npx' }];
    const secretRef = String(args.secretRef);
    if (command === 'connector_secret_set') stored.add(secretRef);
    if (command === 'connector_secret_set' || command === 'connector_secret_status') return { secretRef, stored: stored.has(secretRef), last4: stored.has(secretRef) ? 'test' : null };
    return null;
  };
}

describe('Library import from the empty folder', () => {
  it('keeps the import conversation when the first document arrives', async () => {
    const page = await openLibrary({ files: FILES, fallback: connectorCommands() });
    expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'empty-folder');
    press(within(screen.getByTestId('library-start-stage')).getByTestId('library-start-import'));
    const dialog = await screen.findByTestId('library-import-dialog');
    press(dialog.querySelector<HTMLElement>('[data-testid="library-import-service"][data-service="notion"]')!);
    fireEvent.change(await within(dialog).findByTestId('library-import-token'), { target: { value: 'fixture_value' } });
    press(within(dialog).getByTestId('library-import-connect'));
    fireEvent.change(await within(dialog).findByTestId('library-import-what'), { target: { value: 'the launch plan' } });
    press(within(dialog).getByTestId('library-import-bring'));
    await waitFor(() => expect(page.bridge.lines('session/prompt')).toHaveLength(1));
    await screen.findByTestId('library-agent-dock');

    page.bridge.write('sources/notion/launch-plan.md', '# Launch plan\n');
    await waitFor(() => expect(screen.getByTestId('library-page')).not.toHaveAttribute('data-library-state', 'empty-folder'));
    page.bridge.agent.answer('Saved the launch plan under sources/notion.');
    await waitFor(() => expect(screen.getByTestId('library-agent-dock')).toHaveTextContent('Saved the launch plan under sources/notion.'));
    expect(page.bridge.lines('session/new')).toHaveLength(1);
  });
});
