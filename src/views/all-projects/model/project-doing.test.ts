import { expect, it } from 'vitest';

import type { Opened, OpenProject } from '@/shared/contract/projects-folder';
import type { ChatWait } from '@/shared/lib/agent-chat/chat-waits';

import { doingByProject, inOrder } from './project-doing';

const project = (name: string): OpenProject => ({ name, path: `/dev/${name}`, above: '', isGone: false });
const opened: Opened = { folder: '/dev', projects: [project('a'), project('b'), project('c'), project('shop'), project('shop/inner')], moved: [], new: [], isLooking: false, isKept: true };
const wait = (folderRoot: string | undefined, since: number) => ({ folderRoot, since }) as ChatWait;

it('puts what waits before what works, and says how long the oldest has waited', () => {
  const doing = doingByProject(opened, [wait('/dev/b/atlas', 50), wait('/dev/b', 20), wait('/dev/b', 70)], ['/dev/b', '/dev/c']);
  expect([...doing]).toEqual([['/dev/b', { kind: 'waits', since: 20 }], ['/dev/c', { kind: 'works' }]]);
});

it('counts a folder for the project it is in alone, and one of no project for none', () => {
  const doing = doingByProject(opened, [wait('/dev/shop/inner/atlas', 1), wait('/dev/ab', 1), wait(undefined, 1)], ['/elsewhere']);
  expect([...doing.keys()]).toEqual(['/dev/shop/inner']);
});

it('orders by the longest wait, then who works, then the choice', () => {
  const doing = doingByProject(opened, [wait('/dev/shop', 30), wait('/dev/c', 10)], ['/dev/b']);
  expect(inOrder(opened.projects, doing).map(({ name }) => name)).toEqual(['c', 'shop', 'b', 'a', 'shop/inner']);
});
