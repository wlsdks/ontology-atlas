/**
 * Measurement specs mapped to the code they measure. A whole run leaves every measurement out
 * (`playwright.config.ts`, `isWholeRun`), so this mapping is the only way one runs: before merge
 * through `pnpm checks:changed`, after it through a dispatch with `plan_from`.
 */

const notTest = String.raw`(?![^/]*\.test\.)(?![^/]*\.perf\.test\.)`;
const under = (directory) => new RegExp(`^${directory.replaceAll('/', '\\/')}\\/(?:[\\w.-]+\\/)*${notTest}[\\w.-]+\\.tsx?$`);

const MAP = 'src/widgets/ontology-map';
const FLAT = [under(`${MAP}/flat-graph`), /^app\/styles\/map-graph-tokens\.css$/];
const CAMERA = [under(`${MAP}/ui/camera`), under(`${MAP}/model/camera`)];
const FRAME_LOOP = [under(`${MAP}/ui/frame-loop`), under(`${MAP}/ui/loop`), under(`${MAP}/ui/frame-cache`), under(`${MAP}/ui/frame-draw`)];
const NEURAL = [
  under(`${MAP}/neural-gl`),
  under(`${MAP}/model/dome-view/neural`),
  under(`${MAP}/ui/frame-draw/neural`),
  /^src\/widgets\/ontology-map\/tokens\/read-neural-tokens\.ts$/,
  /^src\/views\/home\/ui\/map-readouts\/TopologyNeuralLegend\.tsx$/,
];
const HEX = [
  under(`${MAP}/board`),
  under(`${MAP}/model/board`),
  under(`${MAP}/ui/hex-board`),
  /^src\/widgets\/ontology-map\/render\/hex-board\.ts$/,
  /^src\/widgets\/ontology-map\/ui\/OntologyHexBoardMap\.tsx$/,
];
const DETAIL_PANEL = [under(`${MAP}/ui/detail-panel`), /^src\/widgets\/ontology-map\/ui\/OntologyMapDetailPanel\.tsx$/];
const APP_SHELL = [under('src/app/providers'), under('src/widgets/app-nav-rail')];
const PAGE_WIDTHS = [/^app\/styles\/(?:base-responsive|base-foundation|shell|tokens)\.css$/, under('src/widgets/app-nav-rail')];
const STYLESHEETS = [/^app\/styles\/[\w-]+\.css$/];
const DOOR_STAGE = [under('src/views/first-run/ui/stage'), /^app\/styles\/motion-door-stage\.css$/];
const SETTINGS_CHANGED = [/^src\/widgets\/app-settings-menu\/ui\/settings-(?:changed-list|search-controls)\.tsx$/];

const spec = (order, file, reason, matches) => ({
  order,
  command: `pnpm exec playwright test tests/e2e/${file}`,
  reason,
  matches,
});

