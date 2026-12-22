import { describe, expect, it } from 'vitest';

import { fitWords } from './fit-words';

const fit = (command: string, room: number) => fitWords(command.split(' '), room);

describe('fitWords', () => {
  it('leaves a command that fits as written', () => {
    expect(fit('sed -n 1,20p src/map/view/admit.ts', 40)).toBe('sed -n 1,20p src/map/view/admit.ts');
  });

  it('folds folders in the middle before it drops an argument', () => {
    expect(fit('sed -n 118,262p src/widgets/map/view/admit.ts', 34)).toBe('sed -n 118,262p src/…/admit.ts');
    expect(fit('cat /repo/a/b/notes.md', 20)).toBe('cat /repo/…/notes.md');
  });

  it('drops arguments but keeps the file', () => {
    expect(fit('sed -n 118,262p src/widgets/map/view/admit.ts', 20)).toBe('sed -n …/admit.ts');
    expect(fit('pnpm exec vitest related --run src/app/i18n/metadata.json', 36)).toBe('pnpm exec vitest …/metadata.json');
  });

  it('cuts between arguments when it names no file', () => {
    expect(fit('pnpm checks:changed -- --run --slice --keep-going', 42)).toBe('pnpm checks:changed -- --run --slice …');
  });

  it('never cuts inside an argument', () => {
    const word = 'x'.repeat(60);
    expect(fit(`cat ${word} b`, 20)).toBe('cat …');
    expect(fit(word, 20)).toBe(`${word} …`);
  });
});
