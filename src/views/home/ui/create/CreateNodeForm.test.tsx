import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import type { ComponentProps } from "react";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { OpenVaultRevisionState } from "@/features/vault-ontology";
import type { SimilarTitleReply, SimilarTitleRequest } from "@/shared/lib/open-vault/open-vault-protocol";
import { endingLosesWords } from "@/shared/lib/navigation/unsaved-text";
import koMessages from "../../../../../messages/ko.json";

const refund: KnowledgeGraphNode = {
  id: "capability:refund",
  title: "환불 처리",
  kind: "capability",
  projectIds: [],
  evidenceIds: [],
  lastApprovedAt: new Date(0),
  lastApprovedBy: "test",
};
const revisionState: { current: OpenVaultRevisionState } = {
  current: { status: "acknowledged", revision: { identity: { openId: 1, revision: 1 }, nodes: [refund], documents: [], projects: [], renew: async () => false } },
};
const asked: Array<{ request: SimilarTitleRequest; answer: (reply: SimilarTitleReply) => void; refuse: (code: string) => void }> = [];

vi.mock("@/features/vault-ontology", () => ({
  useOntologyInsight: () => ({ insight: null }),
  useOpenVaultRevisionState: () => revisionState.current,
}));
vi.mock("@/entities/vault-session", () => ({ useVaultSessionIdentityScope: () => "folder" }));
vi.mock("@/shared/lib/open-vault/tauri-open-vault", () => ({
  findSimilarOpenVaultTitle: (request: SimilarTitleRequest) =>
    new Promise<SimilarTitleReply>((answer, refuse) => {
      asked.push({ request, answer, refuse });
    }),
}));

const { CreateNodeForm } = await import("./CreateNodeForm");

const COPY = koMessages.topology.createNode;

