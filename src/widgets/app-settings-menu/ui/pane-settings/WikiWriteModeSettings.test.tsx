import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import { AskBeforeEveryWriteSettings } from './AskBeforeEveryWriteSettings';
import { WikiWriteModeSettings } from './WikiWriteModeSettings';

function mount() {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <WikiWriteModeSettings />
      <AskBeforeEveryWriteSettings />
    </IntlProvider>,
  );
}

describe('how an agent\'s wiki page lands is a setting', () => {
  beforeEach(() => window.localStorage.clear());

  it('starts at "write at once" and remembers "ask each time" under the key the Library reads', () => {
    mount();
    expect(screen.getByTestId('app-settings-wiki-write-mode-auto').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByTestId('app-settings-wiki-write-mode-ask'));
    expect(window.localStorage.getItem('library.wikiWriteMode')).toBe('ask');
    expect(screen.getByTestId('app-settings-wiki-write-mode').textContent).toContain('Every page asks for permission');
    expect(screen.getByTestId('app-settings-wiki-write-mode')).toHaveAttribute('data-setting-id', 'wiki-write-mode');
  });
});
