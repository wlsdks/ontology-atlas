import { render, screen, within } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import enMessages from "../../../../messages/en.json";
import { ProjectSelectorPage } from "./ProjectSelectorPage";

// Feeds excerpt-shaped copy through the entity layer's fallback; the card must never show it.
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

vi.mock("@/features/project-data-source", () => ({
  useSelectedProjectSlug: () => null,
  useProjects: () => ({
    projects: [
      {
        slug: "ontology-atlas",
        name: "ontology-atlas",
        description:
          "정체성 (2026-07): agent-native, human-sovereign. 에이전트를 위한 메모리가 아니라...",
        tags: [],
        stack: [],
        links: [],
        dependencies: [],
        screenshots: [],
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-07-17T00:00:00.000Z"),
      },
    ],
    loaded: true,
    error: null,
    mode: "no-folder",
  }),
  useVaultDocs: () => [
    {
      slug: "ontology-atlas",
      path: "docs/ontology/project.md",
      title: "ontology-atlas",
      tags: [],
      frontmatter: { kind: "project" },
      headings: [],
      excerpt: "정체성 (2026-07): agent-native, human-sovereign. 에이전트를 위한 메모리가 아니라...",
      wordCount: 0,
      updatedAt: "2026-07-17T00:00:00.000Z",
      linksOut: [],
    },
  ],
}));

vi.mock("@/features/vault-ontology", () => ({
  useOntologyInsight: () => ({ insight: { nodes: [], edges: [] } }),
}));

vi.mock("@/entities/vault-session/model/vault-provider/LocalVaultProvider", async (importOriginal) => {
  const readVault = () => ({ agentActivityStatus: undefined });
  return {
    ...(await importOriginal<typeof import("@/entities/vault-session/model/vault-provider/LocalVaultProvider")>()),
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});
vi.mock("@/entities/vault-session/model/vault-source/use-data-source-mode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/vault-session/model/vault-source/use-data-source-mode")>()),
  useDataSourceMode: () => "no-folder",
}));


vi.mock("@/widgets/app-settings-menu", () => ({
  AppSettingsMenu: () => <button type="button" data-testid="app-settings-trigger-stub" />,
}));

vi.mock("@/widgets/app-nav-rail", () => ({
  useNavRailSettingsSlot: () => {},
}));

function renderPage() {
  render(
    <IntlProvider locale="en" messages={enMessages}>
      <ProjectSelectorPage />
    </IntlProvider>,
  );
}

describe("ProjectSelectorPage card description without frontmatter description", () => {
  it("falls back to the neutral empty-state copy, never the raw excerpt/entity description", () => {
    renderPage();
    const card = screen.getByTestId("project-selector-card");
    expect(within(card).getByText("This project doesn't have a description yet.")).toBeInTheDocument();
    expect(within(card).queryByText(/agent-native, human-sovereign/)).not.toBeInTheDocument();
  });
});
