import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

import { FolderScreen } from "./FolderScreen";

type Shape = { map: boolean; wiki: boolean; organization: boolean; organizationDocuments: boolean; sources: boolean };
const NONE: Shape = { map: false, wiki: false, organization: false, organizationDocuments: false, sources: false };
const CODE = { name: "code", shape: { ...NONE, map: true } };
const FRESH = { name: "fresh", shape: { ...NONE, organization: true } };
const TYPED = { name: "typed", shape: { ...NONE, organization: true, organizationDocuments: true } };
const WIKI = { name: "wiki", shape: { ...NONE, wiki: true } };

const seen = vi.hoisted(() => ({
  folder: null as { name: string; shape: object } | null,
  pathname: "/",
  entry: "1",
  opened: [] as string[],
  said: [] as string[],
  isNewlyMade: false,
}));
vi.mock("use-intl", () => ({ useTranslations: () => (key: string, values?: { folder: string; page: string }) => (values ? `${values.folder} > ${values.page}` : key) }));
vi.mock("@/entities/vault-session", () => ({
  useLocalVaultState: () => ({ example: false, isNewlyMade: seen.isNewlyMade, status: seen.folder ? "loaded" : "loading", handle: seen.folder && { name: seen.folder.name }, manifest: seen.folder }),
}));
vi.mock("@/shared/lib/vault-folder/folder-contents", () => ({ contentsOfFolder: (manifest: { shape: object }) => manifest }));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", async (original) => ({ ...(await original<object>()), getTauriVaultRootPath: () => undefined }));
vi.mock("@/shared/ui", async (original) => ({ ...(await original<object>()), useToast: () => ({ show: (text: string) => { seen.said.push(text); } }) }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<object>()),
  useNavigate: () => ({ to }: { to: string }) => { seen.opened.push(to.replace("/$locale", "")); },
  useRouterState: ({ select }: { select: (state: unknown) => unknown }) => select({ location: { pathname: seen.pathname, state: { __TSR_key: seen.entry } } }),
}));

const view = (busy?: ReadonlySet<"automations">) => <FolderScreen pathname={seen.pathname.replace(/^\/en/, "").replace(/(.)\/$/, "$1")} busy={busy}>the screen</FolderScreen>;

/** Stands on `pathname` in `from`, then changes to `to` with the opening pane between, as the shell does. */
function change(from: typeof CODE, pathname: string, to: typeof CODE, busy?: ReadonlySet<"automations">) {
  Object.assign(seen, { folder: from, pathname, entry: "1" });
  render(view()).unmount();
  seen.folder = to;
  return render(view(busy));
}

beforeEach(() => {
  clearArrivalMemory();
  Object.assign(seen, { opened: [], said: [], isNewlyMade: false });
});

describe("FolderScreen", () => {
  it.each([
    [CODE, "/en/automations/", FRESH, "teach"], [CODE, "/en/library/", FRESH, "teach"], [CODE, "/en/topology/", FRESH, "teach"], [TYPED, "/en/today/", FRESH, "teach"],
    [CODE, "/en/architecture/", FRESH, "teach"], [CODE, "/en/", FRESH, "teach"], [CODE, "/en/projects/", TYPED, "today"],
    [CODE, "/en/library/", TYPED, "today"], [CODE, "/en/topology/", TYPED, "today"],
    [TYPED, "/en/today/", CODE, "topology"], [TYPED, "/en/automations/", CODE, "topology"], [FRESH, "/en/teach/", CODE, "topology"],
    [TYPED, "/en/today/", WIKI, "library"], [CODE, "/en/architecture/", WIKI, "library"],
  ])("from %j at %s into %j opens its first screen and names it once", (from, pathname, to, landing) => {
    change(from, pathname, to);
    expect(screen.queryByText("the screen")).toBeNull();
    expect(seen.opened).toEqual([`/${landing}/`]);
    expect(seen.said).toEqual([`${to.name} > ${landing === "topology" ? "map" : landing}`]);
  });

  it.each([
    [CODE, "/en/git/", FRESH], [CODE, "/en/automations/", TYPED], [FRESH, "/en/organization/", TYPED], [CODE, "/en/topology/", { ...CODE, name: "other" }], [CODE, "/en/projects/", { ...CODE, name: "other" }],
    [CODE, "/en/topology/", WIKI],
  ])("from %j at %s into %j keeps a screen the new rail draws", (from, pathname, to) => {
    change(from, pathname, to);
    expect(screen.getByText("the screen")).toBeInTheDocument();
    expect(seen.opened).toEqual([]);
  });

  it("opens the first screen of a folder made just now without a word: it had no other screen", () => {
    seen.isNewlyMade = true;
    change(CODE, "/en/topology/", FRESH);
    expect(seen.opened).toEqual(["/teach/"]);
    expect(seen.said).toEqual([]);
  });

  it("keeps Automations while its tile is back for a run", () => {
    change(TYPED, "/en/automations/", CODE, new Set(["automations"] as const));
    expect(seen.opened).toEqual([]);
  });

  it("keeps a screen opened by its key in the same folder, and says nothing when a folder opens first", () => {
    Object.assign(seen, { folder: FRESH, pathname: "/en/today/", entry: "9" });
    const shown = render(view());
    shown.rerender(view());
    expect(screen.getByText("the screen")).toBeInTheDocument();
    expect(seen.said).toEqual([]);
  });

  it("answers Back to a screen of the folder before, and not a new visit to it", () => {
    Object.assign(seen, { folder: CODE, pathname: "/en/architecture/", entry: "1" });
    render(view()).unmount();
    Object.assign(seen, { folder: FRESH, entry: "2" });
    render(view()).unmount();
    expect(seen.opened).toEqual([]);
    seen.entry = "1";
    render(view());
    expect(seen.opened).toEqual(["/teach/"]);
  });
});
