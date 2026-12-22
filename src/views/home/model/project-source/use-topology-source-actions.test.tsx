import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import en from "../../../../../messages/en.json";
import { useTopologySourceActions } from "./use-topology-source-actions";

type Options = Parameters<typeof useTopologySourceActions>[0];

const FOLDER = "/work/todo-shop";
const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider>;

function labelsFor(gap: "source_gone" | "source_unreadable") {
  const projectSource = {
    view: { status: "not_measured", currentness: "unavailable", topGap: { id: gap }, nextAction: { id: "connect_source" }, sourceKind: null, handoff: "" },
    unreadFolder: FOLDER, proposedRoot: null, proposalSettled: true, canRunSourceAction: true, error: null, repairTarget: null, repairUnavailable: false,
  } as unknown as Options["topologySourceReadiness"]["projectSource"];
  return renderHook(() => {
    const t = useTranslations("topology");
    return useTopologySourceActions({
      toast: { show: vi.fn() } as unknown as Options["toast"],
      datasheetModel: null,
      topologyCanvasFocus: { setFullDetailSlug: vi.fn() },
      topologySourceReadiness: { projectSource, projectSourceMeasuredAtLabel: "" },
      topologyPreferences: { t } as Options["topologyPreferences"],
      askAgent: null,
    });
  }, { wrapper }).result.current;
}

describe("the map panel's words for a connected folder that cannot be read", () => {
  it("names a folder that is gone and asks to connect one", () => {
    const { projectSourceLabels, projectSourceNextActionAvailable } = labelsFor("source_gone");
    expect(projectSourceLabels).toMatchObject({
      gap: `The code folder is no longer at ${FOLDER}, or its drive is not connected.`,
      action: "Connect code folder",
    });
    expect(projectSourceNextActionAvailable).toBe(true);
  });

  it("names a folder this computer may not read, and that choosing it is enough", () => {
    expect(labelsFor("source_unreadable").projectSourceLabels).toMatchObject({
      gap: `Atlas cannot read the connected code folder at ${FOLDER} on this computer.`,
      why: "Choose it once to let Atlas read it here, or connect another folder.",
    });
  });
});
