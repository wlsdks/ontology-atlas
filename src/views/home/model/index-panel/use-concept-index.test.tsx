import { act, render, waitFor } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useOntologyInsight } from "@/features/vault-ontology";
import { FixedLocalVault } from "@/tests/helpers/fixed-local-vault";
import { heldVaultThroughRust, type HeldVaultThroughRust } from "@/tests/helpers/held-vault-through-rust";

import type { ConceptIndexView } from "../../lib/index-panel/concept-index-view";
import { useConceptIndex } from "./use-concept-index";
import { useTopologyIndexReadModel } from "./use-topology-index-read-model";

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

/** Two domains reach one element; only the first holds it. */
const FILES = {
  "project.md": "---\nkind: project\ntitle: Shop\ndomains: [domains/pay, domains/sell]\n---\n",
  "domains/pay.md": "---\nkind: domain\ntitle: Pay\ndisplay_ko: 하결제\ncapabilities: [capabilities/take]\n---\n",
  "domains/sell.md": "---\nkind: domain\ntitle: Sell\ndisplay_ko: 가판매\nelements: [elements/till]\n---\n",
  "capabilities/take.md": "---\nkind: capability\ntitle: Take\nelements: [elements/till]\ndepends_on: [domains/sell]\n---\n",
  "elements/till.md": "---\nkind: element\ntitle: Till\n---\n",
  "notes.md": "# Not a concept\n",
};

const t = (key: string) => key;
const relationVocabulary = ((type: string) => type) as never;

interface Drawn {
  index: ConceptIndexView | null;
  ledger: ReturnType<typeof useTopologyIndexReadModel>;
}
let drawn: Drawn[] = [];

function Reader({ realm }: { realm: string | null }) {
  const { insight } = useOntologyInsight();
  const index = useConceptIndex(insight);
  const ledger = useTopologyIndexReadModel({ insight, index, resolvedRealmSlug: realm, relationVocabulary, t });
  drawn.push({ index, ledger });
  return null;
}

const page = (folder: HeldVaultThroughRust, { locale = "en", realm = null as string | null } = {}) => (
  <IntlProvider locale={locale} messages={{}}>
    <FixedLocalVault vault={folder.vault()}><Reader realm={realm} /></FixedLocalVault>
  </IntlProvider>
);
const rows = (index: ConceptIndexView | null | undefined) =>
  index && index.rows.map((row) => `${"·".repeat(row.depth)}${row.node.display ?? row.node.title}`);
const last = () => drawn.at(-1)!;

describe("the map's index from the held folder", () => {
  beforeEach(() => {
    drawn = [];
    api.invoke.mockReset();
  });

  async function open(files: Record<string, string> = FILES) {
    const folder = await heldVaultThroughRust(files);
    api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
    return folder;
  }

  it("nests Rust's rows and counts each domain once", async () => {
    render(page(await open()));
    await waitFor(() => expect(rows(last().index)).toEqual(["Shop", "·Pay", "··Take", "···Till", "·Sell"]));
    const index = last().index!;
    expect(index.roots.map((root) => root.children.map((child) => child.node.id))).toEqual([["domain:pay", "domain:sell"]]);
    expect([index.conceptCount, index.domainCount]).toEqual([5, 2]);
    expect(index.census.get("domain:pay")).toEqual({ domainCount: 0, capabilityCount: 1, elementCount: 1, total: 2 });
    expect(index.census.get("domain:sell")!.total).toBe(0);
  });

  it("orders siblings by the names the reader's language shows", async () => {
    render(page(await open(), { locale: "ko" }));
    await waitFor(() => expect(rows(last().index)).toEqual(["Shop", "·가판매", "·하결제", "··Take", "···Till"]));
  });

  it("keeps the index drawn through a save, and the same branches when no row changed", async () => {
    const folder = await open();
    const { rerender } = render(page(folder));
    await waitFor(() => expect(last().index).not.toBeNull());
    const before = last().index!;
    drawn = [];
    const asked = api.invoke.mock.calls.length;
    await act(() => folder.save({ "notes.md": "# Still not a concept\n" }));
    rerender(page(folder));
    await waitFor(() => expect(api.invoke.mock.calls.length).toBeGreaterThan(asked));
    await act(async () => undefined);
    expect(drawn.every(({ index }) => index === before)).toBe(true);

    await act(() => folder.save({ "elements/scale.md": "---\nkind: element\ntitle: Scale\n---\n" }));
    rerender(page(folder));
    await waitFor(() => expect(rows(last().index)).toContain("Scale"));
    expect(drawn.some(({ index }) => index === null)).toBe(false);
  });

  it("draws at once where the same revision was answered before", async () => {
    const folder = await open();
    const { unmount } = render(page(folder));
    await waitFor(() => expect(last().index).not.toBeNull());
    unmount();
    drawn = [];
    render(page(folder));
    expect(rows(drawn[0]!.index)).toHaveLength(5);
  });

  it("asks nothing about a folder the map draws nothing of", async () => {
    render(page(await open({ "notes.md": "# Only prose\n" })));
    expect(last().index).toMatchObject({ conceptCount: 0, roots: [] });
    expect(api.invoke).not.toHaveBeenCalled();
  });

  it("opens one domain with its own count and the relations that leave it", async () => {
    render(page(await open(), { realm: "domain:pay" }));
    await waitFor(() => expect(last().ledger.realmActive).toBe(true));
    const { realmLedgerModel, realmCaption } = last().ledger;
    expect(realmLedgerModel).toMatchObject({
      rootTitle: "Pay",
      census: { elementCount: 1, capabilityCount: 1, depth: 2 },
      boundaryTotal: 1,
      boundaryRows: [{ fromTitle: "Take", toTitle: "Sell", relationLabel: "depends_on", outsideId: "domain:sell", jumpRealmId: "domain:sell" }],
    });
    expect(realmCaption).toBe("Pay · index.elementsShort 1 · index.capabilitiesShort 1");
  });
});
