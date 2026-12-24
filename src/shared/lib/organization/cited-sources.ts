import type { OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** Every source file a claim of the folder rests on, each name composed. */
export function citedSources(overview: OrganizationOverview | null): ReadonlySet<string> {
  const claims = (overview?.documents ?? []).flatMap(({ relations }) => relations.flatMap(({ answers }) => answers.flatMap((answer) => answer.claims)));
  return new Set(claims.map(({ source }) => source.normalize('NFC')));
}
