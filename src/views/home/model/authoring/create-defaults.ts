import type { NewNodeRequest } from "@/shared/lib/vault-folder/native-vault/tauri-vault-edit";

import type { CreateNodeInput, CreateNodeKind } from "../../ui/create/CreateNodeForm";

export interface CreateSelection {
  kind: string;
  ref: string;
  /** Whether it has a document of its own, whose list can hold a new concept. */
  documented: boolean;
  domainRef: string | null;
}

export const KINDS_WITH_PARENT: ReadonlySet<CreateNodeKind> = new Set(["capability", "element"]);

/** The kind the folder still lacks, outermost first: nothing else has a place to go before it. */
export function firstKindToMake(nodes: readonly { kind: string }[]): "project" | "domain" | null {
  const has = (kind: string) => nodes.some((node) => node.kind === kind);
  if (!has("project")) return has("domain") ? null : "project";
  return has("domain") ? null : "domain";
}

export function createDefaultsFromSelection(selected: CreateSelection | null, toMakeFirst: "project" | "domain" | null = null): {
  kind: CreateNodeKind;
  parent: string;
} {
  switch (selected?.kind) {
    case "project":
      return { kind: "domain", parent: "" };
    case "domain":
      return { kind: "capability", parent: selected.ref };
    case "capability":
      return { kind: "element", parent: selected.documented ? selected.ref : (selected.domainRef ?? "") };
    case "element":
      return { kind: "element", parent: selected.domainRef ?? "" };
    default:
      return { kind: toMakeFirst ?? "capability", parent: "" };
  }
}

/** The note a person creates on the map, as Rust makes it: the person is its author. */
export function newNodeRequestOf(input: CreateNodeInput): NewNodeRequest {
  const description = input.description?.trim();
  return {
    kind: input.kind,
    title: input.title,
    ...(input.domain ? { domain: input.domain } : {}),
    displayNames: Object.entries(input.localeLabels ?? {}).map(([locale, name]) => ({ locale, name })),
    createdBy: "human",
    ...(description ? { description } : {}),
  };
}
