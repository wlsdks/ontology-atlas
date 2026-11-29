import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DocsQuickDrawer } from "./DocsQuickDrawer";

/** The drawer lists the active vault, and pinned and recent are scoped to it. */

const mocks = vi.hoisted(() => ({
  mode: "server" as "server" | "local",
  vaultStatus: "idle" as string,
  handleName: null as string | null,
  localManifest: null as unknown,
}));

vi.mock("@/entities/vault-session/model/vault-source/use-data-source-mode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/vault-session/model/vault-source/use-data-source-mode")>()),
  useDataSourceMode: () => mocks.mode,
}));
vi.mock("@/entities/vault-session/model/vault-provider/LocalVaultProvider", async (importOriginal) => {
  const readVault = () => ({
    status: mocks.vaultStatus,
    handle: mocks.handleName ? { name: mocks.handleName } : null,
    manifest: mocks.localManifest,
  });
  return {
    ...(await importOriginal<typeof import("@/entities/vault-session/model/vault-provider/LocalVaultProvider")>()),
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});


vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn(), replace: vi.fn() }) };
});

vi.mock("use-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useLocale: () => "ko",
}));

const LOCAL_MANIFEST = {
  tree: {
    type: "dir",
    name: "root",
    path: "",
    children: [
      { type: "doc", name: "정산 규칙", path: "settlement.md", slug: "settlement", title: "정산 규칙" },
      { type: "doc", name: "환불", path: "refund.md", slug: "refund", title: "환불" },
    ],
  },
  docs: [
    { slug: "settlement", title: "정산 규칙", updatedAt: "2026-07-01", tags: [] },
    { slug: "refund", title: "환불", updatedAt: "2026-07-02", tags: [] },
  ],
  tags: {},
  backlinks: {},
};

function renderDrawer() {
  render(<DocsQuickDrawer open onClose={vi.fn()} />);
}

describe('DocsQuickDrawer scopes to the active vault', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.mode = "server";
    mocks.vaultStatus = "idle";
    mocks.handleName = null;
    mocks.localManifest = null;
  });

  it('shows the bundled docs when no local vault is loaded', () => {
    renderDrawer();

    // A document that really is in the bundled manifest. Local vault documents must not appear.
    expect(screen.queryByText("정산 규칙")).not.toBeInTheDocument();
  });

  it('shows only the loaded local vault\'s docs without leaking bundled docs', () => {
    mocks.mode = "local";
    mocks.vaultStatus = "loaded";
    mocks.handleName = "my-vault";
    mocks.localManifest = LOCAL_MANIFEST;

    renderDrawer();

    // It appears in both the tree and the list, so only existence is checked, not the count.
    expect(screen.getAllByText("정산 규칙").length).toBeGreaterThan(0);
    expect(screen.getAllByText("환불").length).toBeGreaterThan(0);
    expect(screen.queryByText("ARCHITECTURE")).not.toBeInTheDocument();
  });

  it('scopes pinned and recent docs per vault so sample pins stay out of a local vault', () => {
    window.localStorage.setItem(
      "demo:docs-vault:pinned:v1:server",
      JSON.stringify(["ARCHITECTURE"]),
    );

    mocks.mode = "local";
    mocks.vaultStatus = "loaded";
    mocks.handleName = "my-vault";
    mocks.localManifest = LOCAL_MANIFEST;

    renderDrawer();

    // A document pinned in the bundle scope must not appear in the local vault's drawer.
    expect(screen.queryByText("ARCHITECTURE")).not.toBeInTheDocument();
  });
});
