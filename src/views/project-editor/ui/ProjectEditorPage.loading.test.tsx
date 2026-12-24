import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { hasUnsavedText, moveDropsUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import { FixedLocalVault } from "@/tests/helpers/fixed-local-vault";
import { ProjectEditorPage } from "./ProjectEditorPage";

const mocks = vi.hoisted(() => ({
  loaded: false,
  projects: [] as never[],
  router: {
    push: vi.fn(),
    replace: vi.fn(),
  },
}));

vi.mock("use-intl", () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder(mocks.router) };
});

vi.mock("@/features/project-edit", () => ({
  ProjectForm: ({ onDirtyChange, onCancel }: { onDirtyChange: (dirty: boolean) => void; onCancel: () => void }) => <div data-testid="project-form">
    <button onClick={() => onDirtyChange(true)}>Change field</button>
    <button onClick={onCancel}>Cancel form</button>
  </div>,
}));

vi.mock("@/features/project-data-source", () => ({
  ProjectStaticModeError: class ProjectStaticModeError extends Error {},
  useProjects: () => ({
    projects: mocks.projects,
    loaded: mocks.loaded,
    error: null,
    mode: "local",
  }),
  useProjectMutations: () => ({
    createProject: vi.fn(),
    updateProject: vi.fn(),
    deleteProject: vi.fn(),
    canCreate: true,
    canEdit: true,
    canDelete: true,
    mode: "local",
  }),
}));

vi.mock("@/entities/vault-session/model/local-vault/vault-identity-guards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/vault-session/model/local-vault/vault-identity-guards")>()),
  VaultConflictError: class VaultConflictError extends Error {},
}));
vi.mock("@/features/docs-vault-local", () => ({
  OpenVaultCta: ({ testId }: { testId: string }) => <button type="button" data-testid={testId} />,
}));

vi.mock("@/shared/lib/public-pages/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

/* Only `useToast` is stubbed; replacing the whole barrel breaks on the next export the page uses. */
vi.mock("@/shared/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ui")>()),
  useToast: () => ({ show: vi.fn() }),
}));

async function mountEditableProject(returnTo = '/project/fallback/?slug=project') {
  vi.clearAllMocks();
  mocks.loaded = true;
  mocks.projects = [{ slug: 'project', name: 'Project', tags: [], stack: [], links: [], dependencies: [] }] as never[];
  render(<FixedLocalVault vault={{ manifest: null, fileHandles: new Map() }}><ProjectEditorPage mode="edit" slug="project" returnTo={returnTo} /></FixedLocalVault>);
  await screen.findByTestId('project-form');
}

it('says that edits are unsaved, for the question above every screen to ask about', async () => {
  await mountEditableProject();
  expect(hasUnsavedText()).toBe(false);
  fireEvent.click(screen.getByText('Change field'));
  expect(moveDropsUnsavedText({ pathname: '/en/project/fallback/', search: { slug: 'project' } }, { pathname: '/en/project/fallback/', search: { slug: 'other' } })).toBe(true);
});

it.each([
  ['goes back to the project that opened it', '/project/fallback/?slug=project', '/project/fallback/?slug=project'],
  ['goes to the project list when the return address leaves the app', '//example.com/topology', '/projects/'],
])('Cancel %s', async (_, returnTo, address) => {
  await mountEditableProject(returnTo);
  fireEvent.click(screen.getByText('Cancel form'));
  expect(mocks.router.push).toHaveBeenCalledExactlyOnceWith(address);
});
