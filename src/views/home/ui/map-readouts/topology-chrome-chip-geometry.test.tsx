import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

import { IntlProvider } from "use-intl";
import enMessages from "../../../../../messages/en.json";
import { CHROME_STATUS_CHIP_CLASS } from "@/shared/ui/controls/chrome-chip";
import { ChromeSegment } from "@/shared/ui/controls/chrome-group";
import { SearchHint } from "@/widgets/search-hint";
import { MapCameraGroup } from "@/widgets/topology-controls";
import { TopologyRealmChip } from "./TopologyRealmChip";
import { TopologyPathChip } from "./TopologyPathChip";

/**
 * The top-centre chips share `ChromeChip`'s spec and must not re-apply `topology-ui-scale`:
 * the `SearchHint` wrapper already does, and nested zoom makes a chip outgrow its siblings.
 */
describe("top chrome status chip geometry", () => {
  it("the shared geometry class carries chrome-tile-size height, chrome-radius and chrome-border tokens", () => {
    expect(CHROME_STATUS_CHIP_CLASS).toContain("h-[var(--chrome-tile-size)]");
    expect(CHROME_STATUS_CHIP_CLASS).toContain("rounded-[var(--chrome-radius)]");
    expect(CHROME_STATUS_CHIP_CLASS).toContain("border-[color:var(--chrome-border)]");
    expect(CHROME_STATUS_CHIP_CLASS).toContain("bg-[color:var(--chrome-surface)]");
    expect(CHROME_STATUS_CHIP_CLASS).toContain("shadow-[var(--chrome-shadow)]");
  });

  it("the geometry class excludes topology-ui-scale to avoid a doubled nested zoom", () => {
    expect(CHROME_STATUS_CHIP_CLASS).not.toContain("topology-ui-scale");
  });

  it("the realm chip uses the geometry class unchanged without reapplying its own scale", () => {
    render(
      <TopologyRealmChip title="AI Agent Partner" beforeLabel="" afterLabel="만 보는 중" clearAriaLabel="전체 지도" onClear={() => {}} />,
    );
    const chip = screen.getByTestId("topology-realm-chip");
    expect(chip.className).toBe(CHROME_STATUS_CHIP_CLASS);
    expect(chip.className).not.toContain("topology-ui-scale");
  });

  it("the path chip uses the geometry class unchanged", () => {
    render(
      <TopologyPathChip
        label="A → B · 2홉"
        resolved={false}
        copyPacketLabel="복사"
        copyPacketCopied={false}
        copyPacketAriaLabel="패킷 복사"
        copyPacketCopiedAriaLabel="복사됨"
        onCopyPacket={() => {}}
        clearAriaLabel="지우기"
        onClear={() => {}}
      />,
    );
    const chip = screen.getByTestId("topology-path-chip");
    expect(chip.className).toBe(CHROME_STATUS_CHIP_CLASS);
    expect(chip.className).not.toContain("topology-ui-scale");
  });
});

/**
 * One surface per job: segments sit inside their group's single border and each one says what it
 * does in a word (or teaches its key), so no bare icon tile is left to guess.
 */
describe("map chrome groups", () => {
  it("draws the command bar and the camera group as two bordered surfaces whose segments all carry a word", () => {
    const { container } = render(
      <IntlProvider locale="en" messages={enMessages}>
        <SearchHint
          onOpenSearch={() => {}}
          onRelayout={() => {}}
          folderSegment={<ChromeSegment>vault</ChromeSegment>}
          recentSegment={<ChromeSegment>Recent</ChromeSegment>}
        />
        <MapCameraGroup onFitView={() => {}} onOpenShortcuts={() => {}} />
      </IntlProvider>,
    );
    const bordered = [...container.querySelectorAll<HTMLElement>("*")].filter((element) =>
      element.className.includes?.("border-[color:var(--chrome-border)]"),
    );
    expect(bordered.map((element) => element.dataset.testid)).toEqual(["map-command-bar", "map-camera-group"]);
    for (const segment of container.querySelectorAll<HTMLElement>("[data-chrome-segment]")) {
      expect(segment.className, "a segment draws no border of its own").not.toContain("border-[color:var(--chrome-border)]");
      const word = segment.querySelector("[data-chip-label]")?.textContent?.trim();
      const key = segment.querySelector("[data-chip-kbd]")?.textContent?.trim();
      expect(word || key, `${segment.dataset.testid ?? "a segment"} has no visible word or key`).toBeTruthy();
    }
  });
});
