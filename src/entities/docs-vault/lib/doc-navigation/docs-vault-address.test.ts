import { describe, expect, it } from 'vitest';
import { docsVaultAddress } from './docs-vault-address';

describe('docsVaultAddress', () => {
  it('opens ontology documents in Library with their return context and fragment', () => {
    expect(docsVaultAddress({
      slug: 'ontology/capabilities/mcp-server',
      collection: 'ontology',
      via: 'topology:capability:mcp-server',
      hash: '#includes',
    })).toEqual({
      to: '/$locale/library/',
      search: { tab: 'ontology', slug: 'ontology/capabilities/mcp-server', via: 'topology:capability:mcp-server' },
      hash: 'includes',
    });
  });

  it('opens any other document in the reader, with no query when nothing is named', () => {
    expect(docsVaultAddress({ slug: ' ARCHITECTURE ' })).toEqual({ to: '/$locale/docs/', search: { slug: 'ARCHITECTURE' } });
    expect(docsVaultAddress()).toEqual({ to: '/$locale/docs/', search: {} });
  });

  it('builds the dogfood handoff', () => {
    expect(docsVaultAddress({ dogfood: true })).toEqual({ to: '/$locale/docs/', search: { dogfood: '1' } });
  });
});
