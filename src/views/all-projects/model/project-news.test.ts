import { expect, it } from 'vitest';

import type { Opened, OpenProject } from '@/shared/contract/projects-folder';

import { newsOf } from './project-news';

const project = (name: string, isGone = false): OpenProject => ({ name, path: `/dev/${name}`, above: '', isGone });
const opened = (more: Partial<Opened>): Opened => ({ folder: '/dev', projects: [project('a'), project('lost', true)], moved: [], new: [], isLooking: false, isKept: true, ...more });
const kindOf = (more: Partial<Opened>, read: string[] = []) => newsOf(opened(more), new Set(read))?.kind;

it('tells what a press settles before a lost one, which may stay', () => {
  expect(kindOf({ moved: [project('a')], new: [project('b')] })).toBe('moved');
  expect(kindOf({ moved: [project('a')], new: [project('b')] }, ['/dev/a'])).toBe('new');
  expect(kindOf({ moved: [project('a')] }, ['/dev/a'])).toBe('lost');
});

it('calls none lost while it is still looked for, and has nothing to tell where all are in place', () => {
  expect(kindOf({ isLooking: true })).toBeUndefined();
  expect(kindOf({ projects: [project('a')] })).toBeUndefined();
});
