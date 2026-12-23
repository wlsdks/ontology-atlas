import { act, renderHook } from "@testing-library/react";
import { createMemoryHistory } from "@tanstack/react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const held = vi.hoisted(() => ({
  router: { history: null as unknown as ReturnType<typeof import("@tanstack/react-router").createMemoryHistory> },
  example: false,
  close: vi.fn(),
  openExample: vi.fn(),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useRouter: () => held.router,
}));
vi.mock("@/entities/vault-session/model/vault-provider/LocalVaultProvider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/vault-session/model/vault-provider/LocalVaultProvider")>()),
  useLocalVaultState: () => ({ example: held.example }),
  useLocalVaultActions: () => ({ close: held.close, openExample: held.openExample }),
}));

import { useBackLeavesExample } from "./use-back-leaves-example";

const history = () => held.router.history;

beforeEach(() => {
  held.router.history = createMemoryHistory({ initialEntries: ["/ko/changes", "/ko/"] });
  held.example = false;
  held.close.mockReset().mockImplementation(() => void (held.example = false));
  held.openExample.mockReset().mockImplementation(async () => {
    held.example = true;
    return "opened";
  });
});

describe("Back from the example", () => {
  it("comes to the start screen and closes the example, not the screen before it", async () => {
    const { result } = renderHook(() => useBackLeavesExample());
    await act(async () => void (await result.current(Promise.resolve(null))));
    expect(held.close).not.toHaveBeenCalled();

    act(() => history().push("/ko/?p=domain%3Aorders"));
    act(() => history().back());
    expect(held.close).not.toHaveBeenCalled();

    act(() => history().back());
    expect(held.close).toHaveBeenCalledTimes(1);
    expect(history().location.pathname).toBe("/ko/");
  });

  it("closes it when Back comes from another screen of the example", async () => {
    const { result, unmount } = renderHook(() => useBackLeavesExample());
    await act(async () => void (await result.current(Promise.resolve(null))));
    act(() => history().push("/ko/projects"));
    unmount();
    history().go(-2);
    renderHook(() => useBackLeavesExample());
    expect(held.close).toHaveBeenCalledTimes(1);
  });

  it("adds no step when the example did not open, or the person has gone elsewhere", async () => {
    const { result } = renderHook(() => useBackLeavesExample());
    held.openExample.mockResolvedValueOnce("missing");
    await act(async () => void (await result.current(Promise.resolve(null))));
    expect(history().length).toBe(2);
    act(() => history().push("/ko/projects"));
    await act(async () => void (await result.current(Promise.resolve(null))));
    expect(history().length).toBe(3);
  });
});
