import { expect, it } from 'vitest';

import { askedOnScreen } from './asked-on-screen';

const RULE = '─'.repeat(60);

it('tells what is asked for apart from what was said before it', () => {
  const rows = ['● Update(src/pay/retry.ts)', '  ⎿  Added 34 lines', '', '● I will take the picture again.', '', RULE, ' Bash command', '', '   pnpm exec playwright test', '   Take the picture again', '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', '', ' Esc to cancel'];
  expect(askedOnScreen(rows)).toEqual({
    said: ['● Update(src/pay/retry.ts)', '  ⎿  Added 34 lines', '● I will take the picture again.'],
    asked: ['pnpm exec playwright test', 'Take the picture again'],
  });
});

it('takes the question itself where nothing stands under its heading', () => {
  expect(askedOnScreen([RULE, ' ☐ Colour', '', 'Which colour?', '', '❯ 1. Red', '  2. Blue']).asked).toEqual(['Which colour?']);
});

it('gives a screen drawn another way as it stands, its last rows', () => {
  const rows = Array.from({ length: 20 }, (_, row) => `row ${row}`);
  expect(askedOnScreen(rows)).toEqual({ said: rows.slice(-9), asked: [] });
  expect(askedOnScreen([])).toEqual({ said: [], asked: [] });
});
