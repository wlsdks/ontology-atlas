import { act, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import koMessages from "../../../../messages/ko.json";
import { VaultStartSteps, type VaultStartStepsProps } from "./VaultStartSteps";

/** The first-steps card: one step at a time, blocking nothing, with an end. */
function renderSteps(props: Partial<VaultStartStepsProps> = {}) {
  const base: VaultStartStepsProps = {
    analyzePrompt: "분석해줘",
    onCreateNode: vi.fn(),
  };
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <VaultStartSteps {...base} {...props} />
    </IntlProvider>,
  );
}

const card = () => screen.getByTestId("vault-start-steps");

describe('the last step names what it creates', () => {
  it('waits for creation, keeps a failed attempt retryable, and finishes after success', async () => {
    let resolveAttempt!: (success: boolean) => void;
    const onScaffoldStarter = vi.fn(() => new Promise<boolean>((resolve) => {
      resolveAttempt = resolve;
    }));
    const onFinish = vi.fn();
    renderSteps({ onScaffoldStarter, onFinish });
    fireEvent.click(screen.getByTestId("start-step-skip"));
    fireEvent.click(screen.getByTestId("start-step-skip"));
    fireEvent.click(screen.getByTestId("start-step-cta-starter"));
    expect(onScaffoldStarter).toHaveBeenCalledTimes(1);
    expect(onFinish).not.toHaveBeenCalled();
    await act(async () => resolveAttempt(false));
    expect(card().dataset.step).toBe("starter");
    expect(onFinish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("start-step-cta-starter"));
    expect(onScaffoldStarter).toHaveBeenCalledTimes(2);
    expect(onFinish).not.toHaveBeenCalled();
    await act(async () => resolveAttempt(true));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('locks and says so while creating', () => {
    renderSteps({ onScaffoldStarter: vi.fn(), scaffolding: true });
    const cta = screen.getByTestId("start-step-cta-starter") as HTMLButtonElement;
    expect(cta.disabled).toBe(true);
    expect(cta.textContent).toBe("만드는 중…");
  });
});

