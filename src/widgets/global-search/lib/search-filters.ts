import type { FilterChoice, FilterKeyName, SearchFilters } from "@/shared/lib/open-vault/open-vault-protocol";

/** The pills in their fixed order; Project stands first and only with two or more projects. */
export const FILTER_KEYS = ["project", "domain", "kind", "review", "createdBy", "changed", "relation"] as const satisfies readonly FilterKeyName[];

/** The page's names for Review's values, in the list's order (`filters.*` keys). */
export const REVIEW_VALUE_KEYS = {
  "needs-decision": "reviewNeedsDecision",
  "changed-after": "reviewChangedAfter",
  checked: "reviewChecked",
  "not-checked": "reviewNotChecked",
  "code-changed": "reviewCodeChanged",
} as const;

export const CREATED_BY_VALUE_KEYS = {
  agent: "createdByAgent",
  person: "createdByPerson",
  unknown: "createdByUnknown",
} as const;

export const DIRECTION_VALUE_KEYS = {
  "depends-on": "dependsOn",
  "used-by": "usedBy",
} as const;

export const CHANGED_DAYS = [1, 7, 30] as const;

/** One choice as a comparable string. */
export function choiceKey(choice: FilterChoice): string {
  return `${choice.key}:${String(choice.value)}`;
}

export function sameChoice(a: FilterChoice, b: FilterChoice): boolean {
  return choiceKey(a) === choiceKey(b);
}

/** `applied` with `choice` added, or taken out when it was there. */
export function toggledChoice(applied: readonly FilterChoice[], choice: FilterChoice): FilterChoice[] {
  return applied.some((held) => sameChoice(held, choice))
    ? applied.filter((held) => !sameChoice(held, choice))
    : [...applied, choice];
}

/** The values applied to one pill, in the order they were applied. */
export function valuesOf(applied: readonly FilterChoice[], key: FilterKeyName): FilterChoice[] {
  return applied.filter((choice) => choice.key === key);
}

/**
 * The request's filters: what the page names, never which concepts pass, which Rust decides. The
 * selected concept goes with Relations while its pill is open, so its values are counted, or while
 * a direction is applied.
 */
export function searchFiltersOf(
  applied: readonly FilterChoice[],
  selectedConcept: string | null,
  relationOpen: boolean,
): SearchFilters {
  const filters: SearchFilters = {};
  for (const choice of applied) {
    switch (choice.key) {
      case "project":
        (filters.projects ??= []).push(choice.value);
        break;
      case "domain":
        (filters.domains ??= []).push(choice.value);
        break;
      case "kind":
        (filters.kinds ??= []).push(choice.value);
        break;
      case "review":
        (filters.review ??= []).push(choice.value);
        break;
      case "createdBy":
        (filters.createdBy ??= []).push(choice.value);
        break;
      case "changed":
        (filters.changedDays ??= []).push(choice.value);
        break;
      case "relation":
        break;
    }
  }
  const directions = valuesOf(applied, "relation").map((choice) => choice.value as "depends-on" | "used-by");
  if (selectedConcept !== null && (relationOpen || directions.length > 0)) {
    filters.relation = { concept: selectedConcept, directions };
  }
  return filters;
}