function renderCard(overrides: Partial<ComponentProps<typeof CreateNodeForm>> = {}) {
  const props: ComponentProps<typeof CreateNodeForm> = {
    folder: "/work/shop",
    defaultKind: "capability",
    defaultParent: "",
    places: [
      { value: "domains/auth", label: "인증", kind: "domain" },
      { value: "domains/billing", label: "결제", kind: "domain" },
      { value: "capabilities/refund", label: "환불", kind: "capability", domain: "domains/billing" },
    ],
    primaryLocale: "ko",
    secondaryLocale: "en",
    onCreate: vi.fn(async () => true),
    onOpenExisting: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  render(
    <IntlProvider locale="ko" messages={koMessages}>
      <CreateNodeForm {...props} />
    </IntlProvider>,
  );
  return props;
}

describe("CreateNodeForm", () => {
  beforeEach(() => {
    asked.length = 0;
  });

  it("creates with Enter, carrying the prefilled place, both names and the description", async () => {
    const props = renderCard({ defaultParent: "domains/billing" });
    expect(screen.getByTestId("create-node-parent")).toHaveValue("결제");
    fireEvent.change(screen.getByTestId("create-node-title"), { target: { value: "청구서 발행" } });
    fireEvent.change(screen.getByTestId("create-node-description"), { target: { value: "청구서를 만들어 보낸다." } });
    fireEvent.change(screen.getByTestId("create-node-title-secondary"), { target: { value: "Invoicing" } });
    fireEvent.keyDown(screen.getByTestId("create-node-title"), { key: "Enter" });
    await waitFor(() => expect(props.onCreate).toHaveBeenCalledTimes(1));
    expect(props.onCreate).toHaveBeenCalledWith(
      {
        title: "청구서 발행",
        kind: "capability",
        domain: "domains/billing",
        localeLabels: { ko: "청구서 발행", en: "Invoicing" },
        description: "청구서를 만들어 보낸다.",
      },
      { keepOpen: false },
    );
  });

  it("does not warn about the concept it has just made", async () => {
    let finish = () => {};
    renderCard({ onCreate: vi.fn(() => new Promise<boolean>((done) => { finish = () => done(true); })) });
    fireEvent.change(screen.getByTestId("create-node-title"), { target: { value: "환불 처리" } });
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    fireEvent.keyDown(screen.getByTestId("create-node-title"), { key: "Enter" });
    const { request, answer } = asked.at(-1)!;
    await act(async () => answer({ stamp: request.stamp, found: { position: 0 } } as SimilarTitleReply));
    expect(screen.queryByText(COPY.createAnyway)).toBeNull();
    await act(async () => finish());
  });

  it("keeps the field focused while an option is pressed, so WebKit's blur cannot close the list before the click", () => {
    renderCard();
    const parent = screen.getByTestId("create-node-parent");
    fireEvent.change(parent, { target: { value: "결" } });
    const option = screen.getAllByTestId("create-node-parent-option")[0];
    expect(fireEvent.mouseDown(option)).toBe(false);
    fireEvent.click(option);
    expect(parent).toHaveValue("결제");
  });

  it("opens the whole list as the field takes focus, whatever it already says", () => {
    renderCard({ defaultParent: "domains/billing" });
    const parent = screen.getByTestId("create-node-parent");
    fireEvent.focus(parent);
    expect(screen.getAllByTestId("create-node-parent-option").map((option) => option.textContent)).toEqual(["인증", "결제"]);
    // What it said stays readable while the list is open, and Enter with nothing typed keeps it.
    expect(parent).toHaveAttribute("placeholder", "결제");
  });

  it("says there is no domain only when there is none", () => {
    renderCard();
    expect(screen.getByTestId("create-node-parent")).toHaveAttribute("placeholder", COPY.domainChoose.replace("{count}", "2"));
    cleanup();
    renderCard({ places: [] });
    expect(screen.queryByTestId("create-node-parent")).toBeNull();
  });

  it("offers a capability as the place of an element only, and falls back to that capability's domain", () => {
    renderCard({ defaultKind: "element", defaultParent: "capabilities/refund" });
    expect(screen.getByTestId("create-node-parent")).toHaveValue("환불");
    fireEvent.click(screen.getByTestId("create-node-kind-capability"));
    expect(screen.getByTestId("create-node-parent")).toHaveValue("결제");
  });

  it("counts the places the list leaves out", () => {
    renderCard({ places: Array.from({ length: 13 }, (_, index) => ({ value: `domains/d${index}`, label: `D${index}`, kind: "domain" as const })) });
    fireEvent.focus(screen.getByTestId("create-node-parent"));
    const shown = screen.getAllByTestId("create-node-parent-option").length;
    expect(screen.getByTestId("create-node-parent-more")).toHaveTextContent(COPY.placeMore.replace("{count}", String(13 - shown)));
  });

  it("closes its open list first, then the card, and hands the keyboard back to what opened it", () => {
    const opener = document.body.appendChild(document.createElement("button"));
    opener.focus();
    const props = renderCard();
    act(() => screen.getByTestId("create-node-parent").focus());
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByTestId("create-node-parent-matches")).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it("draws no hint and no error when the check fails, and still creates", async () => {
    const props = renderCard();
    fireEvent.change(screen.getByTestId("create-node-title"), { target: { value: "환불 처리" } });
    await act(async () => asked[0]?.refuse("search-failed"));
    expect(screen.queryByText(COPY.openSimilar)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("create-node-submit"));
    await waitFor(() => expect(props.onCreate).toHaveBeenCalledTimes(1));
  });

  it("refuses a name only in the other language", () => {
    renderCard();
    fireEvent.change(screen.getByTestId("create-node-title-secondary"), { target: { value: "Invoicing" } });
    expect(screen.getByRole("alert")).toHaveTextContent(COPY.primaryLocaleRequired);
    expect(screen.getByTestId("create-node-submit")).toBeDisabled();
  });

  it("keeps what was typed until the card returns, and only its words when it opens somewhere else", () => {
    renderCard({ defaultParent: "domains/billing" });
    fireEvent.change(screen.getByTestId("create-node-title"), { target: { value: "정산" } });
    fireEvent.change(screen.getByTestId("create-node-description"), { target: { value: "하루치를 맞춘다." } });
    fireEvent.click(screen.getByTestId("create-node-kind-element"));
    fireEvent.keyDown(screen.getByTestId("create-node-title"), { key: "Escape" });
    cleanup();

    renderCard({ defaultParent: "domains/billing" });
    expect(screen.getByTestId("create-node-title")).toHaveValue("정산");
    expect(screen.getByTestId("create-node-description")).toHaveValue("하루치를 맞춘다.");
    expect(screen.getByTestId("create-node-form")).toHaveAttribute("data-create-kind", "element");
    cleanup();

    renderCard({ defaultParent: "domains/auth" });
    expect(screen.getByTestId("create-node-title")).toHaveValue("정산");
    expect(screen.getByTestId("create-node-form")).toHaveAttribute("data-create-kind", "capability");
    expect(screen.getByTestId("create-node-parent")).toHaveValue("인증");
    cleanup();

    renderCard({ folder: "/work/other" });
    expect(screen.getByTestId("create-node-title")).toHaveValue("");
  });

  it("opens empty after what was typed became a concept", async () => {
    const props = renderCard();
    fireEvent.change(screen.getByTestId("create-node-title"), { target: { value: "정산" } });
    fireEvent.click(screen.getByTestId("create-node-submit"));
    await waitFor(() => expect(props.onCreate).toHaveBeenCalledTimes(1));
    await act(async () => {});
    cleanup();
    renderCard();
    expect(screen.getByTestId("create-node-title")).toHaveValue("");
  });
});

it("holds the card's words after it closes, so quitting asks, until the concept is made", async () => {
  renderCard();
  fireEvent.change(screen.getByTestId("create-node-title"), { target: { value: "청구서 발행" } });
  cleanup();
  expect(endingLosesWords()).toBe(true);
  const { onCreate } = renderCard();
  fireEvent.keyDown(screen.getByTestId("create-node-title"), { key: "Enter" });
  await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(endingLosesWords()).toBe(false));
});
