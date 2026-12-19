import { useLayoutEffect, useState, type ComponentProps } from "react";
import {
  act,
  fireEvent,
  render as rtlRender,
  screen,
  waitFor,
  waitForElementToBeRemoved,
  within,
} from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@/entities/project";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import type { ProjectRow, RankProjectsReply, RankProjectsRequest } from "@/shared/lib/open-vault/open-vault-protocol";
import { FixedLocalVault, type FixedVault } from "@/tests/helpers/fixed-local-vault";
import enMessages from "../../../../messages/en.json";

const SEARCH_FAILED = enMessages.searchWidgets.projectSearch.searchFailed;

/**
 * The answering side stands in for Rust with canned replies: `canned` answers a query as written,
 * any other query keeps the cards whose name holds it. It answers at once unless `hold` is set,
 * refuses with `failWith`, and records every ranking.
 */
const answering = vi.hoisted(() => ({
  folder: "a",
  hold: false,
  failWith: null as string | null,
  canned: {} as Record<string, Array<Pick<ProjectRow, "project" | "field" | "source" | "text">>>,
  /** The projects of the snapshot Rust holds: the ones the palette was rendered with. */
  projects: [] as Project[],
  asked: [] as Array<{ request: RankProjectsRequest; answer: () => void; refuse: (code: string) => void }>,
}));

vi.mock("@/shared/lib/open-vault/tauri-open-vault", () => ({
  rankOpenVaultProjects: (request: RankProjectsRequest) =>
    new Promise<RankProjectsReply>((resolve, reject) => {
      const query = request.query.trim().toLowerCase();
      const rows =
        answering.canned[request.query]?.map((row) => ({ ...row, score: 3 })) ??
        answering.projects.flatMap((card, project) =>
          (request.isHub === undefined || request.isHub === Boolean(card.isHub)) && card.name.toLowerCase().includes(query)
            ? [{ project, score: 7, field: "name" as const, source: "name" as const, text: card.name }]
            : [],
        );
      const answer = () => resolve({ stamp: request.stamp, rows, total: rows.length });
      const refuse = (code: string) => reject(codedFailure(code));
      answering.asked.push({ request, answer, refuse });
      if (answering.failWith) refuse(answering.failWith);
      else if (!answering.hold) answer();
    }),
}));

vi.mock("@/entities/vault-session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/vault-session")>()),
  useVaultSessionIdentityScope: () => answering.folder,
}));

// The real state changes only with the insight, so the fake keeps one object per project list.
const revisionStates = new WeakMap<object, unknown>();
vi.mock("@/features/vault-ontology", () => ({
  useOntologyInsight: () => ({ insight: null }),
  useOpenVaultRevisionState: () => {
    const { projects } = answering;
    if (!revisionStates.has(projects)) {
      const revision = { identity: { openId: 1, revision: 1 }, nodes: [], documents: [], projects, renew: async () => false };
      revisionStates.set(projects, { status: "acknowledged", revision });
    }
    return revisionStates.get(projects);
  },
}));

const palette = await import("./SearchPalette");

/** The palette as a project page mounts it: Rust holds the folder's projects. */
function SearchPalette(props: ComponentProps<typeof palette.SearchPalette>) {
  holdProjects(props.projects);
  return <palette.SearchPalette {...props} />;
}

function holdProjects(projects: Project[]): void {
  answering.projects = projects;
}

beforeEach(() => {
  answering.folder = "a";
  answering.hold = false;
  answering.failWith = null;
  answering.canned = {};
  answering.asked.length = 0;
});

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn(), replace: vi.fn() }) };
});

vi.mock("@/features/taxonomy", () => ({
  useTaxonomy: () => ({
    categoryLabel: (id?: string) => id ?? "—",
    statusLabel: (id?: string) => id ?? "—",
    categories: [],
    statuses: [],
  }),
}));

beforeAll(() => {
  // Unimplemented in jsdom — used to scroll the active row.
  window.HTMLElement.prototype.scrollIntoView = () => {};
});

function render(ui: React.ReactElement) {
  return rtlRender(
    <FixedLocalVault vault={{ status: "idle", manifest: null } as unknown as FixedVault}>
      <IntlProvider locale="en" messages={enMessages}>
        {ui}
      </IntlProvider>
    </FixedLocalVault>,
  );
}

/** SearchPalette implements Escape, the Tab trap and trigger focus return itself; pinned here. */
function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open trigger
      </button>
      <SearchPalette
        open={open}
        onClose={() => setOpen(false)}
        projects={[]}
        onSelect={() => {}}
      />
    </>
  );
}

