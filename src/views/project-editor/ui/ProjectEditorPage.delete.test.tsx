import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useLocation } from "@tanstack/react-router";
import { IntlProvider } from "use-intl";
import { toast } from "sonner";
import { afterEach, expect, it, vi } from "vitest";

import { TaxonomyProvider } from "@/features/taxonomy";
import { ToastProvider } from "@/shared/ui";
import { openAppDisk, type AppDisk } from "@/tests/helpers/app-disk";
import { renderInAppRouter } from "@/tests/helpers/app-router";
import { DiskVault, readDiskVault, readDiskVaultAgain } from "@/tests/helpers/disk-vault";
import { checkNoteTextIn } from "@/tests/helpers/text-commands";
import enMessages from "../../../../messages/en.json";
import { ProjectEditorPage } from "./ProjectEditorPage";

const PATH = "projects/shop.md";
const OTHER = "---\nkind: project\nslug: other\ntitle: Other\nuid: 5b1f3c1e-6a55-4f0e-9d7a-1c2b3d4e5f60\n---\n";
const SHOP = "---\r\nkind: project\r\nslug: shop\r\ntitle: 온라인 상점\r\nuid: 0f8fad5b-d9cb-469f-a165-70867728950e\r\n---\r\n\r\n# 온라인 상점\r\n\r\n주문을 받는다.  \r\n";
const EDITOR = "/en/project/edit/";
const MADE_PATH = "projects/depot.md";
const MADE = "---\nkind: project\nslug: depot\ntitle: Depot\nuid: 7c9e6679-7425-40de-944b-e07fc1f90ae7\n---\n\n# Depot\n";
const CREATOR = "/en/project/new/";

function Screen() {
  const { pathname } = useLocation();
  if (pathname === CREATOR) return <ProjectEditorPage mode="create" />;
  return pathname === EDITOR ? <ProjectEditorPage mode="edit" slug="shop" /> : <p>Project list</p>;
}

async function openEditor(shop: string, address = EDITOR) {
  const disk = openAppDisk({ [PATH]: shop, "projects/other.md": OTHER });
  const { invoke } = (globalThis as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__;
  vi.stubGlobal("__TAURI_INTERNALS__", {
    invoke: async (command: string, args: Record<string, unknown>) => {
      if (command === "vault_edit_check_text") return checkNoteTextIn({}, args);
      if (command === "vault_edit_slug") return "depot";
      if (command === "vault_edit_new_file") {
        disk.write(MADE_PATH, MADE);
        return { slug: "projects/depot", path: MADE_PATH, text: MADE };
      }
      return invoke(command, args);
    },
  });
  const { router } = await renderInAppRouter(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <ToastProvider>
        <DiskVault disk={disk} first={await readDiskVault(disk)}><TaxonomyProvider><Screen /></TaxonomyProvider></DiskVault>
      </ToastProvider>
    </IntlProvider>,
    { address },
  );
  return { disk, router };
}

async function pressDelete() {
  fireEvent.click(await screen.findByTestId("project-delete"));
  fireEvent.click(await screen.findByTestId("project-delete-confirm"));
}

async function deleteShop(shop: string) {
  const opened = await openEditor(shop);
  await pressDelete();
  await screen.findByText("Project list");
  const notice = await screen.findByText("Project deleted");
  // One taken down is marked a frame later and fades with its button still there to press.
  await act(() => new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next))));
  expect(notice.closest("[data-sonner-toast]")).toHaveAttribute("data-removed", "false");
  expect(opened.disk.text(PATH)).toBeUndefined();
  return opened;
}

const pressUndo = async () => fireEvent.click(await screen.findByRole("button", { name: "Undo" }));

afterEach(async () => {
  // Notices outlive a rendered page, and so would outlive a test.
  act(() => void toast.dismiss());
  await waitFor(() => expect(document.querySelector("[data-sonner-toast]")).toBeNull());
  vi.unstubAllGlobals();
});

