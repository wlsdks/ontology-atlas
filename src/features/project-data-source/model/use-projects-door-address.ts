import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { projectDetailAddress } from "@/entities/project";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import { useVaultSessionIdentityScope } from "@/entities/vault-session";

import { readSelectedProject, recordSelectedProject, resolveSelectedProjectSlug, subscribeSelectedProject } from "./selected-project";
import { useVaultDocs } from "./use-vault-docs";

const NO_SELECTION = () => null;

export function useSelectedProjectSlug(): string | null {
  const scope = useVaultSessionIdentityScope();
  const docs = useVaultDocs();
  const read = useCallback(() => readSelectedProject(scope), [scope]);
  const recorded = useSyncExternalStore(subscribeSelectedProject, read, NO_SELECTION);
  return useMemo(() => resolveSelectedProjectSlug(recorded, docs), [recorded, docs]);
}

/**
 * Where the Projects door leads: the selected project's page, or null for the list. Every door reads
 * this hook.
 */
export function useProjectsDoorAddress(): AppAddress | null {
  const slug = useSelectedProjectSlug();
  return slug ? projectDetailAddress(slug) : null;
}

export function useRecordSelectedProject(slug: string | null): void {
  const scope = useVaultSessionIdentityScope();
  useEffect(() => {
    if (slug) recordSelectedProject(scope, slug);
  }, [scope, slug]);
}
