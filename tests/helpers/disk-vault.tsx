import { useEffect, useRef, useState, type ReactNode } from "react";

import { useVaultDocWrites } from "@/entities/vault-session/model/local-vault/use-vault-doc-writes";
import type { VaultSessionCore } from "@/entities/vault-session/model/local-vault/vault-state";

import type { AppDisk } from "./app-disk";
import { FixedLocalVault } from "./fixed-local-vault";
import { heldVaultThroughRust } from "./held-vault-through-rust";

/** The `projects/` folder on `disk` as the app holds it: Rust's manifest, with the times and the handles of the disk. */
export async function readDiskVault(disk: AppDisk) {
  const files = Object.fromEntries(disk.paths().map((path) => [path, disk.text(path)!]));
  const { manifest } = (await heldVaultThroughRust(files)).vault();
  const projects = await disk.folder.getDirectoryHandle("projects");
  const fileHandles = new Map<string, FileSystemFileHandle>();
  for (const doc of manifest!.docs) {
    const file = await projects.getFileHandle(doc.path.replace("projects/", ""));
    fileHandles.set(doc.slug, file);
    // In place: the projects are looked up by the manifest object Rust's answer made.
    Object.assign(doc, { mtime: (await file.getFile()).lastModified });
  }
  return { status: "loaded" as const, example: false, handle: disk.folder, manifestHandle: disk.folder, manifest: manifest!, fileHandles };
}

let load: () => Promise<void> = async () => {};
/** Reads the folder again, as the session does after a change from outside. */
export const readDiskVaultAgain = () => load();

/** The app's own writer over `disk`, reading the folder again after each write as the session does. */
export function DiskVault({ disk, first, children }: { disk: AppDisk; first: Awaited<ReturnType<typeof readDiskVault>>; children: ReactNode }) {
  const [folder, setFolder] = useState(first);
  const stateRef = useRef(first);
  const readAgain = async () => {
    stateRef.current = await readDiskVault(disk);
    setFolder(stateRef.current);
  };
  useEffect(() => { load = readAgain; });
  const core = {
    stateRef,
    setState: () => undefined,
    heldIdentity: () => null,
    load: readAgain,
  } as unknown as VaultSessionCore;
  const writes = useVaultDocWrites(core, disk.folder, async () => false);
  return <FixedLocalVault vault={{ ...folder, ...writes }}>{children}</FixedLocalVault>;
}
