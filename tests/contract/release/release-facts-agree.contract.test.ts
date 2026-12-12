import { describe, expect, it } from "vitest";
import { LINUX_SHIPPED } from "@/shared/config/site/release-platforms.generated";
import {
  LINUX_RELEASE,
  MACOS_RELEASE,
  type LinuxRelease,
  type MacosRelease,
} from "@/views/download/model/macos-release.generated";

/**
 * The two files `pnpm download:release-facts` writes are committed by hand from one handoff, so a
 * partial apply can leave them describing different releases. The app-only page reads the flag and
 * `/download` reads the facts; this holds them to one answer without reading GitHub.
 */
function disagreements(linuxShipped: boolean, linux: LinuxRelease, macos: MacosRelease): string[] {
  const problems: string[] = [];
  const linuxListed = linux.published && linux.assets.length > 0;
  if (linuxShipped !== linuxListed) {
    problems.push(`LINUX_SHIPPED is ${linuxShipped}, but LINUX_RELEASE lists ${linux.assets.length} file(s) as published: ${linux.published}`);
  }
  if (linux.published && linux.tag !== macos.tag) {
    problems.push(`LINUX_RELEASE names ${linux.tag}, but MACOS_RELEASE names ${macos.tag}`);
  }
  return problems;
}

describe("the committed release facts", () => {
  it("say the same about Linux in the shared flag and the download facts, for the same release", () => {
    expect(disagreements(LINUX_SHIPPED, LINUX_RELEASE, MACOS_RELEASE)).toEqual([]);
  });

  it("probe: a flag that disagrees with the Linux facts, or Linux facts from another release, are refused", () => {
    const deb = { format: "deb", fileName: "ontology-atlas_9.0.0_amd64.deb", sizeBytes: 1, sha256: "c".repeat(64), downloadUrl: "https://example.invalid/deb" } as const;
    const shipped: LinuxRelease = { ...LINUX_RELEASE, published: true, tag: MACOS_RELEASE.tag, assets: [deb] };
    const unshipped: LinuxRelease = { ...LINUX_RELEASE, published: false, tag: MACOS_RELEASE.tag, assets: [] };
    expect(disagreements(true, shipped, MACOS_RELEASE)).toEqual([]);
    expect(disagreements(false, unshipped, MACOS_RELEASE)).toEqual([]);
    expect(disagreements(false, shipped, MACOS_RELEASE)).toHaveLength(1);
    expect(disagreements(true, unshipped, MACOS_RELEASE)).toHaveLength(1);
    expect(disagreements(true, { ...shipped, tag: `${MACOS_RELEASE.tag}-other` }, MACOS_RELEASE)).toHaveLength(1);
  });
});
