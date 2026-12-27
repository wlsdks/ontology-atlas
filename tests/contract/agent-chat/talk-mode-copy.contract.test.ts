import { describe, expect, it } from "vitest";

import en from "../../../messages/en.json";
import ko from "../../../messages/ko.json";
import { MEASURED_MODE_IDS, modeCopyKey } from "@/features/agent-talk/model/session-choices/mode-copy";

/**
 * Every translated mode id exists in both languages; an unknown id gets no translation key, since an
 * invented line is an unverified promise.
 */
type Bundle = { agentTalk?: { modeName?: Record<string, string>; modeHint?: Record<string, string> } };

const bundles: Array<[string, Bundle]> = [
  ["ko", ko as unknown as Bundle],
  ["en", en as unknown as Bundle],
];

describe("work-mode copy", () => {
  it("the list of modes to translate is not empty — otherwise what follows idles", () => {
    expect(MEASURED_MODE_IDS.length).toBeGreaterThanOrEqual(5);
  });

  describe.each(bundles)("%s", (_locale, bundle) => {
    it("the description is one line — it is text read inside a list", () => {
      for (const id of MEASURED_MODE_IDS) {
        const hint = bundle.agentTalk?.modeHint?.[id] ?? "";
        expect(hint.length, `${id}`).toBeLessThan(60);
        expect(hint).not.toContain("\n");
      }
    });

    it("names and describes every measured mode, and no other", () => {
      expect(Object.keys(bundle.agentTalk?.modeName ?? {}).sort()).toEqual([...MEASURED_MODE_IDS].sort());
      expect(Object.keys(bundle.agentTalk?.modeHint ?? {}).sort()).toEqual([...MEASURED_MODE_IDS].sort());
      const copy = [bundle.agentTalk?.modeName, bundle.agentTalk?.modeHint].flatMap((lines) => Object.entries(lines ?? {}));
      expect(copy.filter(([, line]) => line.trim() === "").map(([id]) => id)).toEqual([]);
    });
  });

  it("an unknown mode is not translated — the adapter name is used as it is", () => {
    expect(modeCopyKey("bypassPermissions")).toBeNull();
    expect(modeCopyKey("acceptEdits")).toBeNull();
    expect(modeCopyKey("some-new-mode")).toBeNull();
    expect(modeCopyKey(null)).toBeNull();
  });

  it("it does not waver over differences in adapter notation", () => {
    expect(modeCopyKey("dontAsk")).toBe("dontask");
    expect(modeCopyKey(" Read-Only ")).toBe("read-only");
    expect(modeCopyKey("default")).toBe("default");
  });
});
