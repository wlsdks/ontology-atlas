import { fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import koMessages from "../../../../messages/ko.json";
import { CopyFilePathButton } from "./CopyFilePathButton";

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

const labels = koMessages.copyFilePath;

function renderButton() {
  render(
    <IntlProvider locale="ko" messages={koMessages}>
      <CopyFilePathButton path="projects/임의 프로젝트.md" />
    </IntlProvider>,
  );
  return screen.getByRole("button", { name: labels.label });
}

describe("CopyFilePathButton", () => {
  beforeEach(() => {
    mocks.copyText.mockReset().mockResolvedValue(true);
    mocks.toast.mockReset();
  });

  it("copies the place of the file inside the folder, which means something outside this window", async () => {
    fireEvent.click(renderButton());

    await waitFor(() => expect(mocks.copyText).toHaveBeenCalledWith("projects/임의 프로젝트.md"));
  });

  /* The outcome is said once, on the button. */
  it("says the copy on the button and raises no toast", async () => {
    fireEvent.click(renderButton());

    // Only the current label is read; the others are `aria-hidden`.
    await waitFor(() => expect(screen.getByRole("button", { name: labels.copied })).toBeInTheDocument());
    expect(mocks.toast).not.toHaveBeenCalled();
    // The live region reads the same outcome out.
    expect(screen.getByText(labels.copied, { selector: "[aria-live]" })).toBeInTheDocument();
  });

  it("says a refused copy on the button too", async () => {
    mocks.copyText.mockResolvedValue(false);
    fireEvent.click(renderButton());

    await waitFor(() => expect(screen.getByRole("button", { name: labels.failed })).toBeInTheDocument());
    expect(mocks.toast).not.toHaveBeenCalled();
  });
});
