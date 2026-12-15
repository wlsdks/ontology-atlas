import { fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import en from "../../../../messages/en.json";
import ko from "../../../../messages/ko.json";
import { ArrangeFailedNotice } from "./ArrangeFailedNotice";

function renderNotice(locale: "en" | "ko", onArrangeAgain = vi.fn()) {
  render(
    <IntlProvider locale={locale} messages={locale === "en" ? en : ko} timeZone="UTC">
      <ArrangeFailedNotice code="layout-failed" onArrangeAgain={onArrangeAgain} canvasRef={{ current: null }} />
    </IntlProvider>,
  );
  return onArrangeAgain;
}

describe("ArrangeFailedNotice", () => {
  it("says the map could not be arranged, with the code, and that the files are unchanged", () => {
    renderNotice("en");
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent("The map could not be arranged (layout-failed). Your files are unchanged.");
    expect(notice).toHaveAttribute("data-code", "layout-failed");
  });

  it("arranges the map again when its one button is pressed", () => {
    const onArrangeAgain = renderNotice("en");
    fireEvent.click(screen.getByRole("button", { name: "Arrange again" }));
    expect(onArrangeAgain).toHaveBeenCalledOnce();
  });

  it("speaks the reader's language", () => {
    renderNotice("ko");
    expect(screen.getByRole("status")).toHaveTextContent("지도를 배치하지 못했어요 (layout-failed). 파일은 그대로예요.");
    expect(screen.getByRole("button", { name: "다시 배치" })).toBeInTheDocument();
  });
});
