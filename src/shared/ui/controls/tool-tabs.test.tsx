import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { ToolTabs } from './tool-tabs';

afterEach(cleanup);

it('walks, closes and opens the menu by the keyboard and by a press, and closes on no key a tab that has no cross', () => {
  const [onClose, onToggle] = [vi.fn(), vi.fn()];
  function Row() {
    const [shown, setShown] = useState('agent');
    return (
      <ToolTabs
        label="Open"
        idPrefix="p"
        shown={shown}
        onChoose={setShown}
        tabs={[
          { key: 'agent', name: 'Fix login', icon: null, menu: { isOpen: false, id: 'm', onToggle } },
          { key: 't1', name: 'Terminal', icon: null, close: { label: 'Close', onClose } },
        ]}
      />
    );
  }
  render(<Row />);
  const [agent, terminal] = screen.getAllByRole('tab');
  agent!.focus();
  fireEvent.keyDown(agent!, { key: 'Delete' });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(agent!, { detail: 1 });
  expect(onToggle).toHaveBeenCalledOnce();
  fireEvent.keyDown(agent!, { key: 'ArrowRight' });
  expect(terminal).toHaveFocus();
  expect(terminal).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(terminal!, { key: 'Delete' });
  expect(onClose).toHaveBeenLastCalledWith('key');
  fireEvent.click(terminal!.querySelector('[data-tab-close]')!);
  expect(onClose).toHaveBeenLastCalledWith('press');
  fireEvent.click(agent!, { detail: 1 });
  expect(onToggle, 'the press that shows a tab opens no menu').toHaveBeenCalledOnce();
});
