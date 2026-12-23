import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useTranslations } from "use-intl";

import { focusMapCanvasWhenReady } from "@/shared/lib/map-canvas/focus-map-canvas";
import { Button } from "@/shared/ui/controls/button";

import { measureArrangeNoticePlace, type NoticePlace } from "./arrange-notice-place";
import { createFrameLoop } from "@/shared/lib/scheduling/frame-loop";

const samePlace = (a: NoticePlace | null, b: NoticePlace | null) =>
  a === b || (a !== null && b !== null && a.left === b.left && a.top === b.top && a.maxWidth === b.maxWidth);

/**
 * Says over the last drawn map that its layout gave no picture, and offers to arrange it again.
 * It stands in the free map, clear of the panels, the key and the tool row
 * (`arrange-notice-place.ts`), and moves when they do. A menu open over it covers it, since the tool
 * row stands one layer higher while one is open. It stays until a layout settles or the reader asks
 * again; it never takes focus on its own, and the camera does not frame around it.
 * Arrange again takes the notice and its focused button away, so focus goes to the map first.
 */
export function ArrangeFailedNotice({ code, onArrangeAgain, canvasRef }: { code: string; onArrangeAgain: () => void; canvasRef: RefObject<HTMLCanvasElement | null> }) {
  const t = useTranslations("mapEntry");
  const noticeRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<NoticePlace | null>(null);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const notice = noticeRef.current;
    if (!canvas || !notice) return;
    const frames = createFrameLoop(() => { measure(); });
    const measure = () => {
      const next = measureArrangeNoticePlace(canvas, notice);
      setPlace((previous) => (samePlace(previous, next) ? previous : next));
    };
    // Panels open, close and slide by changing the page; one measure per frame follows them.
    const schedule = (changes?: MutationRecord[]) => {
      if (changes?.every((change) => notice.contains(change.target))) return;
      frames.request();
    };
    measure();
    const pageChanges = new MutationObserver(schedule);
    pageChanges.observe(canvas.ownerDocument.body, { subtree: true, childList: true, attributes: true });
    const resizes = new ResizeObserver(() => schedule());
    resizes.observe(canvas);
    resizes.observe(notice);
    return () => {
      pageChanges.disconnect();
      resizes.disconnect();
      frames.stop();
    };
  }, [canvasRef]);
  return (
    <div
      ref={noticeRef}
      data-testid="map-arrange-failed"
      data-code={code}
      data-topology-camera-obstacle="none"
      role="status"
      aria-live="polite"
      style={place ? { left: place.left, top: place.top, maxWidth: place.maxWidth } : { left: 0, top: 0 }}
      className="motion-swap-in pointer-events-auto absolute z-20 flex w-max flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--map-panel-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] py-2 pl-3.5 pr-2 shadow-[var(--map-panel-shadow)] data-[placed=false]:invisible"
      data-placed={place !== null}
    >
      <p className="min-w-0 flex-1 text-body leading-body text-[color:var(--map-panel-text-primary)]">{t("arrangeFailed")}</p>
      <Button variant="outline" size="sm" data-testid="map-arrange-again" onClick={() => {
        focusMapCanvasWhenReady();
        onArrangeAgain();
      }}>
        {t("arrangeAgain")}
      </Button>
    </div>
  );
}