export const rules = [
  // The map's Flat graph
  spec(5300, 'map/flat-graph/map-flat-graph.spec.ts', 'the Flat graph drawing or picking changed', FLAT),
  spec(5301, 'map/flat-graph/map-flat-graph-scale.spec.ts', 'the Flat graph at scale changed', FLAT),
  spec(5302, 'map/flat-graph/map-flat-graph-motion.spec.ts', 'the Flat graph attention motion changed', FLAT),
  spec(5303, 'map/flat-graph/map-flat-graph-domain-open.spec.ts', 'an opened Flat domain star changed', FLAT),
  spec(5304, 'map/flat-graph/map-flat-graph-domain-reach.spec.ts', 'a Flat domain reach line changed', FLAT),
  spec(5305, 'map/flat-graph/map-flat-graph-selection-frame.spec.ts', 'framing a Flat selection changed', [...FLAT, ...CAMERA]),
  spec(5306, 'map/flat-graph/map-flat-graph-deselect-refit.spec.ts', 'the Flat glide back to the overview changed', [...FLAT, ...CAMERA]),
  // Camera and input
  spec(5310, 'map/camera/camera-transition.spec.ts', 'the map camera transition changed', CAMERA),
  spec(5311, 'map/agent-built-map.spec.ts', "refitting a map an agent grows, or what the agent's reads do to the map, changed", [
    under(`${MAP}/ui/world/lifecycle`),
    /^src\/views\/home\/model\/use-topology-navigation-actions\.tsx$/,
    /^src\/views\/home\/model\/agent\/use-acp-runtime-controller\.ts$/,
    /^src\/features\/acp-session\/model\/map-presentation\/map-intent\.ts$/,
    /^src\/widgets\/acp-chat-panel\/ui\/chat-panel\/turn\/use-turn-reports\.ts$/,
  ]),
  spec(5312, 'map/camera/map-pan-zoom-speed.spec.ts', 'drag and zoom speed on the map changed', [...CAMERA, under(`${MAP}/ui/input`)]),
  // The frame loop
  spec(5320, 'map/frame-loop/map-frame-allocation.spec.ts', 'per-frame work on the map changed', FRAME_LOOP),
  spec(5321, 'map/frame-loop/map-hover-release.spec.ts', 'the map releasing hover work changed', FRAME_LOOP),
  spec(5322, 'map/frame-loop/map-sleep-frames.spec.ts', 'the map going still changed', FRAME_LOOP),
  spec(5323, 'map/frame-loop/map-first-open-assembly.spec.ts', 'the first-open assembly of the map changed', [
    /^src\/widgets\/ontology-map\/morph\/tier-assembly\.ts$/,
    under(`${MAP}/ui/world/assembly`),
  ]),
  spec(5324, 'map/frame-loop/map-growth-replay.spec.ts', 'the map growth replay changed', [
    /^src\/widgets\/ontology-map\/model\/ambient\/growth-replay\.ts$/,
    /^src\/widgets\/ontology-map\/ui\/world\/lifecycle\/use-topology-growth-replay\.ts$/,
  ]),
  spec(5325, 'map/frame-loop/map-navigation-wait.spec.ts', 'the wait before the map changed', [
    /^src\/app\/providers\/MapNavigationOverlay\.tsx$/,
    /^app\/styles\/map-wait-orbit\.css$/,
  ]),
  // Neural, hex board and tree
  spec(5330, 'map/neural/map-neural-grip.spec.ts', 'turning Neural by hand changed', NEURAL),
  spec(5331, 'map/neural/map-neural-lit.spec.ts', 'lit Neural cells changed', NEURAL),
  spec(5332, 'map/neural/map-neural-impact.spec.ts', 'the Neural impact spread changed', NEURAL),
  spec(5333, 'map/neural/map-neural-painter.spec.ts', 'the Neural WebGL painter or its fallback changed', NEURAL),
  spec(5334, 'map/neural/map-neural-turn-selected.spec.ts', 'turning Neural with a selection changed', NEURAL),
  spec(5335, 'map/neural/map-neural-edge-picking.spec.ts', 'picking a Neural stroke changed', NEURAL),
  spec(5336, 'map/hex-board/map-hex-board.spec.ts', 'the hex board changed', HEX),
  spec(5337, 'map/hex-board/map-hex-frame-work.spec.ts', 'per-frame work on the hex board changed', HEX),
  spec(5338, 'map/tree/map-tree.spec.ts', 'the tree view changed', [
    under(`${MAP}/tree-view`),
    under(`${MAP}/model/tree-view`),
    under(`${MAP}/ui/tree-view`),
    /^src\/widgets\/ontology-map\/ui\/OntologyTreeMap\.tsx$/,
    /^app\/styles\/map-tree-tokens\.css$/,
  ]),
  // Map chrome and panels
  spec(5340, 'map/chrome/map-trail.spec.ts', 'the map footprint trail changed', [
    /^src\/views\/home\/ui\/map-readouts\/TopologyTrailChip\.tsx$/,
    under('src/views/home/lib/trail'),
    under('src/views/home/model/trail'),
    /^src\/widgets\/ontology-map\/ui\/frame-draw\/edges\/trail-curves\.ts$/,
    /^src\/widgets\/ontology-map\/ui\/loop\/use-topology-trail-inputs\.ts$/,
  ]),
  spec(5341, 'map/chrome/map-utility-tiles-pressable.spec.ts', 'the map utility tiles beside a panel changed', [
    /^src\/views\/home\/ui\/map-readouts\/TopologyCommandChrome\.tsx$/,
    ...DETAIL_PANEL,
  ]),
  spec(5342, 'map/panels/concept-panel-first-screen.spec.ts', "the concept panel's first screen changed", DETAIL_PANEL),
  spec(5343, 'map/analysis-workbench.spec.ts', "the analysis workbench or the map's relation captions changed", [
    under('src/widgets/analysis-workbench'),
    /^src\/widgets\/ontology-map\/ui\/frame-draw\/labels\/(?:line|paint)-captions\.ts$/,
  ]),
  spec(5344, 'code-reader-motion.spec.ts', 'the code reader motion changed', [under('src/widgets/code-reader')]),
  // The app shell
  spec(5350, 'app-shell/route-cycle-leak.spec.ts', 'what a destination leaves behind changed', [
    ...APP_SHELL,
    /^src\/views\/home\/ui\/HomePage\.tsx$/,
    /^src\/widgets\/ontology-map\/ui\/OntologyMap\.tsx$/,
  ]),
  spec(5351, 'app-shell/route-transition-input.spec.ts', 'input during a route change changed', APP_SHELL),
  spec(5352, 'app-shell/rail-destinations.spec.ts', 'the rail destinations changed', [under('src/widgets/app-nav-rail')]),
  spec(5353, 'app-shell/rail-stays-painted.spec.ts', 'the rail across navigation changed', APP_SHELL),
  spec(5354, 'vault-session/local-vault-route-identity.spec.ts', 'which folder a route draws changed', [
    /^src\/app\/providers\/AppShell\.tsx$/,
    under('src/features/vault-switch'),
  ]),
  // Page widths, contrast and locales
  spec(5360, 'design-audits/responsive-overflow-audit.spec.ts', 'page widths or the shell changed', PAGE_WIDTHS),
  spec(5361, 'design-audits/hover-contrast.spec.ts', 'a stylesheet that sets hover colours changed', STYLESHEETS),
  spec(5362, 'design-audits/focus-ring-contrast.spec.ts', 'a stylesheet that sets the focus ring changed', STYLESHEETS),
  spec(5363, 'typography/cjk-locale-sweep.spec.ts', 'Korean, Japanese or Chinese copy or its type changed', [
    /^messages\/(?:ko|ja|zh)\/[\w-]+\.json$/,
    /^app\/styles\/lang-cjk\.css$/,
  ]),
  // Single screens
  spec(5370, 'design-audits/work-card-meaning.spec.ts', 'the work card changed', [under('src/features/work-run/ui')]),
  spec(5371, 'design-audits/work-card-seat.spec.ts', 'the work card seat changed', [
    under('src/features/work-run/ui'),
    /^src\/features\/app-update\/ui\/UpdateToast\.tsx$/,
  ]),
  spec(5372, 'library/wiki/wiki-index.spec.ts', 'the wiki index changed', [
    /^src\/views\/library\/ui\/library-page\/LibraryIndexColumn\.tsx$/,
    under('src/views/library/ui/check-report'),
  ]),
  spec(5373, 'projects/project-brief-page.spec.ts', 'the project brief page changed', [under('src/views/project-detail/ui')]),
  spec(5374, 'projects/project-composition-width.spec.ts', "the project composition's widths changed", [under('src/views/project-detail/ui')]),
  spec(5375, 'work-status-pulse.spec.ts', 'the work room pulse changed', [under('src/widgets/work-tracks'), /^app\/styles\/work-status-tokens\.css$/]),
  // The website
  spec(5380, 'gateway/harness-film.spec.ts', 'the download page film changed', [under('src/views/download/ui/film')]),
  spec(5381, 'gateway/moru-download-hero.spec.ts', 'the download hero changed', [under('src/views/download/ui/hero')]),
  spec(5382, 'vault-session/door-stage-rest.spec.ts', 'the first screen\'s preview coming to rest changed', DOOR_STAGE),
  spec(5383, 'app-shell/settings-changed-frames.spec.ts', 'the settings sheet\'s changed count changed', SETTINGS_CHANGED),
  spec(5384, 'vault-session/door-example-launch.spec.ts', 'the first run\'s example pick across launches changed', [/^src\/views\/first-run\/ui\/stage\/(?:example-choice|door-examples)\.ts$/]),
];
