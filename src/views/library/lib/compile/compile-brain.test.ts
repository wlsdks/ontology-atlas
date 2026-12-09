import { describe, expect, it } from "vitest";

import { resolveCompileBrain } from "./compile-brain";

/**
 * Covers a stored answer naming a brain the machine no longer offers: it must fall back, not run the
 * wrong brain or stay stored.
 */

describe("resolveCompileBrain — both available", () => {
  it("runs the coding agent when nobody has chosen", () => {
    // The default, not a precedence: the agent opens formats the runner cannot, so an
    // unanswered folder gets the brain that finishes more of the job.
    expect(resolveCompileBrain({ agentAvailable: true, localAvailable: true, stored: null })).toEqual({
      brain: "agent",
      choosable: true,
      staleChoice: false,
    });
  });

  it("runs the stored choice, including the local one", () => {
    // The whole reason the picker exists: a sensitive folder is sent to the runner on this
    // machine deliberately, and a precedence rule would take that choice away.
    expect(resolveCompileBrain({ agentAvailable: true, localAvailable: true, stored: "local" })).toEqual({
      brain: "local",
      choosable: true,
      staleChoice: false,
    });
    expect(resolveCompileBrain({ agentAvailable: true, localAvailable: true, stored: "agent" })).toEqual({
      brain: "agent",
      choosable: true,
      staleChoice: false,
    });
  });
});

describe("resolveCompileBrain — one available", () => {
  it("runs the only one there and draws no picker", () => {
    expect(resolveCompileBrain({ agentAvailable: true, localAvailable: false, stored: null })).toEqual({
      brain: "agent",
      choosable: false,
      staleChoice: false,
    });
    expect(resolveCompileBrain({ agentAvailable: false, localAvailable: true, stored: null })).toEqual({
      brain: "local",
      choosable: false,
      staleChoice: false,
    });
  });

  it("falls back and reports the stored choice stale when it names the missing one", () => {
    expect(resolveCompileBrain({ agentAvailable: true, localAvailable: false, stored: "local" })).toEqual({
      brain: "agent",
      choosable: false,
      staleChoice: true,
    });
    expect(resolveCompileBrain({ agentAvailable: false, localAvailable: true, stored: "agent" })).toEqual({
      brain: "local",
      choosable: false,
      staleChoice: true,
    });
  });

  it("leaves a stored choice alone when it names the one that is there", () => {
    expect(
      resolveCompileBrain({ agentAvailable: true, localAvailable: false, stored: "agent" }).staleChoice,
    ).toBe(false);
    expect(
      resolveCompileBrain({ agentAvailable: false, localAvailable: true, stored: "local" }).staleChoice,
    ).toBe(false);
  });
});

describe("resolveCompileBrain — neither available", () => {
  it("names no brain and clears whatever was stored", () => {
    expect(resolveCompileBrain({ agentAvailable: false, localAvailable: false, stored: null })).toEqual({
      brain: null,
      choosable: false,
      staleChoice: false,
    });
    expect(resolveCompileBrain({ agentAvailable: false, localAvailable: false, stored: "agent" })).toEqual({
      brain: null,
      choosable: false,
      staleChoice: true,
    });
  });
});