describe("SearchPalette", () => {
  it('renders as role=dialog when open', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "open trigger" }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it('closes on Escape and unmounts after the exit animation', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "open trigger" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });

    // The exit unmounts only after the spring plays through (AnimatePresence).
    await waitForElementToBeRemoved(() => screen.queryByRole("dialog"));
  });

  it('accepts Escape during the visible mount before passive effects', () => {
    const close = vi.fn();
    function ImmediateEscape() {
      useLayoutEffect(() => {
        expect(document.querySelector('#project-search-input')).not.toBeNull();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }, []);
      return null;
    }
    render(<><SearchPalette open onClose={close} projects={[]} onSelect={() => {}} /><ImmediateEscape /></>);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('puts the cursor in its search field as it opens', () => {
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "open trigger" });
    trigger.focus();
    fireEvent.click(trigger);
    expect(document.querySelector('input[name="project-search"]')).toHaveFocus();
  });

  it('returns focus to the trigger when closed', async () => {
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "open trigger" });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.keyDown(window, { key: "Escape" });

    await waitForElementToBeRemoved(() => screen.queryByRole("dialog"));

    // AnimatePresence removes the dialog before every effect cleanup finishes, so under load focus
    // returns one tick later.
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('marks the scrim and panel with data-overlay-spring', () => {
    render(
      <SearchPalette open onClose={() => {}} projects={[]} onSelect={() => {}} />,
    );

    expect(
      document.querySelectorAll('[data-overlay-spring="true"]').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("labels the field Rust says matched, its name or its stack", async () => {
    const cart = {
      slug: "cart",
      name: "장바구니",
      description: "",
      tags: [],
      stack: ["React"],
      links: [],
      dependencies: [],
      screenshots: [],
      createdAt: new Date("2026-04-01T00:00:00Z"),
      updatedAt: new Date("2026-04-20T00:00:00Z"),
    } as unknown as Project;
    answering.canned = {
      "ㅈㅂㄱㄴ": [{ project: 0, field: "name", source: "name", text: "장바구니" }],
      react: [{ project: 0, field: "summary", source: "stack", text: "React" }],
    };
    render(<SearchPalette open onClose={() => {}} projects={[cart]} onSelect={() => {}} />);
    const input = screen.getByRole("textbox", { name: "Project search" });
    const row = () => screen.getByRole("option", { name: /장바구니/ });

    fireEvent.change(input, { target: { value: "ㅈㅂㄱㄴ" } });
    await waitFor(() => expect(within(row()).getByText("Name")).toBeInTheDocument());

    fireEvent.change(input, { target: { value: "react" } });
    await waitFor(() => expect(within(row()).getByText("Stack")).toBeInTheDocument());
  });

  it("marks the part of the name that Korean initials matched, in the answer's rows only", async () => {
    answering.hold = true;
    answering.canned = { "ㅈㅂㄱㄴ": [{ project: 0, field: "name", source: "name", text: "장바구니 담기" }] };
    const cart = { slug: "cart", name: "장바구니 담기", description: "", tags: [], stack: [], updatedAt: new Date() };
    render(<SearchPalette open onClose={() => {}} projects={[cart as unknown as Project]} onSelect={() => {}} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Project search" }), { target: { value: "ㅈㅂㄱㄴ" } });

    // The recent list it was typed over stays until the answer, the same project among it: a row that
    // answers nothing yet, so it carries no mark.
    const option = () => screen.getByRole("option", { name: /장바구니/ });
    expect(option().querySelector("mark")).toBeNull();
    expect(screen.getByTestId("project-search-list")).not.toHaveAttribute("data-answered-query");

    await act(async () => answering.asked.at(-1)?.answer());
    expect(screen.getByTestId("project-search-list")).toHaveAttribute("data-answered-query", "ㅈㅂㄱㄴ");
    expect(within(option()).getByText("장바구니").tagName).toBe("MARK");
  });
});

/**
 * Everything drawn belongs to the last answer: while a newer query is out the rows stay, the wait
 * is named after 400 ms, Enter is remembered, a failure is held with a way to ask again.
 */
describe("SearchPalette while Rust answers", () => {
  const copy = enMessages.searchWidgets.projectSearch;
  const card = (slug: string, name: string, day: number) =>
    ({ slug, name, description: "", tags: [], stack: [], updatedAt: new Date(Date.UTC(2026, 3, day)) }) as unknown as Project;
  const projects = [card("cart", "Cart", 1), card("checkout", "Checkout", 2), card("catalog", "Catalog", 3)];
  const field = () => screen.getByRole("textbox", { name: "Project search" });
  const list = () => screen.getByTestId("project-search-list");
  const status = () => screen.getByTestId("project-search-status");
  const options = () => within(list()).queryAllByRole("option").map((row) => row.id);
  const lastAsked = () => answering.asked.at(-1)!;

  function renderPalette(onSelect = vi.fn()) {
    render(<SearchPalette open onClose={() => {}} projects={projects} onSelect={onSelect} />);
    return onSelect;
  }

  async function typeAndSettle(value: string) {
    fireEvent.change(field(), { target: { value } });
    await waitFor(() => expect(list()).toHaveAttribute("aria-busy", "false"));
  }

  it("keeps the answered rows while a newer query is out, and never draws an older reply after it", async () => {
    renderPalette();
    await typeAndSettle("c");
    answering.hold = true;
    fireEvent.change(field(), { target: { value: "ca" } });
    fireEvent.change(field(), { target: { value: "che" } });

    expect(list()).toHaveAttribute("data-answered-query", "c");
    expect(list()).toHaveAttribute("aria-busy", "true");
    expect(options()).toHaveLength(3);
    expect(screen.queryByText(copy.headingRecent)).toBeNull();

    const [older, newer] = answering.asked.slice(-2);
    await act(async () => newer?.answer());
    await act(async () => older?.answer());
    expect(list()).toHaveAttribute("data-answered-query", "che");
    expect(options()).toEqual(["search-result-project-checkout"]);
  });

  it("names the wait in the count's place at 400 ms from falling behind, unmoved by a later key", async () => {
    vi.useFakeTimers();
    try {
      renderPalette();
      answering.hold = true;
      fireEvent.change(field(), { target: { value: "c" } });
      act(() => vi.advanceTimersByTime(300));
      fireEvent.change(field(), { target: { value: "ca" } });
      act(() => vi.advanceTimersByTime(99));
      expect(screen.queryByTestId("project-search-pending")).toBeNull();
      expect(status()).toHaveTextContent(/^$/);
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByTestId("project-search-pending")).toHaveTextContent(copy.searching);
      expect(status()).toHaveTextContent(copy.searching);
      await act(async () => lastAsked().answer());
      expect(screen.queryByTestId("project-search-pending")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  describe("Enter pressed before the answer", () => {
    it("opens the first row of the answer once it arrives, and nothing before", async () => {
      const onSelect = renderPalette();
      answering.hold = true;
      fireEvent.change(field(), { target: { value: "che" } });
      fireEvent.keyDown(window, { key: "Enter" });
      expect(onSelect).not.toHaveBeenCalled();
      await act(async () => lastAsked().answer());
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith("checkout");
    });

    it("is forgotten on the next key", async () => {
      const onSelect = renderPalette();
      answering.hold = true;
      fireEvent.change(field(), { target: { value: "che" } });
      fireEvent.keyDown(window, { key: "Enter" });
      fireEvent.keyDown(window, { key: "c" });
      await act(async () => lastAsked().answer());
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("opens a held row picked by arrow at once", async () => {
      const onSelect = renderPalette();
      await typeAndSettle("c");
      answering.hold = true;
      fireEvent.change(field(), { target: { value: "ca" } });
      fireEvent.keyDown(window, { key: "ArrowDown" });
      fireEvent.keyDown(window, { key: "Enter" });
      expect(onSelect).toHaveBeenCalledWith("checkout");
    });

    it("ignores an Enter that ends an IME composition", async () => {
      const onSelect = renderPalette();
      answering.hold = true;
      fireEvent.change(field(), { target: { value: "che" } });
      fireEvent.keyDown(window, { key: "Enter", isComposing: true });
      await act(async () => lastAsked().answer());
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("opens nothing when the answer is a failure or has no rows", async () => {
      const onSelect = renderPalette();
      answering.hold = true;
      fireEvent.change(field(), { target: { value: "che" } });
      fireEvent.keyDown(window, { key: "Enter" });
      await act(async () => lastAsked().refuse("search-failed"));
      fireEvent.change(field(), { target: { value: "zzz" } });
      fireEvent.keyDown(window, { key: "Enter" });
      await act(async () => lastAsked().answer());
      answering.hold = false;
      await typeAndSettle("che");
      expect(onSelect).not.toHaveBeenCalled();
    });
  });

  it("says a failure in words until the next answer, asking once per input", async () => {
    renderPalette();
    answering.failWith = "search-failed";
    fireEvent.change(field(), { target: { value: "che" } });
    const failed = await screen.findByTestId("project-search-failed");
    expect(failed).toHaveAttribute("data-code", "search-failed");
    expect(failed).toHaveTextContent(SEARCH_FAILED);
    expect(failed).not.toHaveTextContent("search-failed");
    expect(answering.asked).toHaveLength(1);
    expect(options()).toEqual([]);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(status()).toHaveTextContent(SEARCH_FAILED);

    answering.failWith = null;
    answering.hold = true;
    fireEvent.change(field(), { target: { value: "chec" } });
    expect(answering.asked).toHaveLength(2);
    expect(screen.getByTestId("project-search-failed")).toBeInTheDocument();
    await act(async () => lastAsked().answer());
    expect(screen.queryByTestId("project-search-failed")).toBeNull();
    expect(options()).toEqual(["search-result-project-checkout"]);
  });

  it("asks once more on Search again and puts focus back in the field", async () => {
    renderPalette();
    answering.failWith = "search-failed";
    fireEvent.change(field(), { target: { value: "che" } });
    const again = await screen.findByTestId("project-search-again");
    answering.failWith = null;
    again.focus();
    fireEvent.click(again);
    expect(answering.asked).toHaveLength(2);
    expect(document.activeElement).toBe(field());
    await waitFor(() => expect(options()).toEqual(["search-result-project-checkout"]));
  });

  it("drops the answered rows in the commit the folder changes", async () => {
    const palette = () => (
      <FixedLocalVault vault={{ status: "idle", manifest: null } as unknown as FixedVault}>
        <IntlProvider locale="en" messages={enMessages}>
          <SearchPalette open onClose={() => {}} projects={projects} onSelect={() => {}} />
        </IntlProvider>
      </FixedLocalVault>
    );
    const view = rtlRender(palette());
    await typeAndSettle("che");
    answering.hold = true;
    answering.folder = "b";
    view.rerender(palette());
    expect(list()).not.toHaveAttribute("data-answered-query");
    expect(document.querySelectorAll("mark")).toHaveLength(0);
    expect(screen.queryByText("zzz")).toBeNull();
    await act(async () => lastAsked().answer());
    expect(list()).toHaveAttribute("data-answered-query", "che");
    expect(options()).toEqual(["search-result-project-checkout"]);
  });

  it("asks for the chosen layer, so the cut to twenty rows never hides its projects", async () => {
    renderPalette();
    await typeAndSettle("c");
    fireEvent.click(screen.getByRole("tab", { name: copy.layerHub }));
    await waitFor(() => expect(lastAsked().request).toMatchObject({ query: "c", isHub: true, limit: 20 }));
    fireEvent.click(screen.getByRole("tab", { name: copy.layerNode }));
    await waitFor(() => expect(lastAsked().request.isHub).toBe(false));
  });

  it("speaks in one status region, saying nothing while behind under 400 ms", async () => {
    renderPalette();
    await typeAndSettle("c");
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(status()).toHaveTextContent("3");
    answering.hold = true;
    fireEvent.change(field(), { target: { value: "zzz" } });
    expect(status()).toHaveTextContent(/^$/);
    await act(async () => lastAsked().answer());
    expect(status()).toHaveTextContent("zzz");
  });
});

describe("SearchPalette with a folder open", () => {
  const invoice = {
    slug: "capabilities/invoice",
    path: "capabilities/invoice.md",
    title: "청구서 발행",
    description: "",
    tags: [],
    frontmatter: { kind: "capability" },
    linksOut: [],
  };

  it("finds a document of the open folder by its title and links to its reader", async () => {
    rtlRender(
      <FixedLocalVault vault={{ status: "loaded", manifest: { docs: [invoice] } } as unknown as FixedVault}>
        <IntlProvider locale="en" messages={enMessages}>
          <SearchPalette open onClose={() => {}} projects={[]} onSelect={() => {}} />
        </IntlProvider>
      </FixedLocalVault>,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Project search" }), { target: { value: "청구서 발행" } });
    const row = await waitFor(() => {
      const found = document.getElementById("search-result-doc-capabilities/invoice");
      expect(found).not.toBeNull();
      return found!;
    });
    expect(row).toHaveTextContent("청구서 발행");
    expect(row.getAttribute("href")).toBe("/docs/?slug=capabilities%2Finvoice");
  });
});
