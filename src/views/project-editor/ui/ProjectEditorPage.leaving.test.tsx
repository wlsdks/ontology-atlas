import { act, fireEvent, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { useRouterState } from "@tanstack/react-router";
import { beforeEach, expect, it, vi } from "vitest";

import type { Project } from "@/entities/project";
import { TaxonomyProvider } from "@/features/taxonomy";
import { ToastProvider } from "@/shared/ui";
import { addressOf, renderInAppRouter } from "@/tests/helpers/app-router";
import { FixedLocalVault } from "@/tests/helpers/fixed-local-vault";
import enMessages from "../../../../messages/en.json";
import { ProjectEditorPage } from "./ProjectEditorPage";

/** The page with its real form under a real router: what stays typed when a person moves inside the app. */

const source = vi.hoisted(() => ({ projects: [] as unknown[], updateProject: vi.fn(), createProject: vi.fn() }));
vi.mock("@/features/project-data-source", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/project-data-source")>()),
  useProjects: () => ({ projects: source.projects, loaded: true, error: null, mode: "local" }),
  useProjectMutations: () => ({
    createProject: source.createProject,
    updateProject: source.updateProject,
    deleteProject: vi.fn(),
    canCreate: true,
    canEdit: true,
    canDelete: true,
    mode: "local",
  }),
}));

// Rust makes the bare name of a title; here it is the lower-case form.
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-edit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/vault-folder/native-vault/tauri-vault-edit")>()),
  editorSlug: async (title: string) => title.trim().toLowerCase().replace(/\s+/g, "-"),
}));

const project: Project = {
  slug: "checkout",
  name: "Checkout",
  description: "Takes a payment.",
  tags: [],
  stack: [],
  links: [],
  dependencies: [],
  screenshots: [],
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-07-17T00:00:00.000Z"),
};

function Screen() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  if (pathname.includes("/project/new/")) return <ProjectEditorPage mode="create" />;
  if (pathname.includes("/project/edit/")) return <ProjectEditorPage mode="edit" slug="checkout" />;
  return <main data-testid="another-screen" />;
}

async function openAt(address: string) {
  const { router } = await renderInAppRouter(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <ToastProvider notificationsLabel="Notifications">
        <FixedLocalVault vault={{ manifest: null }}>
          <TaxonomyProvider>
            <Screen />
          </TaxonomyProvider>
        </FixedLocalVault>
      </ToastProvider>
    </IntlProvider>,
    { address },
  );
  return {
    router,
    goTo: (href: string) => act(async () => { await router.navigate({ href }); }),
  };
}

const nameField = () => document.querySelector<HTMLInputElement>("#project-field-name")!;
const descriptionField = () => document.querySelector<HTMLTextAreaElement>("#project-field-description")!;

beforeEach(() => {
  vi.clearAllMocks();
  source.projects = [project];
});

it("holds a new project's typed fields while the person looks at another screen", async () => {
  const { goTo } = await openAt("/en/project/new/");
  fireEvent.change(nameField(), { target: { value: "Refunds" } });
  fireEvent.change(descriptionField(), { target: { value: "Returns the money." } });

  await goTo("/en/topology/");
  await screen.findByTestId("another-screen");
  await goTo("/en/project/new/");

  expect(nameField()).toHaveValue("Refunds");
  expect(descriptionField()).toHaveValue("Returns the money.");
});

it("holds an edited description while the person looks at another screen", async () => {
  const { goTo } = await openAt("/en/project/edit/");
  expect(descriptionField()).toHaveValue("Takes a payment.");
  fireEvent.change(descriptionField(), { target: { value: "Takes a payment once." } });

  await goTo("/en/topology/");
  await goTo("/en/project/edit/");

  expect(descriptionField()).toHaveValue("Takes a payment once.");
});

it("moves to the project's page when View detail page is pressed", async () => {
  const { router } = await openAt("/en/project/edit/");
  await act(async () => {
    fireEvent.click(screen.getByRole("link", { name: /detail page/i }));
  });
  expect(addressOf(router)).toContain("checkout");
  expect(addressOf(router)).not.toContain("/project/edit/");
});
