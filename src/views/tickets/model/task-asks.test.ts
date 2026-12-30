import { expect, it } from 'vitest';

import type { TaskAsk } from '@/shared/contract/task-asks';

import { questionOf } from './task-asks';

const asked = (id: string, what: TaskAsk['what'], task = 'task'): TaskAsk => ({ id, task, terminal: `terminal of ${task}`, askedAt: null, elsewhere: null, what });
const question = (text: string, takesSeveral = false) => ({ text, takesSeveral, options: [{ label: 'Yes', description: 'Goes on' }] });
const choice = (id: string, task?: string) => asked(id, { kind: 'choice', questions: [question(`text of ${id}`)] }, task);

it('offers an answer here to one question with one answer, and leaves every other request to Work', () => {
  expect(questionOf([choice('x', 'other'), choice('a'), choice('b')], 'task')).toMatchObject({ ask: 'a', kind: 'choice', text: 'text of a' });
  expect(questionOf([asked('a', { kind: 'choice', questions: [question('which', true)] })], 'task')).toMatchObject({ kind: 'in-work', text: 'which' });
  expect(questionOf([asked('a', { kind: 'choice', questions: [question('one'), question('two')] })], 'task')).toMatchObject({ kind: 'in-work', text: 'one' });
  expect(questionOf([asked('a', { kind: 'plan', plan: 'long' })], 'task')).toEqual({ ask: 'a', kind: 'in-work', wants: 'plan', text: null });
  expect(questionOf([choice('a')], null)).toBeNull();
});
