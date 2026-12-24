import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { DocumentConfirmStep } from "./DocumentConfirmStep";

const step = (state: { busy: boolean; asksAgain: boolean }) => (
  <DocumentConfirmStep
    testIdPrefix="step"
    doorLabel="Restore"
    confirmLabel="Restore it"
    busyLabel="Restoring"
    cancelLabel="Cancel"
    tone="danger"
    onConfirm={() => Promise.resolve(false)}
    {...state}
  >
    <p>The text cannot be kept</p>
  </DocumentConfirmStep>
);

it("puts the focus on Cancel when the second question comes while the buttons still wait", () => {
  const { rerender } = render(step({ busy: false, asksAgain: false }));
  fireEvent.click(screen.getByTestId("step"));
  screen.getByTestId("step-confirm").focus();
  rerender(step({ busy: true, asksAgain: false }));
  rerender(step({ busy: true, asksAgain: true }));
  rerender(step({ busy: false, asksAgain: true }));
  expect(screen.getByTestId("step-cancel")).toHaveFocus();
});
