import { render } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import ko from "../../../../../messages/ko.json";
import en from "../../../../../messages/en.json";
import {
  WikiTemplateProblems,
  type WikiProblemDoors,
  type WikiProblemFix,
  type WikiTemplateProblem,
} from "./WikiTemplateProblems";

/** The panel takes `t` from its parent, so the harness is the only thing that calls the hook. */
function Harness({
  problems,
  doors,
  fix,
  file,
}: {
  problems: WikiTemplateProblem[];
  doors?: WikiProblemDoors;
  fix?: WikiProblemFix | null;
  file?: string;
}) {
  const t = useTranslations("library");
  return (
    <WikiTemplateProblems
      problems={problems}
      doors={doors}
      fix={fix}
      file={file}
      context={{ pageTitle: (slug) => (slug === "wiki/payments-01" ? "Payments, January" : undefined) }}
      t={t}
    />
  );
}

function renderPanel(
  problems: WikiTemplateProblem[],
  locale: "ko" | "en" = "ko",
  extra: { doors?: WikiProblemDoors; fix?: WikiProblemFix | null; file?: string } = {},
) {
  return render(
    <IntlProvider locale={locale} messages={locale === "ko" ? ko : en}>
      <Harness problems={problems} doors={extra.doors} fix={extra.fix} file={extra.file} />
    </IntlProvider>,
  );
}

const UNCITED: WikiTemplateProblem = {
  code: "uncited-fact",
  message: "Every bullet under `## Facts` ends in at least one citation.",
  line: 31,
  detail: { key: "uncited-fact" },
};

describe("WikiTemplateProblems — the fix control promises only the permission it gets", () => {
  /*
   * A control may not promise a permission card the default `auto` write mode removes,
   * nor deny one when the person switched `ask` on.
   */
  it("promises a permission card only where every write gets one", () => {
    const { unmount } = renderPanel([UNCITED], "en", {
      fix: { mode: "agent", onPress: vi.fn(), askEveryWrite: true },
    });
    expect(en.library.wiki.fixWithAgentTooltipAsk).toContain("Each write asks for your permission");
    unmount();
    renderPanel([UNCITED], "en", { fix: { mode: "agent", onPress: vi.fn() } });
    expect(en.library.wiki.fixWithAgentTooltip).not.toContain("Each write asks for your permission");
    expect(en.library.wiki.fixWithAgentTooltip).toContain("is saved as it is");
  });
});

