import type { NewNodeRequest } from "@/shared/lib/vault-folder/native-vault/tauri-vault-edit";

import type { CreateNodeInput, CreateNodeKind } from "../../ui/create/CreateNodeForm";

export interface CreateSelection {
  kind: string;
  ref: string;
  domainRef: string | null;
}

export const KINDS_WITH_PARENT: ReadonlySet<CreateNodeKind> = new Set(["capability", "element"]);

export function createDefaultsFromSelection(selected: CreateSelection | null): {
  kind: CreateNodeKind;
  parent: string;
} {
  switch (selected?.kind) {
    case "project":
      return { kind: "domain", parent: "" };
    case "domain":
      return { kind: "capability", parent: selected.ref };
    case "capability":
    case "element":
      return { kind: "element", parent: selected.domainRef ?? "" };
    default:
      return { kind: "capability", parent: "" };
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
