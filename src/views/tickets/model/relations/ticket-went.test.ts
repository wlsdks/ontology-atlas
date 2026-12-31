import { expect, it } from 'vitest';

import type { MergedTicket, PartPlace, WentTo } from '@/shared/contract/tickets';

import { ticketWent } from './ticket-went';

const place = (folder: string): PartPlace => ({ kind: 'folder', folder });
const went = (folder: string, isOutside: boolean): WentTo => ({ place: place(folder), isOutside, files: 1 });
const ticket = (patch: Partial<MergedTicket>): MergedTicket => ({ number: 'T-1', title: 'a', landedAt: '2026-12-31T00:00:00.000Z', meantFor: [place('a'), place('b'), place('c')], wentTo: [], placesOutside: 0, filesUntold: 0, ...patch });

it.each([
  ['places outside, those beyond the first twenty counted too', { wentTo: [went('x', true), went('y', true), went('a', false)], placesOutside: 25 }, { kind: 'places', places: [place('a')], more: 2 }, { kind: 'outside', places: [place('x')], more: 24 }],
  ['nothing outside', { wentTo: [went('a', false)] }, { kind: 'places', places: [place('a')], more: 2 }, { kind: 'inside' }],
  ['no claim where a file moved since', { wentTo: [went('a', false)], filesUntold: 1 }, { kind: 'places', places: [place('a')], more: 2 }, { kind: 'not-told' }],
  ['commits that are gone', { wentTo: null }, { kind: 'places', places: [place('a')], more: 2 }, { kind: 'gone' }],
  ['no scope to compare with', { meantFor: [], wentTo: [went('x', false), went('y', false)] }, { kind: 'no-scope' }, { kind: 'changed', places: [place('x')], more: 1 }],
  ['a scope of documents alone, which is not called none', { meantFor: [], wentTo: [went('x', true)], placesOutside: 1 }, { kind: 'not-told' }, { kind: 'outside', places: [place('x')], more: 0 }],
  ['neither, where the answer does not say why', { meantFor: [], wentTo: [] }, { kind: 'not-told' }, { kind: 'not-told' }],
] as const)('tells %s', (_, patch, scope, wentTo) => {
  expect(ticketWent(ticket(patch as Partial<MergedTicket>), 1)).toEqual({ scope, went: wentTo });
});
