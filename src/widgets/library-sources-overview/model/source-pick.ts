import type { TablePick } from "@/shared/lib/open-vault/library-protocol";

/** A picked row: one group, or every folder of an alike row. Rust says which row draws it. */
export interface SourcePick extends TablePick {
  name: string;
}
