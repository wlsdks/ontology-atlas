import { readFileSync } from 'node:fs';

import { expect, it } from 'vitest';

import { TEXT_SIZE_ROOT_PERCENT, TEXT_SIZES } from '@/shared/lib/preferences/text-size';

const tokens = readFileSync('app/styles/tokens.css', 'utf8');
const chat = readFileSync('app/styles/chat-text.css', 'utf8');

it.each(TEXT_SIZES.filter((size) => size !== 'default'))('takes every step of %s from the token of the same name', (size) => {
  const block = chat.split(`[data-chat-text="${size}"] {`)[1]!.split('}')[0]!;
  const steps = [...block.matchAll(/--([a-z-]+): ([\d.]+)rem;/g)];
  expect(steps).toHaveLength(13);
  for (const [, name, value] of steps) {
    const usual = Number(new RegExp(`--${name}: ([\\d.]+)rem;`).exec(tokens)?.[1]);
    expect(Number(value), name).toBe((usual * TEXT_SIZE_ROOT_PERCENT[size]) / 100);
  }
});
