import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChangeBaseline } from "@/shared/lib/open-vault/graph-protocol";
import {
  getChangeBaseline,
  keepChangeBaseline,
  renewFirstForms,
  restorePersistedBaseline,
  setChangeBaselineScope,
  shouldAutoMarkBaseline,
  useChangeBaseline,
} from "./change-baseline-store";

const node = (id: string) => ({ id });
const nodes = [node("a"), node("b")];
/** The baseline Rust makes of a folder holding `held`. */
const marked = (held: readonly { id: string }[], takenAt: number): ChangeBaseline => ({
  v: 2, takenAt, ids: held.map(({ id }) => id), sigs: held.map((_, at) => at), kinds: [], kindOf: held.map(() => -1), types: [], edges: [],
});
const mark = (held: readonly { id: string }[], takenAt: number) => keepChangeBaseline(marked(held, takenAt));

/** Storage happens only once the vault is known, so every spec sets a scope first. */
const VAULT_A = "local:alpha";
const VAULT_B = "local:bravo";
const keyFor = (scope: string) => `demo:change-baseline:v2:${scope}`;
const firstFormKeyFor = (scope: string) => `demo:change-baseline:v1:${scope}`;
const storedKeys = () =>
  Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i)).filter((key) =>
    key?.startsWith("demo:change-baseline"),
  );

beforeEach(() => {
  setChangeBaselineScope(VAULT_A);
});

afterEach(() => {
  vi.restoreAllMocks();
  forgetBaselineInMemory();
  try {
    window.localStorage.clear();
  } catch {
    /* ignore */
  }
});

describe("change-baseline-store", () => {
  it("starts with a null baseline", () => {
    expect(getChangeBaseline()).toBeNull();
  });

  it("stores a snapshot on mark", () => {
    mark(nodes, 123);
    const b = getChangeBaseline();
    expect(b).not.toBeNull();
    expect(b?.takenAt).toBe(123);
    expect(b?.sigs).toHaveLength(2);
  });

  it("rerenders useChangeBaseline on mark", () => {
    const { result } = renderHook(() => useChangeBaseline());
    expect(result.current).toBeNull();
    act(() => mark(nodes, 5));
    expect(result.current?.takenAt).toBe(5);
  });

  it("shares one baseline across subscribers", () => {
    const a = renderHook(() => useChangeBaseline());
    const b = renderHook(() => useChangeBaseline());
    act(() => mark(nodes, 9));
    expect(a.result.current?.takenAt).toBe(9);
    expect(b.result.current?.takenAt).toBe(9);
  });
});