it.each([
  ["Windows line endings and Korean text", SHOP],
  ["no uid", SHOP.replace(/uid: .*\r\n/, "")],
  ["a byte order mark", `\uFEFF${SHOP}`],
])("gives a deleted project with %s its bytes back from the notice that outlives the page", async (_, shop) => {
  const { disk } = await deleteShop(shop);
  await pressUndo();
  await screen.findByText("Undid the change to “온라인 상점”. The file is back as it was.");
  expect(disk.bytes(PATH)).toEqual(new TextEncoder().encode(shop));
});

it.each([
  ["stands at the path by then", (disk: AppDisk) => disk.write(PATH, "an agent's words"), "Not undone: the file changed on disk after that change."],
  [
    "lands there as Undo writes",
    (disk: AppDisk) => disk.before(({ command }) => { if (command === "write_vault_text_file") disk.write(PATH, "an agent's words"); }),
    "Could not undo. The file is unchanged.",
  ],
])("keeps a file that %s, and says nothing was undone", async (_, agentWrites, refusal) => {
  const { disk } = await deleteShop(SHOP);
  agentWrites(disk);
  await pressUndo();
  await screen.findByText(refusal);
  expect(disk.text(PATH)).toBe("an agent's words");
});

it("takes Undo pressed twice, after leaving and coming back, for one", async () => {
  const { disk, router } = await deleteShop(SHOP);
  await router.navigate({ to: "/en/library/" as never });
  await router.navigate({ to: "/en/projects/" as never });
  const undo = await screen.findByRole("button", { name: "Undo" });
  fireEvent.click(undo);
  fireEvent.click(undo);
  await screen.findByText(/^Undid the change/);
  expect(disk.text(PATH)).toBe(SHOP);
  expect(disk.calls.filter(({ command, path }) => command === "write_vault_text_file" && path === PATH)).toHaveLength(1);
});

it("refuses to delete a project that changed since the page read it, and stays on the page", async () => {
  const { disk } = await openEditor(SHOP);
  await screen.findByTestId("project-delete");
  disk.write(PATH, `${SHOP}an agent's line\r\n`);
  await pressDelete();
  await screen.findByText(/^Not deleted: the file changed/);
  await waitFor(() => expect(screen.getByTestId("project-delete")).toBeEnabled());
  expect(disk.text(PATH)).toBe(`${SHOP}an agent's line\r\n`);
  expect(screen.queryByText("Project list")).toBeNull();
});

it("refuses to delete a project that an agent changed while the question stood open", async () => {
  const { disk } = await openEditor(SHOP);
  fireEvent.click(await screen.findByTestId("project-delete"));
  const confirm = await screen.findByTestId("project-delete-confirm");
  disk.write(PATH, `${SHOP}an agent's line\r\n`);
  await act(() => readDiskVaultAgain());
  fireEvent.click(confirm);
  await screen.findByText(/^Not deleted: the file changed/);
  expect(disk.text(PATH)).toBe(`${SHOP}an agent's line\r\n`);
});

async function createDepot() {
  const opened = await openEditor(SHOP, CREATOR);
  fireEvent.change(await screen.findByTestId("project-input-name"), { target: { value: "Depot" } });
  fireEvent.change(screen.getByTestId("project-input-description"), { target: { value: "Keeps the stock" } });
  await waitFor(() => expect(screen.getByText("depot")).toBeInTheDocument());
  fireEvent.click(screen.getByTestId("project-save"));
  await screen.findByText("\"Depot\" created");
  await screen.findByText("Project list");
  expect(opened.disk.text(MADE_PATH)).toBe(MADE);
  return opened;
}

it("takes a project just made away again from its notice, after the page that made it is gone", async () => {
  const { disk } = await createDepot();
  await pressUndo();
  await screen.findByText("Removed the new file of “Depot”.");
  expect(disk.text(MADE_PATH)).toBeUndefined();
});

it("leaves a project just made alone once somebody wrote in it", async () => {
  const { disk } = await createDepot();
  disk.write(MADE_PATH, `${MADE}an agent's words`);
  await pressUndo();
  await screen.findByText("Not undone: the file changed on disk after that change.");
  expect(disk.text(MADE_PATH)).toBe(`${MADE}an agent's words`);
});
