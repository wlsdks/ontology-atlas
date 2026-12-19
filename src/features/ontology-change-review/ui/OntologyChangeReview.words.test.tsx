import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import ko from '../../../../messages/ko.json';
import type { OntologyChangeSet } from '@/entities/knowledge-graph';
import { OntologyChangeReview } from './OntologyChangeReview';

const relation = (to: string, type: string) => ({
  key: `add_relations:${to}`, target: null, exact: true, fields: [], relation: { from: 'capabilities/pay', type, to, why: '결제 뒤에 장부를 적어요.' },
});

it('names each relation in the words of the screen, in its row and opened', () => {
  const items = [relation('capabilities/ledger', 'depends_on'), relation('domains/money', 'belongs_to')];
  const changeSet = { toolName: 'add_relations', operation: 'relate', target: null, exact: true, destructive: false, relation: null, fields: [], itemCount: 2, items } as unknown as OntologyChangeSet;
  const { container } = render(<IntlProvider locale="ko" messages={ko} timeZone="UTC"><OntologyChangeReview changeSet={changeSet} /></IntlProvider>);
  for (const row of [0, 1]) fireEvent.click(screen.getByTestId(`acp-ontology-change-item-${row}`));
  expect(container).toHaveTextContent(ko.edgeTypes.depends_on);
  expect(container).toHaveTextContent(ko.edgeTypes.belongs_to);
  expect(container).not.toHaveTextContent(/depends_on|belongs_to/);
});
