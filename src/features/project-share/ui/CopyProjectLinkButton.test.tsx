import { fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import koMessages from "../../../../messages/ko.json";
import { CopyProjectLinkButton } from "./CopyProjectLinkButton";

const mocks = vi.hoisted(() => ({
  copyText: vi.fn<(text: string) => Promise<boolean>>(),
  toast: vi.fn(),
}));

vi.mock("@/shared/lib/clipboard/copy-text", () => ({
  copyText: (text: string) => mocks.copyText(text),
}));

vi.mock("@/shared/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/ui")>();
  return {
    ...actual,
    useToast: () => ({ show: mocks.toast, dismiss: vi.fn() }),
  };
});

const labels = koMessages.copyProjectLink;

function renderButton() {
  render(
    <IntlProvider locale="ko" messages={koMessages}>
      <CopyProjectLinkButton slug="임의 프로젝트" />
    </IntlProvider>,
  );
  return screen.getByRole("button", { name: labels.labelIdle });
}

describe("CopyProjectLinkButton", () => {
  beforeEach(() => {
    mocks.copyText.mockReset().mockResolvedValue(true);
    mocks.toast.mockReset();
  });

  it("copies a static-export-safe detail URL that includes the current locale", async () => {
    fireEvent.click(renderButton());

    await waitFor(() => expect(mocks.copyText).toHaveBeenCalledTimes(1));
    expect(mocks.copyText).toHaveBeenCalledWith(
      `${window.location.origin}/ko/project/fallback/?${new URLSearchParams({
        slug: "임의 프로젝트",
      }).toString()}`,
    );
  });

  /* The outcome is said once, on the button. */
  it("says the copy on the button and raises no toast", async () => {
    fireEvent.click(renderButton());

    // Only the current label is read; the others are `aria-hidden`.
    await waitFor(() => expect(screen.getByRole("button", { name: labels.labelCopied })).toBeInTheDocument());
    expect(mocks.toast).not.toHaveBeenCalled();
    // The live region reads the same outcome out.
    expect(screen.getByText(labels.labelCopied, { selector: "[aria-live]" })).toBeInTheDocument();
  });

  it("says a refused copy on the button too", async () => {
    mocks.copyText.mockResolvedValue(false);
    fireEvent.click(renderButton());

    await waitFor(() => expect(screen.getByRole("button", { name: labels.labelError })).toBeInTheDocument());
    expect(mocks.toast).not.toHaveBeenCalled();
  });
});
