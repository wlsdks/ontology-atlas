import { useMemo } from 'react';
import type { VaultDoc } from '@/entities/docs-vault';
import type { ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';
import { useCitingCapabilities } from '@/features/vault-ontology';
import { changedPaths, groupBriefing } from './briefing-model';
import { buildChangeDigest } from './change-digest';

const NO_PATHS: readonly string[] = [];

export function useChangeDigest(data: ChangeBriefing | null, docs: readonly VaultDoc[], locale: string, project: string, show: { digest: boolean; files: boolean }) {
  const needsGroups = show.digest || show.files;
  const paths = useMemo(() => data && needsGroups ? changedPaths(data.commits) : NO_PATHS, [data, needsGroups]);
  // A repository picked beside the vault has no map here, so nothing is asked of the open folder.
  const citing = useCitingCapabilities(docs.length ? paths : NO_PATHS, project || null);
  // Nothing is grouped until Rust has said what each path belongs to: every path would flash unmapped.
  const capabilityGroups = useMemo(() => data && needsGroups && citing ? groupBriefing(data.commits, docs, locale, citing) : null, [data, needsGroups, docs, locale, citing]);
  const concepts = useMemo(() => {
    const byPath = new Map<string, string[]>();
    const titles = new Map<string, string>();
    for (const group of capabilityGroups?.groups ?? []) {
      if (group.id === 'unmapped') continue;
      titles.set(group.id, group.title || group.id);
      for (const path of group.paths) byPath.set(path, [...(byPath.get(path) ?? []), group.id]);
    }
    return { byPath, titles };
  }, [capabilityGroups]);
  const conceptDomains = useMemo(() => domainTitles(concepts.titles, docs, locale), [concepts.titles, docs, locale]);
  const readable = data && (data.status === 'measured' || data.status === 'partial');
  const digest = useMemo(() => show.digest && readable && data.commits.length && capabilityGroups ? buildChangeDigest(data.commits, concepts.byPath) : null, [show.digest, readable, data, capabilityGroups, concepts]);
  return { capabilityGroups, conceptTitles: concepts.titles, conceptDomains, digest };
}

/** The display name of the domain each concept sits in, for concepts whose document names one. O(docs). */
export function domainTitles(concepts: ReadonlyMap<string, string>, docs: readonly VaultDoc[], locale: string): Map<string, string> {
  const result = new Map<string, string>();
  if (!concepts.size) return result;
  const bySlug = new Map(docs.map(doc => [doc.slug, doc]));
  for (const id of concepts.keys()) {
    const domain = bySlug.get(id)?.frontmatter.domain;
    if (typeof domain !== 'string' || !domain) continue;
    const doc = bySlug.get(domain);
    const display = doc?.frontmatter[`display_${locale}`];
    result.set(id, typeof display === 'string' && display ? display : doc?.title || domain);
  }
  return result;
}
