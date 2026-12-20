import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import type { ComponentProps } from "react";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { OpenVaultRevisionState } from "@/features/vault-ontology";
import type { SimilarTitleReply, SimilarTitleRequest } from "@/shared/lib/open-vault/open-vault-protocol";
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
    defaultKind: "capability",
    defaultParent: "",
    parentOptions: [
      { value: "domains/auth", label: "인증" },
      { value: "domains/billing", label: "결제" },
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

  it("keeps the field focused while an option is pressed, so WebKit's blur cannot close the list before the click", () => {
    renderCard();
    const parent = screen.getByTestId("create-node-parent");
    fireEvent.change(parent, { target: { value: "결" } });
    const option = screen.getAllByTestId("create-node-parent-option")[0];
    expect(fireEvent.mouseDown(option)).toBe(false);
    fireEvent.click(option);
    expect(parent).toHaveValue("결제");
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
});
