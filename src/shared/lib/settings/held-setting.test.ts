import { expect, it, vi } from 'vitest';

import { heldSetting } from './held-setting';

const settled = () => new Promise((resolve) => setTimeout(resolve));

it('asks while somebody shows it, again when it moved, and lets go of it after', async () => {
  let kept = 'on';
  let moved = () => {};
  const ask = vi.fn(async () => kept);
  const stopped = vi.fn();
  const setting = heldSetting(ask, (onMoved) => {
    moved = onMoved;
    return stopped;
  });
  expect(ask).not.toHaveBeenCalled();
  const heard = vi.fn();
  const leave = setting.subscribe(heard);
  const leaveToo = setting.subscribe(() => {});
  await settled();
  expect(setting.read()).toEqual({ value: 'on' });
  expect(ask).toHaveBeenCalledOnce();
  kept = 'off';
  moved();
  await settled();
  expect(setting.read()).toEqual({ value: 'off' });
  expect(heard).toHaveBeenCalledTimes(2);
  leave();
  expect(stopped).not.toHaveBeenCalled();
  leaveToo();
  expect(stopped).toHaveBeenCalledOnce();
  expect(setting.read()).toBeNull();
});

it('tells a refused read, and takes the newest answer where two cross', async () => {
  const answers: Array<(value: string) => void> = [];
  const setting = heldSetting(() => new Promise<string>((resolve) => void answers.push(resolve)), () => () => {});
  setting.subscribe(() => {});
  void setting.refresh();
  answers[1]!('new');
  await settled();
  answers[0]!('old');
  await settled();
  expect(setting.read()).toEqual({ value: 'new' });
  const refused = heldSetting(() => Promise.reject(new Error('no')), () => () => {});
  refused.subscribe(() => {});
  await settled();
  expect(refused.read()).toBe('failed');
});
