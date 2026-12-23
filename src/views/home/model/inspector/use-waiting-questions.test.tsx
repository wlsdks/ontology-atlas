import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const folder = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("use-intl", () => ({ useLocale: () => "en" }));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-for-you", () => ({ readForYouRows: folder.read }));

import { useWaitingQuestions } from "./use-waiting-questions";

const label = { name: null, domain: null };
const question = (slug: string, line: number) => ({ ...label, slug, line, statement: `Question ${line}?` });

beforeEach(() => {
  folder.read.mockReset();
  folder.read.mockResolvedValue({
    kept: [{ ...label, slug: "domains/billing", note: null, questions: [] }],
    questions: [question("capabilities/pay", 9), question("capabilities/pay", 12), question("capabilities/ship", 4)],
    documents: [],
  });
});

it("counts what the chosen concept's document asks and points at its row", async () => {
  const { result, rerender } = renderHook(({ slug }: { slug: string | null }) => useWaitingQuestions("/shop", slug, 1), { initialProps: { slug: "capabilities/pay" as string | null } });
  await waitFor(() => expect(result.current).toEqual({ questions: 2, address: { to: "/$locale/for-you/", search: { concept: "capabilities/pay" } } }));
  rerender({ slug: "domains/billing" });
  expect(result.current?.questions).toBe(0);
  rerender({ slug: "capabilities/cart" });
  expect(result.current).toBeNull();
  expect(folder.read).toHaveBeenCalledTimes(1);
});

it("asks nothing before a concept is chosen, and again once the folder changes", async () => {
  const { result, rerender } = renderHook(({ slug, stamp }: { slug: string | null; stamp: number }) => useWaitingQuestions("/shop", slug, stamp), { initialProps: { slug: null as string | null, stamp: 1 } });
  expect(folder.read).not.toHaveBeenCalled();
  rerender({ slug: "capabilities/ship", stamp: 1 });
  await waitFor(() => expect(result.current?.questions).toBe(1));
  folder.read.mockResolvedValue({ kept: [], questions: [], documents: [] });
  rerender({ slug: "capabilities/ship", stamp: 2 });
  await waitFor(() => expect(result.current).toBeNull());
});
