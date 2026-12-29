import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it } from 'vitest';

import en from '@/messages/en.json';

import { LastWords } from './LastWords';

afterEach(cleanup);

const said = (text: string, isCut = false) => ({ text, isCut });
const drawn = (words: Parameters<typeof LastWords>[0]['words'], isAtRest = true) =>
  render(<IntlProvider locale="en" messages={en}><LastWords words={words} isAtRest={isAtRest} terminal="ghostty" /></IntlProvider>);

it('says the answer before the request once the agent rests, and only the request while it works', () => {
  drawn({ request: said('make it faster'), answer: said('Done. Shall I commit?') });
  expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual(['Its last answer', 'Your last request']);
  cleanup();
  drawn({ request: said('make it faster'), answer: said('Done.') }, false);
  expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual(['Your last request']);
});

it('loads no picture out of an answer, and draws a request as it was typed', () => {
  drawn({ request: said('**not bold** <b>x</b>'), answer: said('See [the page](https://example.test/a) and ![a picture](https://example.test/p.png)') });
  expect(document.querySelectorAll('img, iframe')).toHaveLength(0);
  expect(screen.getByTestId('work-last-answer')).toHaveTextContent('https://example.test/p.png');
  expect(screen.getByTestId('work-last-request')).toHaveTextContent('**not bold** <b>x</b>');
});

it('says where the rest of a cut text is, and draws nothing for one not read', () => {
  drawn({ request: said('long', true), answer: null });
  expect(screen.getByTestId('work-last-request')).toHaveTextContent('The rest is in Ghostty.');
  expect(screen.queryByTestId('work-last-answer')).toBeNull();
});
