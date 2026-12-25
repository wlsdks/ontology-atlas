import type {
  OrganizationOverview,
  OverviewClaim,
  OverviewDocument,
  OrganizationType,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** A claim as the overview gives it, with only what a test names. */
export function claim(partial: Partial<OverviewClaim> = {}): OverviewClaim {
  return {
    basis: 'written', by: null, when: '2026-11-01', since: null, until: null, ruledOut: null,
    source: 'sources/notes.md', quote: 'q', quoteChecked: true, ...partial,
  };
}

export function document(slug: string, type: OrganizationType, partial: Partial<OverviewDocument> = {}): OverviewDocument {
  return { slug, type, title: slug.split('/').pop() ?? slug, summary: '', relations: [], openQuestions: [], hasReading: false, ...partial };
}

export function overview(partial: Partial<OrganizationOverview> = {}): OrganizationOverview {
  return {
    documents: [], accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [], workBands: [], unattached: [],
    sourcesUnread: [], problems: [], documentsRead: 0, documentsUnreadable: 0, ...partial,
  };
}
