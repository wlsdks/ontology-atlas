import { expect, it } from 'vitest';

import type { FolderProject, VaultDoc } from '@/entities/docs-vault';
import { documentPlace } from './document-place';

const doc = (slug: string, frontmatter: VaultDoc['frontmatter']): VaultDoc => ({ slug, path: `${slug}.md`, title: slug, tags: [], linksOut: [], updatedAt: '2026-12-25T00:00:00.000Z', frontmatter });
const project = (slug: string) => ({ slug, noteSlug: slug }) as FolderProject;

const payment = doc('domains/payment', { kind: 'domain', display_ko: '결제' });
const refund = doc('capabilities/refund', { kind: 'capability', domain: 'payment' });
const shop = doc('shop', { kind: 'project', domains: ['payment'] });
const office = doc('office', { kind: 'project', domains: ['domains/people'] });

const folder = (projects: string[], ...docs: VaultDoc[]) => ({
  projects: projects.map(project),
  docsBySlug: new Map(docs.map((each) => [each.slug, each])),
  refSlugResolver: new Map([['payment', 'domains/payment']]),
  locale: 'ko',
});

it('puts a capability under its domain by the name the reader sees', () => {
  expect(documentPlace(refund, folder([], payment))).toEqual({ kind: 'capability', holder: { kind: 'domain', name: '결제', slug: 'domains/payment' } });
});

it('keeps the written name of a domain that has no document, and holds nothing without one', () => {
  expect(documentPlace(refund, folder([]))).toEqual({ kind: 'capability', holder: { kind: 'domain', name: 'payment', slug: null } });
  expect(documentPlace(doc('elements/card', { kind: 'element' }), folder([]))).toEqual({ kind: 'element', holder: null });
});

it('puts a domain under the only project, else under the one project that lists it', () => {
  const holder = (projects: string[], ...docs: VaultDoc[]) => documentPlace(payment, folder(projects, payment, ...docs)).holder?.name;
  expect(holder(['office'], office)).toBe('office');
  expect(holder(['shop', 'office'], shop, office)).toBe('shop');
  expect(holder(['shop', 'copy'], shop, { ...shop, slug: 'copy' }), 'two list it: neither is named').toBeUndefined();
});

it('draws no place for a document that is not on the map', () => {
  expect(documentPlace(doc('notes/a', { kind: 'document' }), folder([]))).toEqual({ kind: null, holder: null });
  expect(documentPlace(shop, folder([], shop)), 'a project note that is no project of the folder').toEqual({ kind: null, holder: null });
});
