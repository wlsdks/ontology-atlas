import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { IntlProvider } from "use-intl";
import { afterEach, expect, it, vi } from "vitest";

import { askServeProgram } from "../../../../scripts/design/look/source-text-program.mjs";
import { TaxonomyProvider } from "@/features/taxonomy";
import { ToastProvider } from "@/shared/ui";
import { openAppDisk, type AppDisk } from "@/tests/helpers/app-disk";
import { renderInAppRouter } from "@/tests/helpers/app-router";
import { DiskVault, readDiskVault } from "@/tests/helpers/disk-vault";
import enMessages from "../../../../messages/en.json";
import { ProjectEditorPage } from "./ProjectEditorPage";

const PATH = "projects/shop.md";
const KEPT = `team_code: "007"   # ours
detail: Words of an older form
progress: 40
links: [ "Docs|https://docs.example" ]
screenshots: [front.png]
`;
const BODY = "\n# Shop\n\nTakes  orders.  \n\n\n- detail: in the body\n";
const HEAD = "kind: project\nslug: shop\ntitle: Shop\nuid: 0f8fad5b-d9cb-469f-a165-70867728950e\ncategory: planned\nstatus: idea\ndescription: Sells things\n";
const SHOP = `---\n${HEAD}${KEPT}---\n${BODY}`;
const DEPOT = "---\nkind: project\nslug: depot\ntitle: Depot\nuid: 5b1f3c1e-6a55-4f0e-9d7a-1c2b3d4e5f60\n---\n";

/** The folder behind the page's own writer, with each save of keys made by the app's Rust. */
function openDisk(): AppDisk {
  const disk = openAppDisk({ [PATH]: SHOP, "projects/depot.md": DEPOT });
  const { invoke } = (globalThis as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__;
  vi.stubGlobal("__TAURI_INTERNALS__", {
    invoke: async (command: string, args: Record<string, unknown>) => {
      if (command !== "vault_edit_frontmatter") return invoke(command, args);
      const path = `${String(args.slug)}.md`;
      const modifiedMs = (args.of as { seenAt: number }).seenAt;
      const answered = await askServeProgram({ command, slug: args.slug, text: disk.text(path), modifiedMs, expectedModifiedMs: modifiedMs, uid: crypto.randomUUID(), updates: args.updates, moveReferrers: false, files: {}, relation: null, heading: null, preview: false });
      if ("error" in answered) throw answered.error;
      const saved = answered.ok as { texts: Record<string, string>; reply: unknown };
      for (const [slug, text] of Object.entries(saved.texts)) disk.write(`${slug}.md`, text);
      return saved.reply;
    },
  });
  return disk;
}

async function openEditor(disk: AppDisk) {
  cleanup();
  await renderInAppRouter(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <ToastProvider>
        <DiskVault disk={disk} first={await readDiskVault(disk)}><TaxonomyProvider><ProjectEditorPage mode="edit" slug="shop" /></TaxonomyProvider></DiskVault>
      </ToastProvider>
    </IntlProvider>,
    { address: "/en/project/edit/" },
  );
  await screen.findByTestId("project-save-top");
}

async function save(disk: AppDisk): Promise<string> {
  const before = disk.text(PATH);
  fireEvent.click(screen.getByTestId("project-save-top"));
  await waitFor(() => expect(disk.text(PATH)).not.toBe(before));
  await screen.findByText(enMessages.settings.projectForm.actions.editNoticeStay);
  return disk.text(PATH)!;
}

const typed = (id: string) => ({
  set: (value: string) => fireEvent.change(document.getElementById(`project-field-${id}`)!, { target: { value } }),
  read: () => (document.getElementById(`project-field-${id}`) as HTMLInputElement).value,
});
const chosen = (id: string) => ({
  set: (name: string) => {
    fireEvent.click(document.getElementById(`project-field-${id}`)!);
    fireEvent.click(screen.getByRole("option", { name }));
  },
  read: () => document.getElementById(`project-field-${id}`)!.textContent ?? "",
});
const dependencies = {
  set: (name: string) => fireEvent.click(name ? screen.getByRole("button", { name: /Depot/ }) : screen.getByTestId("dependency-selected-depot")),
  read: () => (screen.queryByTestId("dependency-selected-depot") ? "Depot" : ""),
};
const hub = {
  set: (_: string) => fireEvent.click(screen.getByRole("checkbox")),
  read: () => ((screen.getByRole("checkbox") as HTMLInputElement).checked ? "yes" : ""),
};

afterEach(async () => {
  act(() => void toast.dismiss());
  await waitFor(() => expect(document.querySelector("[data-sonner-toast]")).toBeNull());
  vi.unstubAllGlobals();
});

/** The lines of the frontmatter for a key, a list's items included. */
const linesOf = (text: string, key: string) => text.split("\n---\n")[0]!.match(new RegExp(`^${key}:.*(?:\\n\\s+.*)*`, "m"))?.[0] ?? null;

it.each([
  ["display_en", typed("name-en"), "Corner Shop", /Corner Shop/],
  ["tags", typed("tags"), "retail, b2c", /retail[\s\S]*b2c/],
  ["stack", typed("stack"), "Rust, React", /Rust[\s\S]*React/],
  ["owner", typed("owner"), "Logistics: east", /Logistics: east/],
  ["icon", typed("icon"), "◆", /◆/],
  ["startedAt", typed("started-at"), "2026-04-12", /2026-04-12/],
  ["launchedAt", typed("launched-at"), "2026-05-01", /2026-05-01/],
  ["dependencies", dependencies, "Depot", /depot/],
  ["isHub", hub, "yes", /true/],
])("writes %s, shows it on reopening, and takes it out once emptied", async (key, field, value, line) => {
  const disk = openDisk();
  await openEditor(disk);
  expect(field.read()).toBe("");
  field.set(value);
  const filled = await save(disk);
  expect(linesOf(filled, key)).toMatch(line);
  expect(filled).toContain(KEPT);
  expect(filled.endsWith(`---\n${BODY}`)).toBe(true);

  await openEditor(disk);
  expect(field.read()).toBe(value);
  field.set("");
  expect(await save(disk)).toBe(SHOP);

  await openEditor(disk);
  expect(field.read()).toBe("");
});

it.each([
  ["title", typed("name"), "Corner shop"],
  ["description", typed("description"), "Sells more things"],
  ["category", chosen("category"), "In Progress"],
  ["status", chosen("status"), "Live"],
])("writes %s, which a project always states, and shows it on reopening", async (key, field, value) => {
  const disk = openDisk();
  await openEditor(disk);
  field.set(value);
  const filled = await save(disk);
  expect(linesOf(filled, key)).not.toBe(linesOf(SHOP, key));
  expect(filled).toContain(KEPT);
  expect(filled.endsWith(`---\n${BODY}`)).toBe(true);
  await openEditor(disk);
  expect(field.read()).toContain(value);
});
