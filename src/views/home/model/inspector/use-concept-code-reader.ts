import { useCallback, useState } from "react";

import { useFolderAnswer } from "@/features/vault-ontology";
import type { OpenVaultIdentity } from "@/shared/lib/open-vault/open-vault-protocol";
import { codeEntryOfOpenVault } from "@/shared/lib/open-vault/tauri-open-vault-validation";
import type { CodeEntry } from "@/shared/lib/open-vault/validation-protocol";
import { useScreenEscape } from "@/shared/lib/overlays/escape-layers";
import { useCodeReader } from "@/widgets/code-reader";

export interface CodeReaderConcept {
  slug: string;
  /** When the concept's document was last written. */
  mtime: number | undefined;
}

/**
 * The code file the concept at `slug` starts in and the lines its document cites there; `null` until
 * Rust answers, and for a document that names no code.
 */
export function useCodeEntry(slug: string | null): CodeEntry | null {
  const ask = useCallback((at: OpenVaultIdentity) => codeEntryOfOpenVault(at, slug!), [slug]);
  return useFolderAnswer(slug === null ? null : `code entry ${slug}`, ask);
}

/**
 * The code reader of the selected concept. Only where Atlas can read the connected code folder
 * (`vaultPath`, the app) is the concept asked for the file and ranges it cites; the reader stays
 * open for one concept and closes when the selection moves: choosing that concept again shows its card.
 */
export function useConceptCodeReader({ concept, selectedId, vaultPath }: {
  concept: CodeReaderConcept | null;
  /** The concept the person has chosen now; `concept` outlives it while the panel leaves. */
  selectedId: string | null;
  vaultPath: string | null;
}) {
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const [openSelection, setOpenSelection] = useState(selectedId);
  if (openSelection !== selectedId) {
    setOpenSelection(selectedId);
    setOpenSlug(null);
  }
  const slug = concept?.slug ?? null;
  const target = useCodeEntry(vaultPath === null ? null : slug);
  const readerOpen = target !== null && slug !== null && openSlug === slug;
  const reader = useCodeReader({ vaultPath, target, open: readerOpen });
  const toggle = useCallback(() => setOpenSlug((current) => (current !== null && current === slug ? null : slug)), [slug]);
  const close = useCallback(() => setOpenSlug(null), []);

  return {
    target,
    readerOpen,
    reader,
    toggle,
    close,
    documentModifiedMs: concept?.mtime ?? null,
  };
}

/** The reader opened over the map last, so Escape closes it alone and the concept stays chosen; a press inside the chat is the chat's. */
export function useCodeReaderEscape(isOpen: boolean, close: () => void) {
  useScreenEscape(isOpen, ({ target }) => {
    if (target instanceof Element && target.closest('[data-testid="agent-talk-panel"], [data-testid="vault-agent-panel"]')) return false;
    close();
    return true;
  });
}
