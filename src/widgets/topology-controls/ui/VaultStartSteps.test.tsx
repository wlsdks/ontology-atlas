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

describe('start steps show one at a time', () => {
  it('starts with the agent reading the code, the first of three', () => {
    renderSteps({ onScaffoldStarter: vi.fn() });
    expect(card().dataset.step).toBe("analyze");
    expect(card().dataset.stepTotal).toBe("3");
    expect(screen.getByTestId("start-step-progress").textContent).toContain("1 / 3");
  });

  it('gives every step a description', () => {
    renderSteps({ onScaffoldStarter: vi.fn() });
    const body = screen.getByTestId("start-step-body").textContent ?? "";
    // It has to be a sentence, not a one-line label.
    expect(body.length).toBeGreaterThan(30);
  });

  it('offers skip on every step', () => {
    renderSteps({ onScaffoldStarter: vi.fn() });
    for (const expected of ["analyze", "agent", "starter"]) {
      expect(card().dataset.step).toBe(expected);
      fireEvent.click(screen.getByTestId("start-step-skip"));
    }
  });

  it('dismisses the card after the last step', () => {
    const onFinish = vi.fn();
    renderSteps({ onScaffoldStarter: vi.fn(), onFinish });
    fireEvent.click(screen.getByTestId("start-step-skip")); // analyze → agent
    fireEvent.click(screen.getByTestId("start-step-skip")); // agent → starter
    expect(onFinish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("start-step-skip")); // starter → the end
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('allows going back except on the first step', () => {
    renderSteps({ onScaffoldStarter: vi.fn() });
    expect(screen.queryByTestId("start-step-back")).toBeNull();
    fireEvent.click(screen.getByTestId("start-step-skip"));
    fireEvent.click(screen.getByTestId("start-step-back"));
    expect(card().dataset.step).toBe("analyze");
  });
});

describe('the agent step says what the app knows', () => {
  it('names a found runner and links to the Agents section of settings', () => {
    const onOpenAgentConnect = vi.fn();
    renderSteps({
      acpRuntimeLabel: "Claude Agent",
      acpRuntimeIcon: "/acp-icons/claude-acp.svg",
      acpRuntimeInk: "#D97757",
      onOpenAgentConnect,
    });
    fireEvent.click(screen.getByTestId("start-step-skip")); // analyze → agent
    /* The found tool has its own row with the vendor's mark. */
    const runtimeRow = screen.getByTestId("start-step-runtime");
    expect(runtimeRow.textContent).toContain("Claude Agent");
    expect(runtimeRow.querySelector('[data-vendor-mark="true"]')).not.toBeNull();
    expect(card().dataset.agentReady).toBe("true");
    fireEvent.click(screen.getByTestId("start-step-cta-agent"));
    expect(onOpenAgentConnect).toHaveBeenCalledTimes(1);
  });

  it('labels the secondary button Next instead of Skip on a completed step', () => {
    renderSteps({ acpRuntimeLabel: "Claude Agent" });
    fireEvent.click(screen.getByTestId("start-step-skip")); // analyze → agent
    expect(screen.getByTestId("start-step-skip").textContent).toBe("다음");
  });

  it('uses the same link when no runner was found', () => {
    const onOpenAgentConnect = vi.fn();
    renderSteps({ acpRuntimeLabel: null, onOpenAgentConnect });
    fireEvent.click(screen.getByTestId("start-step-skip")); // analyze → agent
    expect(card().dataset.agentReady).toBe("false");
    expect(screen.getByTestId("start-step-skip").textContent).toBe("건너뛰기");
    fireEvent.click(screen.getByTestId("start-step-cta-agent"));
    expect(onOpenAgentConnect).toHaveBeenCalledTimes(1);
  });
});

describe('the analysis step depends on where the prompt is pasted', () => {
  it('fills the in-app composer instead of asking to copy when chat exists', () => {
    const onSendAnalyzeToAgent = vi.fn();
    renderSteps({ acpRuntimeLabel: "Claude Agent", onSendAnalyzeToAgent });
    expect(card().dataset.step).toBe("analyze");
    fireEvent.click(screen.getByTestId("start-step-cta-analyze"));
    expect(onSendAnalyzeToAgent).toHaveBeenCalledTimes(1);
  });

  it('offers copy to someone who must paste elsewhere', () => {
    renderSteps({ onSendAnalyzeToAgent: null });
    expect(screen.getByTestId("start-step-cta-analyze")).toBeEnabled();
    expect(screen.getByTestId("start-step-cta-analyze").textContent).toContain("복사");
  });
});

describe('the last step names what it creates', () => {
  it('calls the last step create starter docs for an empty folder', () => {
    renderSteps({ onScaffoldStarter: vi.fn() });
    fireEvent.click(screen.getByTestId("start-step-skip"));
    fireEvent.click(screen.getByTestId("start-step-skip"));
    expect(card().dataset.step).toBe("starter");
    expect(screen.getByTestId("start-step-cta-starter").textContent).toBe("시작 문서 만들기");
  });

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

  it('holds a failed starter on its own retry card', async () => {
    const onFinish = vi.fn();
    const onScaffoldStarter = vi.fn().mockResolvedValue(true);
    renderSteps({ scaffoldFailed: true, onScaffoldStarter, onFinish });
    expect(card().dataset.step).toBe("starter");
    expect(screen.getByRole("alert")).toBe(screen.getByTestId("start-step-scaffold-error"));
    expect(screen.queryByTestId("start-step-progress")).toBeNull();
    expect(screen.queryByTestId("start-step-back")).toBeNull();
    await act(async () => fireEvent.click(screen.getByTestId("start-step-cta-starter")));
    expect(onScaffoldStarter).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('makes the last step create-by-hand when docs already exist', () => {
    const onCreateNode = vi.fn();
    renderSteps({ onScaffoldStarter: null, onCreateNode });
    fireEvent.click(screen.getByTestId("start-step-skip"));
    fireEvent.click(screen.getByTestId("start-step-skip"));
    expect(card().dataset.step).toBe("manual");
    fireEvent.click(screen.getByTestId("start-step-cta-manual"));
    expect(onCreateNode).toHaveBeenCalledWith("project");
  });
});

// Untyped Markdown never draws a map by folder; only the agent's reading of code and docs does.
describe('no step turns documents into a map by their folders', () => {
  it('has no documents step, whatever the folder holds', () => {
    renderSteps({ onScaffoldStarter: vi.fn() });
    for (let step = 0; step < 3; step += 1) {
      expect(screen.queryByTestId("start-step-cta-docs")).toBeNull();
      fireEvent.click(screen.getByTestId("start-step-skip"));
    }
  });
});

/**
 * The card stays centred in the window and INDEX passes beneath it; neither padding nor collapsing
 * INDEX.
 */
describe('the start card keeps the window centre', () => {
  const wrapper = () => card().closest("[data-index-reserved]") as HTMLElement;

  it('does not shift sideways when INDEX is expanded', () => {
    renderSteps({ indexExpanded: true });
    expect(
      wrapper().className,
      'reserving INDEX width on the left shifts the card right by half',
    ).not.toContain("md:pl-[calc(");
    expect(wrapper().className).toContain("justify-center");
  });

  it('stays put when INDEX is collapsed', () => {
    renderSteps({ indexExpanded: false });
    expect(wrapper().className).not.toContain("md:pl-[calc(");
    expect(wrapper().className).toContain("justify-center");
  });

  it('reserves nothing by default so callers without the prop are unchanged', () => {
    renderSteps();
    expect(wrapper().dataset.indexReserved).toBe("false");
  });
});

describe('the map it will become stands above the steps', () => {
  const marks = (kind: string) => document.querySelectorAll(`[data-constellation-mark="${kind}"]`).length;

  it('draws one project, its domains and their capabilities with the map kind marks', () => {
    renderSteps({ onScaffoldStarter: vi.fn() });
    const art = document.querySelector("[data-map-start-art]");
    expect(art?.getAttribute("aria-hidden")).toBe("true");
    expect(marks("project")).toBe(1);
    expect(marks("domain")).toBeGreaterThan(1);
    expect(marks("capability")).toBeGreaterThan(marks("domain"));
    expect(art?.querySelector('[data-kind-glyph="project"]')).not.toBeNull();
  });

  it('does not promise a map over the recovery card, where part of one may already be drawn', () => {
    renderSteps({ scaffoldFailed: true, onScaffoldStarter: vi.fn() });
    expect(document.querySelector("[data-map-start-art]")).toBeNull();
    expect(card()).toBeTruthy();
  });
});

describe('a folder that may hold an organization\'s notes', () => {
  it('offers the organization kind on the card only when the map passes the way to it', () => {
    const { unmount } = renderSteps({ onScaffoldStarter: vi.fn() });
    expect(screen.queryByTestId("start-step-organization")).toBeNull();
    unmount();

    const use = vi.fn();
    renderSteps({ onScaffoldStarter: vi.fn(), onUseAsOrganization: use });
    expect(screen.getByTestId("start-step-organization").textContent).toContain("코드가 아니라 고객 조직의 메모와 문서인가요?");
    fireEvent.click(screen.getByTestId("start-step-use-organization"));
    expect(use).toHaveBeenCalledTimes(1);
  });
});

