import type { NodeMotionTokens } from '../model/node-motion';

/** The `--organization-map-*` family (`app/styles/organization-map-tokens.css`), read once per mount. */
export interface OrganizationMapTokens {
  ink: {
    nodeFill: string;
    nodeRing: string;
    glyph: string;
    title: string;
    titleHub: string;
    titleAnchor: string;
    titleStrong: string;
    link: string;
    linkFaint: string;
    linkLit: string;
    stub: string;
    ground: string;
    selectedRing: string;
    focusRing: string;
    differs: string;
    pastDue: string;
  };
  /** The four pools' hues, and under reduced transparency their flat tints. */
  pools: string[];
  poolFlats: string[];
  poolAlpha: number;
  /** Reduced transparency: each pool is a flat, opaque tint. */
  poolSolid: boolean;
  radius: number;
  stepRatio: number;
  hubRadiusTop: number;
  hubRadiusChild: number;
  titleMinPx: number;
  lineClear: number;
  dotBelowPx: number;
  pickMinPx: number;
  titlePx: number;
  titleGapPx: number;
  linkLabelPx: number;
  recedeAlpha: number;
  stubLength: number;
  stubRing: number;
  hysteresisPx: number;
  motion: NodeMotionTokens;
  cameraAngfreqInteractive: number;
  cameraAngfreqTransition: number;
  releaseWindowMs: number;
  flickMinSpeed: number;
  scaleMax: number;
  zoomOutRatio: number;
  fitMarginPx: number;
  fontFamily: string;
}

export function readOrganizationMapTokens(element: Element): OrganizationMapTokens {
  const style = getComputedStyle(element);
  const raw = (name: string) => style.getPropertyValue(`--organization-map-${name}`).trim();
  const num = (name: string, fallback: number) => {
    const value = Number.parseFloat(raw(name));
    return Number.isFinite(value) ? value : fallback;
  };
  const ink = (name: string) => raw(name) || 'gray';
  return {
    ink: {
      nodeFill: ink('node-fill'),
      nodeRing: ink('node-ring'),
      glyph: ink('glyph'),
      title: ink('title'),
      titleHub: ink('title-hub'),
      titleAnchor: ink('title-anchor'),
      titleStrong: ink('title-strong'),
      link: ink('link'),
      linkFaint: ink('link-faint'),
      linkLit: ink('link-lit'),
      stub: ink('stub'),
      ground: ink('ground'),
      selectedRing: ink('selected-ring'),
      focusRing: ink('focus-ring'),
      differs: ink('differs'),
      pastDue: ink('past-due'),
    },
    pools: [1, 2, 3, 4].map((index) => ink(`pool-${index}`)),
    poolFlats: [1, 2, 3, 4].map((index) => ink(`pool-flat-${index}`)),
    poolAlpha: num('pool-alpha', 0.13),
    poolSolid: num('pool-solid', 0) > 0,
    radius: num('node-radius', 14),
    stepRatio: num('node-step-ratio', 1.26),
    hubRadiusTop: num('hub-radius-top', 28),
    hubRadiusChild: num('hub-radius-child', 22),
    titleMinPx: num('title-min-px', 8),
    lineClear: num('line-clear', 4),
    dotBelowPx: num('dot-below-px', 5),
    pickMinPx: num('pick-min-px', 6),
    titlePx: num('title-px', 11),
    titleGapPx: num('title-gap-px', 4),
    linkLabelPx: num('link-label-px', 10),
    recedeAlpha: num('recede-alpha', 0.16),
    stubLength: num('stub-length', 9),
    stubRing: num('stub-ring', 2.6),
    hysteresisPx: num('hysteresis-px', 7),
    motion: {
      tugOneHop: num('tug-1hop', 0.45),
      tugTwoHop: num('tug-2hop', 0.15),
      tugRadius: num('tug-radius', 600),
      mass: { heavyDegree: num('mass-heavy-degree', 12), angFreq: num('mass-angfreq', 16), heavyZeta: num('mass-heavy-zeta', 0.55) },
      dropMax: num('drop-max', 14),
    },
    cameraAngfreqInteractive: num('camera-angfreq-interactive', 15),
    cameraAngfreqTransition: num('camera-angfreq-transition', 4.7),
    releaseWindowMs: num('release-window-ms', 80),
    flickMinSpeed: num('flick-min-speed', 0.05),
    scaleMax: num('scale-max', 3),
    zoomOutRatio: num('zoom-out-ratio', 0.5),
    fitMarginPx: num('fit-margin-px', 56),
    fontFamily: style.fontFamily || 'sans-serif',
  };
}
