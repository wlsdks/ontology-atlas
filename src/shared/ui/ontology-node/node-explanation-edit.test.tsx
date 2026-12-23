import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render as renderBare, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { IntlProvider } from "use-intl";
import enMessages from "../../../../messages/en.json";
import { waitFor } from "@/tests/helpers/wait-for";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import { answerAskedClose } from "@/shared/lib/navigation/unsaved-text";

import { NodeExplanationEdit, type NodeExplanationEditLabels } from "./node-explanation-edit";

const render = (ui: ReactElement) =>
  renderBare(ui, { wrapper: ({ children }) => <IntlProvider locale="en" messages={enMessages}>{children}</IntlProvider> });

const labels: NodeExplanationEditLabels = {
  heading: "설명",
  edit: "설명 편집",
  save: "저장",
  cancel: "취소",
  placeholder: "이 노드가 무엇인지 설명…",
  empty: "설명 없음",
  saving: "저장 중",
  keysHint: "⌘Enter로 저장해요",
  conflict: { says: "밖에서 바뀜", takeFile: "파일의 새 글 보기", keepMine: "쓰던 글로 저장", fileShown: "파일의 새 글", backToMine: "쓰던 글로 돌아가기" },
};

describe("NodeExplanationEdit", () => {
  it("shows the body and an edit button without a textarea in read mode", () => {
    render(<NodeExplanationEdit value="auth flow" onSave={() => {}} labels={labels} />);
    expect(screen.getByTestId("node-explanation-read")).toHaveTextContent("auth flow");
    expect(screen.getByTestId("node-explanation-edit-button")).toBeInTheDocument();
    expect(screen.queryByTestId("node-explanation-input")).not.toBeInTheDocument();
  });

  it("renders Markdown in read mode instead of raw markers", () => {
    /*
     * Measures which elements came out, not whether text is present: a text-only check passes
     * while the Markdown source is transcribed.
     */
    render(
      <NodeExplanationEdit
        value={"## Definition\n\nsurfaces that let agents read\n\n- Included: `mcp/`\n- Excluded: the schema\n"}
        onSave={() => {}}
        labels={labels}
      />,
    );
    const read = screen.getByTestId("node-explanation-rendered");
    expect(read.querySelector("h2")).toHaveTextContent("Definition");
    expect(read.querySelectorAll("li")).toHaveLength(2);
    expect(read.querySelector("code")).toHaveTextContent("mcp/");
    expect(read.textContent).not.toContain("##");
    expect(read.textContent).not.toContain("`");
  });

  it("shows the empty label for an empty body", () => {
    render(<NodeExplanationEdit value="" onSave={() => {}} labels={labels} />);
    expect(screen.getByTestId("node-explanation-read")).toHaveTextContent("설명 없음");
  });

  it("opens a textarea holding the current body with save and cancel", () => {
    render(<NodeExplanationEdit value="auth flow" onSave={() => {}} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    expect(screen.getByTestId("node-explanation-input")).toHaveValue("auth flow");
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "취소" })).toBeEnabled();
  });

  it("calls onSave with the new body and returns to read mode", async () => {
    const onSave = vi.fn();
    render(<NodeExplanationEdit value="old" onSave={onSave} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    fireEvent.change(screen.getByTestId("node-explanation-input"), { target: { value: "new explanation\nwith lines" } });
    fireEvent.click(screen.getByTestId("node-explanation-save"));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("new explanation\nwith lines"));
    await waitFor(() => expect(screen.queryByTestId("node-explanation-input")).not.toBeInTheDocument());
  });

  it("a refused save keeps the editor open with the person's draft", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("refused"));
    render(<NodeExplanationEdit value="old" onSave={onSave} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    fireEvent.change(screen.getByTestId("node-explanation-input"), { target: { value: "my draft" } });
    fireEvent.click(screen.getByTestId("node-explanation-save"));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("my draft"));
    await waitFor(() => expect(screen.getByTestId("node-explanation-save")).toBeEnabled());
    expect(screen.getByTestId("node-explanation-input")).toHaveValue("my draft");
  });

  it("restores the original body on cancel without calling onSave", () => {
    const onSave = vi.fn();
    render(<NodeExplanationEdit value="old" onSave={onSave} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    fireEvent.change(screen.getByTestId("node-explanation-input"), { target: { value: "changed" } });
    fireEvent.click(screen.getByTestId("node-explanation-cancel"));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByTestId("node-explanation-read")).toHaveTextContent("old");
  });

  it("saves on Cmd/Ctrl+Enter and keeps plain Enter as a newline; unchanged text has nothing to save", async () => {
    const onSave = vi.fn();
    render(<NodeExplanationEdit value="old" onSave={onSave} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    const ta = screen.getByTestId("node-explanation-input");
    fireEvent.keyDown(ta, { key: "Enter" });
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.keyDown(ta, { key: "Enter", metaKey: true });
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(ta, { target: { value: "new" } });
    fireEvent.keyDown(ta, { key: "Enter", metaKey: true });
    await waitFor(() => expect(onSave).toHaveBeenCalled());
  });

  it("keeps changed text on Escape until the person answers", () => {
    render(<NodeExplanationEdit value="old" onSave={vi.fn()} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    fireEvent.change(screen.getByTestId("node-explanation-input"), { target: { value: "unsaved" } });
    fireEvent.keyDown(screen.getByTestId("node-explanation-input"), { key: "Escape" });
    expect(screen.getByTestId("node-explanation-input")).toHaveValue("unsaved");
    act(() => answerAskedClose(false));
    expect(screen.getByTestId("node-explanation-input")).toHaveValue("unsaved");
    fireEvent.keyDown(screen.getByTestId("node-explanation-input"), { key: "Escape" });
    act(() => answerAskedClose(true));
    expect(screen.getByTestId("node-explanation-read")).toHaveTextContent("old");
  });

  it("consumes editor Escape and returns focus without closing its containing detail", () => {
    const close = vi.fn();
    const save = vi.fn();
    render(<div onKeyDown={close}><NodeExplanationEdit value="old" onSave={save} labels={labels}/></div>);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    fireEvent.change(screen.getByTestId("node-explanation-input"), {target:{value:"unsaved"}});
    fireEvent.keyDown(screen.getByTestId("node-explanation-input"), {key:"Escape",isComposing:true});
    expect(screen.getByTestId("node-explanation-input")).toHaveValue("unsaved");
    fireEvent.change(screen.getByTestId("node-explanation-input"), {target:{value:"old"}});
    fireEvent.keyDown(screen.getByTestId("node-explanation-input"), {key:"Escape"});
    expect(close).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByTestId("node-explanation-read")).toHaveTextContent("old");
    expect(screen.getByTestId("node-explanation-edit-button")).toHaveFocus();
  });

  it("follows a file that changed elsewhere while nothing was typed", () => {
    const { rerender } = render(<NodeExplanationEdit value="old" onSave={vi.fn()} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    rerender(<NodeExplanationEdit value="from outside" onSave={vi.fn()} labels={labels} />);
    expect(screen.getByTestId("node-explanation-input")).toHaveValue("from outside");
    expect(screen.queryByTestId("node-explanation-conflict")).toBeNull();
  });

  it("never saves typed text over a file that changed elsewhere until the person says so", async () => {
    const onSave = vi.fn();
    const { rerender } = render(<NodeExplanationEdit value="old" onSave={onSave} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    const input = () => screen.getByTestId("node-explanation-input");
    fireEvent.change(input(), { target: { value: "mine" } });
    rerender(<NodeExplanationEdit value="from outside" onSave={onSave} labels={labels} />);
    expect(input()).toHaveValue("mine");
    fireEvent.keyDown(input(), { key: "Enter", metaKey: true });
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "저장" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "파일의 새 글 보기" }));
    expect(input()).toHaveValue("from outside");
    // The text put aside still counts as unsaved.
    fireEvent.keyDown(input(), { key: "Escape" });
    act(() => answerAskedClose(false));
    fireEvent.click(screen.getByRole("button", { name: "쓰던 글로 돌아가기" }));
    expect(input()).toHaveValue("mine");
    fireEvent.click(screen.getByTestId("node-explanation-save"));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("mine"));
  });

  it("keeps the conflict when typing passes through the text the person started from", () => {
    const { rerender } = render(<NodeExplanationEdit value="" onSave={vi.fn()} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    const input = screen.getByTestId("node-explanation-input");
    fireEvent.change(input, { target: { value: "m" } });
    rerender(<NodeExplanationEdit value="from outside" onSave={vi.fn()} labels={labels} />);
    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveValue("");
    expect(screen.getByTestId("node-explanation-conflict")).toHaveTextContent("밖에서 바뀜");
  });

  it("keeps typed text the file once agreed with when the file changes again", () => {
    const { rerender } = render(<NodeExplanationEdit value="old" onSave={vi.fn()} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    const input = screen.getByTestId("node-explanation-input");
    fireEvent.change(input, { target: { value: "mine" } });
    rerender(<NodeExplanationEdit value="mine" onSave={vi.fn()} labels={labels} />);
    expect(screen.queryByTestId("node-explanation-conflict")).toBeNull();
    rerender(<NodeExplanationEdit value="third" onSave={vi.fn()} labels={labels} />);
    expect(input).toHaveValue("mine");
    expect(screen.getByTestId("node-explanation-conflict")).toHaveTextContent("밖에서 바뀜");
  });

  it("follows the file again once what was typed is undone", () => {
    const { rerender } = render(<NodeExplanationEdit value="old" onSave={vi.fn()} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    const input = screen.getByTestId("node-explanation-input");
    fireEvent.change(input, { target: { value: "oldx" } });
    fireEvent.change(input, { target: { value: "old" } });
    rerender(<NodeExplanationEdit value="from outside" onSave={vi.fn()} labels={labels} />);
    expect(input).toHaveValue("from outside");
    expect(screen.queryByTestId("node-explanation-conflict")).toBeNull();
  });

  it("keeps why a save was refused beside the text until the next save", async () => {
    const onSave = vi.fn().mockRejectedValueOnce(codedFailure("write-refused", "capabilities/pay.md")).mockResolvedValueOnce(undefined);
    render(<NodeExplanationEdit value="auth flow" onSave={onSave} labels={labels} />);
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    fireEvent.change(screen.getByTestId("node-explanation-input"), { target: { value: "my words" } });
    fireEvent.click(screen.getByTestId("node-explanation-save"));
    expect(await screen.findByTestId("node-explanation-refusal")).toHaveTextContent("Not saved. The app is not allowed to change this file.");
    expect(screen.getByTestId("node-explanation-input")).toHaveValue("my words");
    fireEvent.click(screen.getByTestId("node-explanation-save"));
    await screen.findByTestId("node-explanation-read");
  });
});
