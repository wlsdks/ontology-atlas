/**
 * The questions about the folder a window holds, asked as `{ at: { openId, revision }, … }`
 * (`src-tauri/src/open_vault/`). Every faked runtime forwards all of them to the program, so a new
 * one needs a name here and no other change to a fake. A page sends `open_vault_layout` as raw
 * bytes: a fake asks it through `askMapLayout`, in a browser through `fake-layout-command.ts`.
 */
export const HELD_FOLDER_QUESTIONS = [
  "open_vault_reach",
  "open_vault_health",
  "open_vault_changes",
  "open_vault_validation",
  "open_vault_line_cite",
  "open_vault_library",
  "open_vault_evidence_states",
  "open_vault_doc_dates",
  "open_vault_tree_facts",
  "open_vault_layout",
];
