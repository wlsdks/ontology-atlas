import { render, screen } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { expect, it, vi } from "vitest";
import type { ToReviewCounts } from "@/features/vault-ontology";
import en from "@/messages/en.json";
import { ReviewQueueSection } from "./ReviewQueueSection";

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

function Row({ toReview }: { toReview: ToReviewCounts | null }) {
  return <ReviewQueueSection toReview={toReview} t={useTranslations("vaultWidgets.parts.sidebar")} />;
}
const show = (toReview: ToReviewCounts | null) => {
  const { unmount } = render(<IntlProvider locale="en" messages={en}><Row toReview={toReview} /></IntlProvider>);
  const link = screen.queryByTestId("docs-review-queue-hub-link");
  const drawn = link && { text: link.textContent, title: link.title, href: link.getAttribute("href") };
  unmount();
  return drawn;
};

it("draws nothing only when nothing is due and every concept could be compared", () => {
  expect(show(null)).toBeNull();
  expect(show({ kind: "none", raised: new Set(["capability:refund"]) })).toBeNull();
  expect(show({ kind: "untold", raised: new Set(), untold: 65 })).toEqual({ text: "65 not compared with code", title: "65 not compared with code", href: "/changes/" });
  expect(show({ kind: "due", total: 13, changed: 0, raised: new Set(), due: new Set(), untold: 46 })).toEqual({
    text: "13 to review · open in Review", title: "13 to review · open in Review. 46 not compared with code", href: "/changes/",
  });
});
