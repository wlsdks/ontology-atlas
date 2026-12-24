import { createElement, type ComponentProps, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';
import koMessages from '../../../messages/ko.json';
import enMessages from '../../../messages/en.json';
import type { OntologyChangeSet } from '@/entities/knowledge-graph';
import { KNOWLEDGE_EDGE_TYPES } from '@/entities/knowledge-graph/model/knowledge-graph';
import { OntologyChangeReview } from '@/features/ontology-change-review';
import { useTopologyPreferences } from '@/views/home/model/use-topology-preferences';

/**
 * A relation is shown by its name in the one shared dictionary, never by the type a file stores
 * (`depends_on`), and both registers name every type in both locales.
 */

const ENGLISH = { locale: 'en', messages: enMessages, timeZone: 'UTC' } as unknown as ComponentProps<typeof IntlProvider>;
const inEnglish = (child: ReactElement) => renderToStaticMarkup(createElement(IntlProvider, ENGLISH, child));

describe('relation-vocabulary contract — a dictionary shared by 2 surfaces', () => {
  it('the change review card names a relation in its rows and in its details', () => {
    const items = ['a', 'b'].map((from) => ({
      key: `add_relation:${from}`, target: from, exact: true, fields: [],
      relation: { from, type: 'depends_on', to: 'c' },
    }));
    const changeSet: OntologyChangeSet = {
      toolName: 'add_relations', operation: 'update', target: 'a', exact: true, destructive: false,
      relation: items[0].relation, fields: [], itemCount: items.length, items,
    };
    const card = inEnglish(createElement(OntologyChangeReview, { changeSet, activeItemIndex: 0 }));
    // Both rows of the batch, and the open one's details.
    expect(card.split(enMessages.edgeTypes.depends_on)).toHaveLength(4);
    expect(card).not.toContain('depends_on');
  });

  it('the map labels a relation from the same dictionary', () => {
    function RelationLabel() {
      return createElement('p', null, useTopologyPreferences().relationLabelInRegister('depends_on'));
    }
    expect([enMessages.edgeTypes.depends_on, enMessages.edgeTypesPlain.depends_on]).toContain(
      inEnglish(createElement(RelationLabel)).replace(/<\/?p>/g, ''),
    );
  });

  it.each(['formal', 'plain'] as const)(
    '%s register defines every KnowledgeEdgeType in both ko/en',
    (register) => {
      const namespace = register === 'formal' ? 'edgeTypes' : 'edgeTypesPlain';
      for (const [localeName, messages] of [
        ['ko', koMessages],
        ['en', enMessages],
      ] as const) {
        const dict = (messages as Record<string, unknown>)[namespace] as
          | Record<string, string>
          | undefined;
        expect(dict, `messages/${localeName}.json has no "${namespace}" namespace`).toBeDefined();
        const missingTypes = KNOWLEDGE_EDGE_TYPES.filter(
          (type) => typeof dict?.[type] !== 'string' || dict[type].trim() === '',
        );
        expect(
          missingTypes,
          `in messages/${localeName}.json "${namespace}" the following types are empty or missing: ${missingTypes.join(', ')}`,
        ).toEqual([]);
      }
    },
  );
});

