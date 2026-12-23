import { render, screen } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "../../../../messages/en.json";
import type { SourceCopyJob } from "../lib/sources/add-sources";
import { SourceCopyLine } from "./SourceCopyLine";

function Line({ job }: { job: SourceCopyJob }) {
  return <SourceCopyLine job={job} onStop={vi.fn()} onShowSkipped={vi.fn()} t={useTranslations("library")} />;
}

function failed(fromNoteVault: boolean): SourceCopyJob {
  return {
    id: "copy", phase: "done", done: 1, total: 1, added: 0, skipped: [], skippedUnlisted: {},
    failed: [{ name: "Beta.md", reason: "source-changed-since-offered" }], failureReason: "source-changed-since-offered",
    truncatedAt: null, fromNoteVault, results: [],
  };
}

describe("a copy that failed", () => {
  it.each([[true, /vault again/], [false, /Drop it again/]])("tells the person the way back they came by (vault: %s)", (vault, way) => {
    render(<IntlProvider locale="en" messages={messages}><Line job={failed(vault)} /></IntlProvider>);
    expect(screen.getByTestId("library-copy-failed")).toHaveTextContent(way);
  });
});
