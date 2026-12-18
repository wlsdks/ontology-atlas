import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { projectDetailAddress } from "@/entities/project";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import { useVaultSessionIdentityScope } from "@/entities/vault-session";

import { readSelectedProject, recordSelectedProject, resolveSelectedProjectSlug, subscribeSelectedProject } from "./selected-project";
import { useProjects } from "./use-projects";

const NO_SELECTION = () => null;

export function useSelectedProjectSlug(): string | null {
  const scope = useVaultSessionIdentityScope();
  const { projects } = useProjects();
  const read = useCallback(() => readSelectedProject(scope), [scope]);
  const recorded = useSyncExternalStore(subscribeSelectedProject, read, NO_SELECTION);
  return useMemo(() => resolveSelectedProjectSlug(recorded, projects), [recorded, projects]);
}

/**
 * Where the Projects door leads: the selected project's page, or null for the list. Every door reads
 * this hook.
 */
export function useProjectsDoorAddress(): AppAddress | null {
  const slug = useSelectedProjectSlug();
  // One identity per project, so an effect that moves to it runs once.
  return useMemo(() => (slug ? projectDetailAddress(slug) : null), [slug]);
}

export function useRecordSelectedProject(slug: string | null): void {
  const scope = useVaultSessionIdentityScope();
  useEffect(() => {
    if (slug) recordSelectedProject(scope, slug);
  }, [scope, slug]);
}