describe("change-baseline-store persistence", () => {
  const more = [node("a"), node("b"), node("c")]; // Overlaps a,b, so it restores.

  it("persists to a vault-scoped localStorage key on mark", () => {
    mark(nodes, 77);
    expect(storedKeys()).toEqual([keyFor(VAULT_A)]);
  });

  it("reports a baseline storage refuses and keeps it for the session", () => {
    mark(nodes, 1);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
    mark(nodes, 2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(getChangeBaseline()?.takenAt).toBe(2);
    expect(storedKeys()).toEqual([]);
  });

  it("evicts other folders' baselines only when storage refuses a save", () => {
    mark(nodes, 1);
    setChangeBaselineScope(VAULT_B);
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    }).mockImplementation(function (this: Storage, key: string, value: string) {
      setItem.call(this, key, value);
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mark([node("x"), node("y")], 2);
    expect(storedKeys()).toEqual([keyFor(VAULT_B)]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("restores a persisted baseline for an overlapping vault", () => {
    mark(nodes, 42); // a,b persisted.
    reopenVaultA();
    expect(getChangeBaseline()).toBeNull();
    const ok = restorePersistedBaseline(more); // a,b exist: full overlap.
    expect(ok).toBe(true);
    expect(getChangeBaseline()?.takenAt).toBe(42);
  });

  it("does not restore for a different vault", () => {
    mark(nodes, 42); // a,b
    reopenVaultA();
    const ok = restorePersistedBaseline([node("x"), node("y")]); // No overlap.
    expect(ok).toBe(false);
    expect(getChangeBaseline()).toBeNull();
  });

  it("does not overwrite an existing baseline on restore", () => {
    mark(nodes, 1);
    expect(restorePersistedBaseline(nodes)).toBe(false);
  });

  it("returns false on restore when nothing is persisted", () => {
    expect(restorePersistedBaseline(nodes)).toBe(false);
  });
});

/** Drops the in-memory baseline and keeps localStorage, as a reload would: a scope change forgets it. */
function forgetBaselineInMemory() {
  setChangeBaselineScope("local:elsewhere");
}

function reopenVaultA() {
  forgetBaselineInMemory();
  setChangeBaselineScope(VAULT_A);
}

/** A vault switch must drop the previous baseline; the overlap guard runs only on restore. */
describe("change-baseline-store vault switching", () => {
  const bravoNodes = [node("x"), node("y")];

  it("drops the previous vault's baseline when the scope changes", () => {
    mark(nodes, 42);
    expect(getChangeBaseline()?.takenAt).toBe(42);

    setChangeBaselineScope(VAULT_B);

    expect(getChangeBaseline()).toBeNull();
  });

  it("stores each vault's baseline under its own key", () => {
    mark(nodes, 42);
    setChangeBaselineScope(VAULT_B);
    mark(bravoNodes, 99);

    expect(window.localStorage.getItem(keyFor(VAULT_A))).not.toBeNull();
    expect(window.localStorage.getItem(keyFor(VAULT_B))).not.toBeNull();

    // Returning to A restores A's own baseline.
    setChangeBaselineScope(VAULT_A);
    expect(restorePersistedBaseline(nodes)).toBe(true);
    expect(getChangeBaseline()?.takenAt).toBe(42);
  });

  it("stores nothing when the vault is unknown", () => {
    // The unscoped singleton cannot be rebuilt, so fail-closed is checked from the restore side.
    setChangeBaselineScope(VAULT_B);
    expect(restorePersistedBaseline(bravoNodes)).toBe(false);
  });
});

describe("change-baseline-store carry-over from the first stored form", () => {
  const firstForm = (takenAt: number) =>
    JSON.stringify({ v: 1, nodeSigs: [["a", "sig a"], ["b", "sig b"]], nodeKinds: [], edgeKeys: [], takenAt });
  const renew = vi.fn(async (first: { takenAt: number }) => marked(nodes, first.takenAt));

  beforeEach(() => {
    renew.mockClear();
  });

  it("moves every folder's first-form entry to its own key, renewed, and restores each", async () => {
    window.localStorage.setItem(firstFormKeyFor(VAULT_A), firstForm(7));
    window.localStorage.setItem(firstFormKeyFor(VAULT_B), firstForm(8));
    window.localStorage.setItem("demo:change-baseline:v1", firstForm(9));
    await renewFirstForms(renew);
    expect(storedKeys().sort()).toEqual([keyFor(VAULT_A), keyFor(VAULT_B)]);
    expect(renew.mock.calls.map(([first]) => first.takenAt).sort()).toEqual([7, 8]);
    expect(restorePersistedBaseline(nodes)).toBe(true);
    expect(getChangeBaseline()?.takenAt).toBe(7);
    setChangeBaselineScope(VAULT_B);
    expect(restorePersistedBaseline(nodes)).toBe(true);
    expect(getChangeBaseline()?.takenAt).toBe(8);
  });

  it("keeps an entry Rust could not renew, for the next start", async () => {
    window.localStorage.setItem(firstFormKeyFor(VAULT_A), firstForm(7));
    await expect(renewFirstForms(() => Promise.reject(new Error("stale-revision")))).rejects.toThrow("stale-revision");
    expect(storedKeys()).toEqual([firstFormKeyFor(VAULT_A)]);
  });

  it("drops an unreadable entry and never replaces a baseline in today's form", async () => {
    mark(nodes, 42);
    window.localStorage.setItem(firstFormKeyFor(VAULT_A), firstForm(7));
    window.localStorage.setItem(firstFormKeyFor(VAULT_B), "not json");
    await renewFirstForms(renew);
    expect(renew).not.toHaveBeenCalled();
    expect(storedKeys()).toEqual([keyFor(VAULT_A)]);
    reopenVaultA();
    restorePersistedBaseline(nodes);
    expect(getChangeBaseline()?.takenAt).toBe(42);
  });
});

describe("shouldAutoMarkBaseline", () => {
  it("returns true for a local vault with nodes and no baseline", () => {
    expect(shouldAutoMarkBaseline({ mode: "local", hasBaseline: false, nodeCount: 5 })).toBe(true);
  });
  it("returns false while no folder is open", () => {
    expect(shouldAutoMarkBaseline({ mode: "no-folder", hasBaseline: false, nodeCount: 5 })).toBe(false);
  });
  it("returns false when a baseline exists", () => {
    expect(shouldAutoMarkBaseline({ mode: "local", hasBaseline: true, nodeCount: 5 })).toBe(false);
  });
  it("returns false with no nodes", () => {
    expect(shouldAutoMarkBaseline({ mode: "local", hasBaseline: false, nodeCount: 0 })).toBe(false);
  });
});
