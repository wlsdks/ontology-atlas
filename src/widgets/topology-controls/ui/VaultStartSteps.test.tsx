import { act, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import koMessages from "../../../../messages/ko.json";
import { VaultStartSteps, type VaultStartStepsProps } from "./VaultStartSteps";

/** The first-steps card: one step at a time, blocking nothing, with an end. */
function renderSteps(props: Partial<VaultStartStepsProps> = {}) {
  const base: VaultStartStepsProps = {
    folderRoot: null,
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


describe('starting by hand', () => {
  it('stands on every step before the last one, makes a project, and leaves the step as it is', () => {
    const onCreateNode = vi.fn();
    renderSteps({ onCreateNode });
    fireEvent.click(screen.getByTestId('start-step-by-hand'));
    expect(onCreateNode).toHaveBeenCalledWith('project');
    expect(card().dataset.step).toBe('agent');
    fireEvent.click(screen.getByTestId('start-step-skip'));
    expect(screen.getByTestId('start-step-by-hand')).toBeEnabled();
    fireEvent.click(screen.getByTestId('start-step-skip'));
    expect(card().dataset.step).toBe('manual');
    expect(screen.queryByTestId('start-step-by-hand')).toBeNull();
  });
});

describe('the order of the steps', () => {
  const seen = () => {
    const steps = [card().dataset.step];
    while (steps.length < 6) {
      const before = card().dataset.step;
      fireEvent.click(screen.getByTestId("start-step-skip"));
      if (card().dataset.step === before) break;
      steps.push(card().dataset.step);
    }
    return steps;
  };

  it('connects an agent before asking for an analysis only where no agent can answer', () => {
    renderSteps({ onScaffoldStarter: vi.fn() });
    expect(seen()).toEqual(['agent', 'analyze', 'starter']);
  });

  it('starts at the analysis with an agent in the app', () => {
    renderSteps({ onSendAnalyzeToAgent: vi.fn(), onScaffoldStarter: vi.fn() });
    expect(seen()).toEqual(['analyze', 'starter']);
  });

  it('keeps the analysis one press away beside an agent in the app, with the notes named under it', () => {
    const onOpenDocuments = vi.fn();
    renderSteps({ documentCount: 4, onOpenDocuments, onSendAnalyzeToAgent: vi.fn() });
    expect(card().dataset.step).toBe('analyze');
    expect(screen.getByTestId('start-step-documents')).toHaveTextContent('4');
    fireEvent.click(screen.getByTestId('start-step-open-documents'));
    expect(onOpenDocuments).toHaveBeenCalledTimes(1);
  });

  it('starts by naming the notes a folder already holds where no agent can answer, and opens them', () => {
    const onOpenDocuments = vi.fn();
    renderSteps({ documentCount: 4, onOpenDocuments });
    expect(card()).toHaveTextContent('4');
    fireEvent.click(screen.getByTestId('start-step-cta-documents'));
    expect(onOpenDocuments).toHaveBeenCalledTimes(1);
    expect(seen()).toEqual(['documents', 'agent', 'analyze', 'manual']);
  });

  it('keeps the step being read when an agent is found while the card is open', () => {
    const steps = (props: Partial<VaultStartStepsProps>) => (
      <IntlProvider locale="ko" messages={koMessages}>
        <VaultStartSteps folderRoot={null} analyzePrompt="분석해줘" onCreateNode={vi.fn()} onScaffoldStarter={vi.fn()} {...props} />
      </IntlProvider>
    );
    const { rerender } = render(steps({}));
    fireEvent.click(screen.getByTestId("start-step-skip"));
    expect(card().dataset.step).toBe('analyze');
    rerender(steps({ onSendAnalyzeToAgent: vi.fn() }));
    expect(card().dataset.step).toBe('analyze');
  });

  it('goes on, not back, when the open step is answered and leaves the list', () => {
    const steps = (props: Partial<VaultStartStepsProps>) => (
      <IntlProvider locale="ko" messages={koMessages}>
        <VaultStartSteps folderRoot={null} analyzePrompt="분석해줘" onCreateNode={vi.fn()} onScaffoldStarter={vi.fn()} documentCount={2} {...props} />
      </IntlProvider>
    );
    const { rerender } = render(steps({}));
    fireEvent.click(screen.getByTestId("start-step-skip"));
    expect(card().dataset.step).toBe('agent');
    rerender(steps({ agentConnected: true }));
    expect(card().dataset.step).toBe('analyze');
  });
});

describe("the step reached", () => {
  afterEach(() => window.localStorage.clear());

  it("is still there after the card was left, and another folder starts at its first step", () => {
    const first = renderSteps({ folderRoot: "/notes/shop" });
    expect(card().dataset.stepIndex).toBe("0");
    fireEvent.click(screen.getByTestId("start-step-skip"));
    const reached = card().dataset.step;
    first.unmount();

    const back = renderSteps({ folderRoot: "/notes/shop" });
    expect(card().dataset.step).toBe(reached);
    expect(card().dataset.stepIndex).toBe("1");
    back.unmount();

    renderSteps({ folderRoot: "/notes/other" });
    expect(card().dataset.stepIndex).toBe("0");
  });
});
