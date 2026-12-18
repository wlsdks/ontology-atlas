import { describe, expect, it } from 'vitest';
import { folderOfDocs } from '@/tests/helpers/ontology-through-rust';
import { derivationToInsight } from './use-ontology-insight';

// `display_<locale>` is collected onto the stub and resolved at the insight boundary.
const { ontology: d } = await folderOfDocs([
    {
      slug: 'domains/payment',
      title: '결제',
      frontmatter: { kind: 'domain', title: '결제', display_en: 'Payments', display_zz: 123 },
    },
]);

describe('display_<locale> collection and resolution', () => {
  it('collects display_<locale> keys onto the stub (non-string values ignored)', () => {
    const node = d.nodes.find((n) => n.id === 'domain:payment');
    expect(node?.displayLocales).toEqual({ en: 'Payments' });
  });

  it('resolves the screen locale at the insight boundary with title fallback', () => {
    const en = derivationToInsight(d, 'en').nodes.find((n) => n.id === 'domain:payment');
    const ko = derivationToInsight(d, 'ko').nodes.find((n) => n.id === 'domain:payment');
    expect(en?.display).toBe('Payments');
    expect(ko?.display).toBe('결제');
  });
});
