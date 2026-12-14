import { useMemo } from "react";
import { useLocalVaultState } from "@/entities/vault-session";
import type { DialMemory, FlatRingMemoryStore } from "@/widgets/ontology-map";
import { readFlatRingMemory, writeFlatRingMemory } from "./flat-ring-memory-store";

class FlatRingMemorySlot implements FlatRingMemoryStore {
  private readonly vaultIdentity: string;
  /** False for the read-only example: its arrangement lives in this slot only, never in storage. */
  private readonly stored: boolean;
  private loaded = false;
  private memory: DialMemory | null = null;

  constructor(vaultIdentity: string, stored: boolean) {
    this.vaultIdentity = vaultIdentity;
    this.stored = stored;
  }

  current(): DialMemory | null {
    if (!this.loaded) {
      this.loaded = true;
      this.memory = typeof window === "undefined" || !this.stored ? null : readFlatRingMemory(this.vaultIdentity);
    }
    return this.memory;
  }

  write(next: DialMemory): void {
    this.loaded = true;
    this.memory = next;
    if (this.stored) writeFlatRingMemory(this.vaultIdentity, next);
  }
}

export function useFlatRingMemory(vaultIdentity: string): FlatRingMemoryStore {
  const { example } = useLocalVaultState("example");
  return useMemo(() => new FlatRingMemorySlot(vaultIdentity, !example), [vaultIdentity, example]);
}
