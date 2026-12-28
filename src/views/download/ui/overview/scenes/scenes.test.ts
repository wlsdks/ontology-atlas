// @vitest-environment jsdom
import { createTranslator } from 'use-intl/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../../../messages/en/overview.json';
import ja from '../../../../../../messages/ja/overview.json';
import ko from '../../../../../../messages/ko/overview.json';
import zh from '../../../../../../messages/zh/overview.json';
import type { MountScene, SceneText } from '../../../lib/scene/scene';
import { tiles } from '../tiles';
import { mount as again } from './again';
import { aroundBlank } from './blank';
import { mount as git } from './git';
import { mount as review } from './review';
import { mount as start } from './start';
import { mount as wait } from './wait';

const MESSAGES = { en, ja, ko, zh };
type Locale = keyof typeof MESSAGES;

function textOf(locale: Locale, part: string): SceneText {
  const translate = createTranslator({
    locale,
    messages: MESSAGES[locale] as unknown as Record<string, never>,
    onError(error) {
      throw error;
    },
  }) as unknown as SceneText;
  return (key, values) => translate(`${part}.${key}`, values);
}

function put(mount: MountScene, locale: Locale, part: string) {
  const stage = document.createElement('div');
  document.body.append(stage);
  return { stage, scene: mount(stage, { text: textOf(locale, part), textBottom: () => 0 }) };
}

/** What stands on a stage: its words, and the styles of every element in an order of their own. */
const picture = (stage: HTMLElement) => [stage.textContent, ...[...stage.querySelectorAll<HTMLElement>('[style]')].map(({ style }) => style.cssText.split('; ').map((one) => one.replace(';', '')).sort().join(';'))];
/** The words a person sees at this instant: no part of a hidden element. */
function seen(stage: HTMLElement): string {
  const copy = stage.cloneNode(true) as HTMLElement;
  for (const one of copy.querySelectorAll<HTMLElement>('[style]')) if (one.style.visibility === 'hidden' || Number(one.style.opacity || 1) === 0) one.remove();
  return copy.textContent ?? '';
}

/** jsdom paints nothing: a canvas takes every order and answers only what a scene reads back. */
const paper = new Proxy({}, { get: (_, order) => () => (order === 'createRadialGradient' ? { addColorStop() {} } : undefined), set: () => true });

// jsdom lays nothing out either, and the first scene's camera divides by what it measures.
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(paper as CanvasRenderingContext2D);
  for (const size of ['offsetWidth', 'offsetHeight'] as const) vi.spyOn(HTMLElement.prototype, size, 'get').mockReturnValue(800);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const SCENES = [...Object.entries({ start, wait, again, git, review }).map(([name, mount]) => ({ name, mount, part: `scenes.${name}` })), ...tiles.map(({ name, mount }) => ({ name, mount, part: `tiles.${name}` }))];

describe.each(SCENES)('the $name scene', ({ mount, part }) => {
  it('has every word it asks for in every language', () => {
    for (const locale of Object.keys(MESSAGES) as Locale[]) {
      const { stage, scene } = put(mount, locale, part);
      scene.draw(scene.total);
      expect(stage.textContent).not.toMatch(/\{\w+\}|\0|undefined|NaN/);
      expect(stage.innerHTML).not.toMatch(/undefined|NaN/);
    }
  });

  it('draws an instant the same whatever was drawn before', () => {
    const { stage, scene } = put(mount, 'ko', part);
    for (const share of [0, 0.35, 0.7, 1]) {
      scene.draw(share * scene.total);
      const first = picture(stage);
      scene.draw(scene.total);
      scene.draw(0);
      scene.draw(share * scene.total);
      expect(picture(stage)).toEqual(first);
    }
  });
});

describe('the answers of the review scene', () => {
  it.each([
    ['yes', en.scenes.review.answered, en.scenes.review.noThen],
    ['no', en.scenes.review.noThen, en.scenes.review.answered],
  ])('says what "%s" does, takes both buttons away, and starts clean when played again', (answer, says, saysNot) => {
    const { stage, scene } = put(review, 'en', 'scenes.review');
    scene.draw(scene.total);
    const resting = seen(stage);
    expect(resting).toContain(en.scenes.review.question);
    const act = scene.acts![answer]!;
    act.draw(act.total);
    expect(seen(stage)).toContain(says);
    expect(seen(stage)).not.toContain(saysNot);
    for (const button of stage.querySelectorAll('button')) expect(button.style.visibility).toBe('hidden');
    scene.draw(scene.total);
    expect(seen(stage)).toBe(resting);
  });
});

describe('the Git scene', () => {
  const rowsOf = (stage: HTMLElement) => [...stage.querySelectorAll<HTMLElement>('[role="checkbox"]')];

  it('answers a tick only once it rests, and forgets it when played again', () => {
    const { stage, scene } = put(git, 'en', 'scenes.git');
    const button = stage.querySelector<HTMLElement>('button:not([role])')!;
    scene.draw(100);
    rowsOf(stage)[0]!.click();
    expect(button.dataset.act).toBeUndefined();
    scene.draw(scene.total);
    expect(button.textContent).toBe('Commit 3 files');
    rowsOf(stage)[0]!.click();
    expect(button.textContent).toBe('Commit 2 files');
    scene.draw(0);
    scene.draw(scene.total);
    expect(button.textContent).toBe('Commit 3 files');
  });

  it('commits what is ticked and leaves the rest', () => {
    const { stage, scene } = put(git, 'en', 'scenes.git');
    scene.draw(scene.total);
    const [first] = rowsOf(stage);
    first!.click();
    const { commit } = scene.acts!;
    commit!.draw(0);
    commit!.draw(commit!.total);
    const left = rowsOf(stage).filter(({ style }) => style.visibility !== 'hidden').map((row) => row.textContent);
    expect(left).toHaveLength(2);
    expect(left[0]).toContain('shipping-fee.md');
    expect(left[1]).toContain('package.json');
    expect(stage.textContent).toContain('2 unpushed commits');
  });
});

it('parts a sentence at its blank in the order of each language', () => {
  expect(aroundBlank(textOf('ko', 'tiles.account'), 'opens', 'account')).toEqual(['다음 워크트리는 ', ' 계정으로 열려요']);
  expect(aroundBlank(textOf('en', 'tiles.account'), 'opens', 'account')).toEqual(['The next worktree opens with ', '']);
});

it.each(Object.entries(MESSAGES))('begins both sentences with the words that travel between them, in %s', (_, { scenes: { again: words } }) => {
  expect(words.leftOutWhat.startsWith(words.taken)).toBe(true);
  expect(words.request.startsWith(words.taken)).toBe(true);
});
