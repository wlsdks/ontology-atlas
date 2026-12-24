import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import GOLDEN from "../../fixtures/containment-golden.json";
import { surfaceTools } from "../server-session/tool-surface";
import { CONTAINMENT_LISTS } from "@/shared/lib/open-vault/validation-protocol";
import { PRODUCT_DISCIPLINE } from "@/features/vault-agent/model/system-prompt";

/**
 * Vault schema contract: the containment lists Rust writes out for the screens
 * (`validation-protocol.ts`) against what the script server's schema answered when
 * `tests/fixtures/containment-golden.json` was recorded (2026-11-28). The server's own write helpers (node UID, frontmatter order, folder
 * for a kind, flat slugs, the qualification gate) are tested in its crates.
 */

const serverSurface = resolve(__dirname, "../../../src-tauri/crates/mcp-server/surface");

describe("vault kind schema contract", () => {
  it("places every kind in the list the recorded schema did, for every holder", () => {
    const kinds = Object.keys(GOLDEN.keyHeldBy);
    const listFor = (holder: string, child: string) =>
      CONTAINMENT_LISTS.find(({ kind, holders }) => kind === child && (holders as readonly string[]).includes(holder))?.list ?? null;
    const held = Object.fromEntries(
      kinds.map((holder) => [holder, Object.fromEntries(kinds.map((child) => [child, listFor(holder, child)]))]),
    );
    expect(held).toEqual(GOLDEN.keyHeldBy);
    expect(Object.fromEntries(CONTAINMENT_LISTS.map(({ kind, list }) => [kind, list]))).toEqual(GOLDEN.keyForKind);
    // Spec §5: a capability keeps elements and never capabilities.
    expect(listFor("domain", "element")).toBe("elements");
    expect(listFor("capability", "capability")).toBeNull();
  });
});

/**
 * The construction text the app's chat prompt carries, against the texts the server authors: the
 * meta-model boundary is the server's guide, copied byte for byte into the prompt (`src/` and the
 * server are separate programs and cannot cross-import).
 */
describe("construction spec text: the server's guide against the app chat prompt", () => {
  it("the meta-model boundary is carried byte for byte and the authorable kinds match the server", () => {
    const guides = JSON.parse(readFileSync(resolve(serverSurface, "guides.json"), "utf8")) as {
      texts: Record<string, string>;
    };
    expect(PRODUCT_DISCIPLINE).toContain(guides.texts.meta_model);
    // The schema decides project's ownership scope. A prompt saying "domains only"
    // stops the agent proposing a capability or element directly under it.
    expect(CONTAINMENT_LISTS.map(({ holders }) => holders[0])).toEqual(["project", "project", "project"]);
    // The kinds the write tool accepts are the ones the boundary text names.
    const authorable = surfaceTools().find(({ name }) => name === "add_concept")?.inputSchema.properties.kind.enum ?? [];
    const named = /has five authorable kinds: ([^.]+)\./.exec(guides.texts.meta_model)?.[1] ?? "";
    expect(named.match(/[a-z]+/g)?.filter((word) => word !== "and")).toEqual(authorable);
  });

  it("the prompt the model reads has no Hangul, a different channel from on-screen wording", () => {
    expect(PRODUCT_DISCIPLINE).not.toMatch(/[가-힣]/);
  });
});
