import { draw as gridDraw } from "../../render/grid";
import { drawRealmStars, drawStarDust } from "../../render/starfield";
import { worldToScreen } from "../camera/topology-camera-math";
import type { FrameInputs } from "./frame-begin";

export function paintBackdrop(frame: FrameInputs): void {
  const { viewportWidth, viewportHeight, farT, domeRamp, gridPattern,
    reducedMotion, tokens, dustPoints,
    realmDustParallax, wardingRing, realmStarPoints, camera, ctx, gridOrigin } = frame;
  gridDraw(ctx, {
    viewportWidth,
    viewportHeight,
    farT: Math.max(farT, domeRamp, 0),
    gridPattern,
    originX: gridOrigin.x,
    originY: gridOrigin.y,
  }, {
    canvasBgNear: tokens.canvasBgNear,
    canvasBgFar: tokens.canvasBgFar,
    vignetteBaseAlpha: tokens.vignetteBaseAlpha,
    vignetteFarAlpha: tokens.vignetteFarAlpha,
  });
  drawStarDust(ctx, {
    points: dustPoints,
    farT: Math.max(farT, 0),
    // The caller already scaled ctx by the device pixel ratio.
    devicePixelRatio: 1,
    opacityScale: 1,
    originX: reducedMotion ? 0 : gridOrigin.x,
    originY: reducedMotion ? 0 : gridOrigin.y,
    radialParallax: reducedMotion ? 0 : realmDustParallax,
  });
  if (wardingRing !== null && realmStarPoints !== null && realmStarPoints.length > 0) {
    const wc = worldToScreen(camera, viewportWidth, viewportHeight, wardingRing.centerX, wardingRing.centerY);
    drawRealmStars(ctx, {
      points: realmStarPoints,
      originX: gridOrigin.x,
      originY: gridOrigin.y,
      clip: { cx: wc.x, cy: wc.y, radius: wardingRing.radius * camera.scale.value },
      devicePixelRatio: 1,
      radialParallax: realmDustParallax,
      reducedMotion,
    });
  }
}
