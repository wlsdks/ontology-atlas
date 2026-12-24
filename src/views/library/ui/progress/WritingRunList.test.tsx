import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LibraryWikiPage } from "@/entities/docs-vault";
import { sourceRow } from "@/tests/helpers/library-model-literal";

import ko from "../../../../../messages/ko.json";
import type { WritingScreen } from "../../model/progress/use-writing-list";
import type { WritingList, WritingRow } from "../../model/progress/writing-list";
import { WritingRunList } from "./WritingRunList";

const page = { slug: "wiki/a", title: "배송 요금", summary: "건당 3,000원이에요." } as LibraryWikiPage;
const rows: WritingRow[] = [
  { kind: "page", page, source: sourceRow("sources/a.md", "compiled"), hasRing: false },
  { kind: "writing", source: sourceRow("sources/b.md"), hasRing: true },
  { kind: "waiting", source: sourceRow("sources/c.md"), hasRing: false },
];
const press = { onOpenRequest: vi.fn(), onStop: vi.fn(), onResume: vi.fn(), onAsk: vi.fn(), onOpenPage: vi.fn(), next: vi.fn() };

function show(list: Partial<WritingList>, over: Partial<Omit<WritingScreen, "list">> & { chatBeside?: boolean } = {}) {
  cleanup();
  const { chatBeside = false, ...screenOver } = over;
  const made: WritingList = { phase: "writing", rows, written: 1, total: 3, left: [], stray: null, isAsking: false, hasLineRing: false, wasCut: false, ...list };
  render(
    <IntlProvider locale="ko" messages={ko} timeZone="UTC">
      <WritingRunList screen={{ list: made, since: Date.now() - 68_000, more: 0, stopReason: null, ...screenOver }} agentName="Claude Agent" blocked={null} chatBeside={chatBeside}
        onStop={press.onStop} onOpenRequest={press.onOpenRequest} onResume={press.onResume} onContinue={{ count: 4, press: press.next }} onAsk={press.onAsk} onOpenPage={press.onOpenPage} />
    </IntlProvider>,
  );
}
const text = (id: string) => screen.getByTestId(id).textContent;

afterEach(() => vi.clearAllMocks());

describe("the pages as they are written", () => {
  it("counts the pages, says how long, and stops from its own button unless the conversation has it", () => {
    show({});
    expect(text("library-writing-title")).toBe("문서 3개 중 1개를 썼어요");
    expect(text("library-writing-line")).toBe("1분 8초째 쓰고 있어요. 중지해도 쓴 문서는 남아요.");
    fireEvent.click(screen.getByTestId("library-writing-stop"));
    expect(press.onStop).toHaveBeenCalledOnce();
    show({}, { chatBeside: true });
    expect(text("library-writing-line")).toBe("1분 8초째 쓰고 있어요.");
    expect(screen.queryByRole("button", { name: "중지" })).toBeNull();
  });

  it.each([[false, 2], [true, 1]])("says it waits for the person in place of the time, and leads to the request (conversation beside: %s)", (chatBeside, buttons) => {
    show({ isAsking: true, rows: [rows[0]!, { ...rows[1]!, hasRing: false }, rows[2]!] }, { chatBeside });
    expect(text("library-writing-title")).toBe("허락을 기다리고 있어요");
    expect(text("library-writing-line")).toBe("문서 3개 중 1개를 썼어요. 답하면 이어서 해요.");
    expect(document.querySelector("[data-tool-running]")).toBeNull();
    expect(screen.getAllByRole("button", { name: /중지|요청 보기/ })).toHaveLength(buttons);
    fireEvent.click(screen.getByRole("button", { name: "요청 보기" }));
    expect(press.onOpenRequest).toHaveBeenCalledOnce();
  });

  it("names the page a source was written into, and opens it from the row", () => {
    show({ rows: [rows[0]!, { kind: "covered", page, source: sourceRow("sources/b.md", "compiled"), hasRing: false }] });
    const row = screen.getByRole("button", { name: /b\.md/ });
    expect(row.textContent).toContain("「배송 요금」에 함께 썼어요");
    fireEvent.click(row);
    expect(press.onOpenPage).toHaveBeenCalledWith("wiki/a");
  });

  it("opens the finished page from its row and says how many other sources wait", () => {
    show({}, { more: 30 });
    fireEvent.click(screen.getByRole("button", { name: /배송 요금/ }));
    expect(press.onOpenPage).toHaveBeenCalledWith("wiki/a");
    expect(text("library-writing-more")).toBe("자료 30개가 더 기다려요");
  });

  it("writes the rest from where it stopped, saying the open page was not saved only when one was open", () => {
    const left = [rows[1]!.source, rows[2]!.source];
    show({ phase: "stopped", left, wasCut: true });
    expect(text("library-writing-title")).toBe("문서 1개를 쓰고 멈췄어요");
    expect(text("library-writing-line")).toBe("쓴 문서는 그대로 있어요. 쓰던 문서는 저장하지 않았어요.");
    fireEvent.click(screen.getByRole("button", { name: "남은 2개 이어서 쓰기" }));
    expect(press.onResume).toHaveBeenCalledWith(left);
    show({ phase: "failed", left }, { stopReason: "process_exited" });
    expect(text("library-writing-line")).toBe("Claude Agent 연결이 끊겼어요. 쓴 문서는 그대로 있어요.");
  });

  it("offers a question once all are written, or the next sources while some wait", () => {
    show({ phase: "done", written: 3 });
    expect(text("library-writing-title")).toBe("위키 문서 3개를 다 썼어요");
    fireEvent.click(screen.getByRole("button", { name: "질문하기" }));
    expect(press.onAsk).toHaveBeenCalledOnce();
    show({ phase: "done", written: 3 }, { more: 4 });
    fireEvent.click(screen.getByTestId("library-writing-resume"));
    expect(press.next).toHaveBeenCalledOnce();
  });
});
