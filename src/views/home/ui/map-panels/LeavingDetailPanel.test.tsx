import { render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const drawn = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock("@/widgets/ontology-map", () => ({
  OntologyMapDetailPanel: (props: Record<string, unknown>) => {
    drawn.props.push(props);
    return null;
  },
}));

import { LeavingDetailPanel } from "./LeavingDetailPanel";

type Props = ComponentProps<typeof LeavingDetailPanel>;
const panel = (props: object) => <LeavingDetailPanel {...(props as Props)} />;
const last = () => drawn.props.at(-1)!;

beforeEach(() => void (drawn.props.length = 0));

it("keeps its code row, warning and actions while it leaves, and answers the newest onExited", () => {
  const codeRow = { path: "src/pay.ts", changedEvidence: { path: "src/pay.ts", gone: false } };
  const onRename = vi.fn();
  const { rerender } = render(panel({ open: true, title: "Pay", codeRow: undefined }));
  rerender(panel({ open: true, title: "Pay", codeRow, onRename }));

  const onExited = vi.fn();
  rerender(panel({ open: false, title: "Pay", codeRow: undefined, onRename: undefined, onExited }));
  expect(last()).toMatchObject({ open: false, title: "Pay", codeRow, onRename, onExited });

  // Open again, it shows what is known now.
  rerender(panel({ open: true, title: "Pay", codeRow: undefined }));
  expect(last().codeRow).toBeUndefined();
});
