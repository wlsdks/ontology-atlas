import { expect, it } from 'vitest';
import type { RecordedUnknown, UnknownState } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { unreadDomains } from './unread-domains';

const row = (slug: string, line: number, state: UnknownState = 'unread'): RecordedUnknown => ({ slug, line, statement: `${slug} ${line}`, state, paths: [] });
const entry = (id: string) => ({ id, slug: id, title: id });
const [a, b, c] = [entry('domains/a'), entry('domains/b'), entry('domains/c')];

it('puts the domain with most unchecked lines first, equal ones in the map order, and no domain last', () => {
  const domains = { order: [a, b, c], domainOf: new Map([['x', c], ['y', b], ['z', a]]) };
  const rows = [row('loose', 1), row('loose', 2), row('loose', 3), row('x', 1), row('y', 1), row('x', 2), row('z', 1), row('z', 2, 'question')];
  expect(unreadDomains(rows, domains).map((group) => [group.domain?.id ?? null, group.rows.map((held) => held.statement)])).toEqual([
    ['domains/c', ['x 1', 'x 2']],
    ['domains/a', ['z 1']],
    ['domains/b', ['y 1']],
    [null, ['loose 1', 'loose 2', 'loose 3']],
  ]);
});
