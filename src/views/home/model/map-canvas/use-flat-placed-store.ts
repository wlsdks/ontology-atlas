import { useMemo } from "react";
import { useLocalVaultState } from "@/entities/vault-session";
import type { FlatPlacedStore } from "@/widgets/ontology-map";
import { readFlatPlaced, writeFlatPlaced } from "./flat-placed-store";

class FlatPlacedSlot implements FlatPlacedStore {
  private readonly vaultIdentity: string;
  /** False for the read-only example: what it placed is known to this slot only, never to storage. */
  private readonly stored: boolean;
  private known: boolean | null = null;

  constructor(vaultIdentity: string, stored: boolean) {
    this.vaultIdentity = vaultIdentity;
    this.stored = stored;
  }

  placedBefore(): boolean {
    this.known ??= typeof window !== "undefined" && this.stored && readFlatPlaced(this.vaultIdentity);
    return this.known;
  }

  markPlaced(): void {
    this.known = true;
    if (this.stored) writeFlatPlaced(this.vaultIdentity);
  }
}

export function useFlatPlacedStore(vaultIdentity: string): FlatPlacedStore {
  const { example } = useLocalVaultState("example");
  return useMemo(() => new FlatPlacedSlot(vaultIdentity, !example), [vaultIdentity, example]);
}
