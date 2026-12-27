import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { LeftCommands } from './LeftCommands';

it.each([
  ['cd /Users/someone/shop && node src/server.js', 'node src/server.js'],
  ['cd "/Users/someone/My Shop" && pnpm dev && echo done', 'pnpm dev && echo done'],
  ["cd '/tmp/a b' && sleep 20", 'sleep 20'],
  ['cd /tmp', 'cd /tmp'],
  ['echo cd /tmp && sleep 20', 'echo cd /tmp && sleep 20'],
])('shows what runs in %s and keeps the whole in its tooltip', (command, shown) => {
  render(<LeftCommands commands={[command]} />);
  expect(screen.getByTestId('talk-left-command').textContent).toBe(shown);
  expect(screen.getByTestId('talk-left-command')).toHaveAttribute('title', command);
});
