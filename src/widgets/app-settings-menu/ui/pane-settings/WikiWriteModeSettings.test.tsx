import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import { AskBeforeEveryWriteSettings } from './AskBeforeEveryWriteSettings';
import { WikiWriteModeSettings } from './WikiWriteModeSettings';

const at = vi.hoisted(() => ({ isInTerminal: false }));
vi.mock('@/shared/lib/agent-chat/claude-in-terminal', () => ({ get IS_CLAUDE_IN_TERMINAL() { return at.isInTerminal; } }));

function mount() {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <WikiWriteModeSettings />
      <AskBeforeEveryWriteSettings />
    </IntlProvider>,
  );
}

describe('how an agent\'s wiki page lands is a setting', () => {
  beforeEach(() => {
    window.localStorage.clear();
    at.isInTerminal = false;
  });

  it('starts at "write at once" and remembers "ask each time" under the key the Library reads', () => {
    mount();
    expect(screen.getByTestId('app-settings-wiki-write-mode-auto').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByTestId('app-settings-wiki-write-mode-ask'));
    expect(window.localStorage.getItem('library.wikiWriteMode')).toBe('ask');
    expect(screen.getByTestId('app-settings-wiki-write-mode').textContent).toContain('Every page asks for permission');
    expect(screen.getByTestId('app-settings-wiki-write-mode')).toHaveAttribute('data-setting-id', 'wiki-write-mode');
  });

  it.each([[false, 'Wiki pages that match the page format are saved at once'], [true, 'Claude Code asks before it saves a wiki page as your own settings of it say']])(
    'tells whose rules hold, with Claude Code in a terminal: %s',
    (isInTerminal, words) => {
      at.isInTerminal = isInTerminal;
      const { container } = mount();
      expect(container.textContent).toContain(words);
      expect(container.textContent?.includes('Claude Code asks as your own settings of it say')).toBe(isInTerminal);
    },
  );
});
