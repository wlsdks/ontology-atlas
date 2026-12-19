(() => {
                              try {
                              const bodyText = document.body ? document.body.innerText : "";
                              const aiSettingsVerification = window.__ontologyAtlasAiSettingsVerify || null;
                              const appUpdateVerification = window.__ontologyAtlasAppUpdateVerify || null;
                              const acpInstallVerification = window.__ontologyAtlasAcpInstallVerify || null;
                              const aiSettingsVisible = (el) => {
                                if (!el) return false;
                                const style = getComputedStyle(el);
                                const rect = el.getBoundingClientRect();
                                return style.display !== "none" &&
                                  style.visibility !== "hidden" &&
                                  Number(style.opacity || "1") > 0.01 &&
                                  rect.width > 0 &&
                                  rect.height > 0;
                              };
                              const libraryWorkspace = document.querySelector('[data-testid="library-workspace"]');
                              const libraryPanelVisible = aiSettingsVisible(
                                libraryWorkspace?.querySelector('[data-testid="library-workspace-panel"]') || null
                              );
                              const mapDocumentsPanel = document.querySelector('[data-testid="map-documents-panel"]');
                              const mapDocumentsPanelVisible = aiSettingsVisible(mapDocumentsPanel);
                              const mapDocumentsHeadingCount = mapDocumentsPanel
                                ? mapDocumentsPanel.querySelectorAll("h1").length
                                : 0;
                              const mapDocumentsReader = mapDocumentsPanel?.querySelector('[data-docs-viewer]');
                              const mapDocumentsStarter = mapDocumentsPanel
                                ? Array.from(mapDocumentsPanel.querySelectorAll('main section[aria-label]')).find(
                                    (section) => section.querySelector("h2") && section.querySelectorAll("button").length >= 4
                                  ) || null
                                : null;
                              const mapDocumentsReaderVisible = aiSettingsVisible(mapDocumentsReader);
                              const mapDocumentsStarterVisible = aiSettingsVisible(mapDocumentsStarter);
                              const mapDocumentsContentState = mapDocumentsReaderVisible
                                ? "document-reader"
                                : mapDocumentsStarterVisible
                                  ? "ontology-starter"
                                  : "";
                              // Model connections live on the Agents page; marker names stay for the payload contract.
                              const aiSettingsPopover = document.querySelector('[data-testid="agents-page"]');
                              const aiSettingsAiView = document.querySelector('[data-testid="ai-connection-view"]');
                              const aiSettingsUrlInput = document.querySelector('[data-testid="ai-local-url"]');
                              const aiSettingsVerifiedLine = document.querySelector('[data-testid="ai-local-verified"]');
                              const aiSettingsFailureLine = document.querySelector('[data-testid="ai-local-failure"]');
                              const aiSettingsConnectedLine = document.querySelector('[data-testid="ai-local-connected"]');
                              const topologyMapEngineEl = document.querySelector("[data-map-engine]");
                              const topologyMapEngine = topologyMapEngineEl?.getAttribute("data-map-engine") || "";
                              const ontologyMapCanvasInkPixels = (() => {
                                if (topologyMapEngine !== "canvas-2d") return 0;
                                const canvas = topologyMapEngineEl?.querySelector(
                                  'canvas[data-testid="ontology-map-canvas"]'
                                );
                                if (!(canvas instanceof HTMLCanvasElement) || canvas.width < 1 || canvas.height < 1) {
                                  return 0;
                                }
                                try {
                                  const context = canvas.getContext("2d", { willReadFrequently: true });
                                  if (!context) return 0;
                                  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
                                  let inkPixels = 0;
                                  for (let index = 3; index < pixels.length; index += 4) {
                                    if (pixels[index] > 0) inkPixels += 1;
                                  }
                                  return inkPixels;
                                } catch (_) {
                                  return 0;
                                }
                              })();
                              const ontologyMapDetailPanel = document.querySelector(
                                '[data-testid="map-detail-panel"]'
                              );
                              const ontologyMapDetailPanelRect =
                                ontologyMapDetailPanel?.getBoundingClientRect();
                              const ontologyMapDetailPanelStyle = ontologyMapDetailPanel
                                ? getComputedStyle(ontologyMapDetailPanel)
                                : null;
                              const ontologyMapDetailPanelVisible = Boolean(
                                ontologyMapDetailPanelRect &&
                                ontologyMapDetailPanelRect.width > 1 &&
                                ontologyMapDetailPanelRect.height > 1 &&
                                ontologyMapDetailPanelStyle?.display !== "none" &&
                                ontologyMapDetailPanelStyle?.visibility !== "hidden" &&
                                Number(ontologyMapDetailPanelStyle?.opacity || "1") > 0.01
                              );
                              const ontologyMapProjectSourceReceipt = document.querySelector(
                                '[data-testid="map-project-source-receipt"]'
                              );
                              const ontologyMapProjectSourceGap = document.querySelector(
                                '[data-testid="map-project-source-gap"]'
                              );
                              const ontologyMapDetailPanelFooter = document.querySelector(
                                '[data-testid="map-detail-panel-footer"]'
                              );
                              const ontologyMapProjectSourceReceiptRect =
                                ontologyMapProjectSourceReceipt?.getBoundingClientRect();
                              const ontologyMapDetailPanelFooterRect =
                                ontologyMapDetailPanelFooter?.getBoundingClientRect();
                              const ontologyMapRectOverlapArea = (a, b) => {
                                if (!a || !b) return 0;
                                const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                                const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                                return width > 0.5 && height > 0.5 ? width * height : 0;
                              };
                              const ontologyMapEdgePanel = document.querySelector(
                                '[data-testid="map-edge-panel"]'
                              );
                              const ontologyMapEdgePanelRect =
                                ontologyMapEdgePanel?.getBoundingClientRect();
                              const ontologyMapEdgePanelStyle = ontologyMapEdgePanel
                                ? getComputedStyle(ontologyMapEdgePanel)
                                : null;
                              const ontologyMapEdgePanelVisible = Boolean(
                                ontologyMapEdgePanelRect &&
                                ontologyMapEdgePanelRect.width > 1 &&
                                ontologyMapEdgePanelRect.height > 1 &&
                                ontologyMapEdgePanelStyle?.display !== "none" &&
                                ontologyMapEdgePanelStyle?.visibility !== "hidden" &&
                                Number(ontologyMapEdgePanelStyle?.opacity || "1") > 0.01
                              );
                              const ontologyMapPrefersReducedMotion =
                                window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
                              const mapViewport = document.querySelector('[data-testid="ontology-map"]');
                              const mapViewportRect = mapViewport?.getBoundingClientRect();
                              const mapViewportStyle = mapViewport ? getComputedStyle(mapViewport) : null;
                              const topologyStagePanClickCancelPx = Number(
                                mapViewport?.getAttribute("data-stage-pan-click-cancel-px") ||
                                topologyMapEngineEl?.getAttribute("data-stage-pan-click-cancel-px") ||
                                "0"
                              );
                              const mapCanvases = mapViewport
                                ? Array.from(mapViewport.querySelectorAll("canvas")).map((canvas) => {
                                    const rect = canvas.getBoundingClientRect();
                                    return { width: rect.width, height: rect.height };
                                  })
                                : [];
                              const topologyTopRelayoutButton = document.querySelector('[data-testid="topology-auto-arrange"]');
                              const topologyTopSearchButton = document.querySelector('[data-testid="topology-concept-search"]');
                              const topologySearchActionLane =
                                document.querySelector('[data-testid="topology-search-action-lane"]');
                              const topologySearchActionLaneRect =
                                topologySearchActionLane?.getBoundingClientRect();
                              const topologySearchActionLaneStyle = topologySearchActionLane
                                ? getComputedStyle(topologySearchActionLane)
                                : null;
                              const topologyShortcutsHelpButton =
                                document.querySelector('[data-testid="topology-shortcuts-help-button"]');
                              const topologyShortcutsHelpButtonRect =
                                topologyShortcutsHelpButton?.getBoundingClientRect();
                              const topologyShortcutsHelpButtonStyle = topologyShortcutsHelpButton
                                ? getComputedStyle(topologyShortcutsHelpButton)
                                : null;
                              const topologyCommandChrome = document.querySelector('[data-testid="topology-command-chrome"]');
                              const topologyCommandChromeState =
                                topologyCommandChrome?.getAttribute("data-command-chrome-state") || "";
                              const topologyUtilityLaneSuppressionContract =
                                topologyCommandChrome?.getAttribute("data-utility-lane-suppression-contract") || "";
                              const topologyNodePopoverPositioner =
                                document.querySelector('[data-testid="topology-node-popover-positioner"]');
                              const topologyUtilityActionLane =
                                document.querySelector('[data-testid="topology-utility-action-lane"]');
                              const topologyUtilityActionLaneRect =
                                topologyUtilityActionLane?.getBoundingClientRect();
                              const topologyUtilityActionLaneStyle = topologyUtilityActionLane
                                ? getComputedStyle(topologyUtilityActionLane)
                                : null;
                              const topologyAttentionWinner = new URLSearchParams(location.search).get("mode") === "path"
                                  ? "focus-path-state"
                                  : ontologyMapDetailPanel
                                    ? "focus-state"
                                    : "map-layer";
                              return JSON.stringify({
                                href: location.href,
                                title: document.title,
                                bodyText: bodyText.slice(0, 240),
                                bodyChildren: document.body ? document.body.children.length : null,
                                readyState: document.readyState,
                                // A locked display or an occluded window makes WebKit stop
                                // animation frames, and the map mounts after one; without this
                                // the verifier reports "marker missing" for a screen nobody saw.
                                visibilityState: document.visibilityState,
                                bg: getComputedStyle(document.body).backgroundColor,
                                color: getComputedStyle(document.body).color,
                                width: innerWidth,
                                height: innerHeight,
                                markers: {
                                  aiSettingsVerification,
                                  appUpdateVerification,
                                  acpInstallVerification,
                                  aiSettingsSheetOpen: aiSettingsVisible(aiSettingsPopover),
                                  aiSettingsAiViewOpen: aiSettingsVisible(aiSettingsAiView),
                                  aiSettingsBaseUrlValue: aiSettingsUrlInput?.value || "",
                                  aiSettingsVerifiedVisible: aiSettingsVisible(aiSettingsVerifiedLine),
                                  aiSettingsFailureText: (aiSettingsFailureLine?.textContent || "").trim(),
                                  aiSettingsConnectedVisible: aiSettingsVisible(aiSettingsConnectedLine),
                                  aiSettingsConnectedText: (aiSettingsConnectedLine?.textContent || "").trim(),
                                  aiSettingsAuditRowCount:
                                    document.querySelectorAll('[data-testid="ai-audit-row"]').length,
                                  verificationFixtureVault:
                                    window.localStorage.getItem("ontology-atlas:verify-fixture-vault") || "",
                                  verificationFixtureVaultError:
                                    window.__ontologyAtlasVerifyFixtureVaultError || "",
                                  mapNav: Boolean(document.querySelector('nav a[href*="/topology"]')),
                                  libraryNav: Boolean(document.querySelector('nav a[href*="/library"]')),
                                  briefingSurface: aiSettingsVisible(document.querySelector('main[data-briefing-surface] h1')),
                                  briefingRepositoryControl: aiSettingsVisible(document.querySelector('main[data-briefing-surface] header h1 + span + button:not([disabled]):not([data-testid="briefing-settings"])')),
                                  librarySurface: Boolean(aiSettingsVisible(libraryWorkspace) && libraryPanelVisible),
                                  libraryPanelVisible,
                                  mapDocumentsPanelVisible,
                                  mapDocumentsHeadingCount,
                                  mapDocumentsReaderVisible,
                                  mapDocumentsStarterVisible,
                                  mapDocumentsContentState,
                                  topologyAttentionWinner,
                                  topologyMapViewportVisible: Boolean(
                                    mapViewportRect &&
                                    mapViewportStyle &&
                                    mapViewportStyle.display !== "none" &&
                                    mapViewportStyle.visibility !== "hidden" &&
                                    mapViewportRect.width > 0 &&
                                    mapViewportRect.height > 0
                                  ),
                                  topologyMapCanvasCount: mapCanvases.length,
                                  topologyMapCanvasSizes: mapCanvases,
                                  topologyStagePanClickCancelPx,
                                  topologyTopRelayoutLabel:
                                    topologyTopRelayoutButton?.textContent?.trim() || "",
                                  topologyTopSearchLabel:
                                    topologyTopSearchButton?.textContent?.trim() || "",
                                  topologySearchActionLaneVisible:
                                    Boolean(
                                      topologySearchActionLaneRect &&
                                      topologySearchActionLaneStyle &&
                                      topologySearchActionLaneStyle.display !== "none" &&
                                      topologySearchActionLaneStyle.visibility !== "hidden" &&
                                      Number(topologySearchActionLaneStyle.opacity || "1") > 0.01 &&
                                      topologySearchActionLaneRect.width > 0 &&
                                      topologySearchActionLaneRect.height > 0
                                    ),
                                  topologySearchActionLaneDensity:
                                    topologySearchActionLane?.getAttribute("data-search-lane-density") || "",
                                  topologySearchActionLaneWidth:
                                    topologySearchActionLaneRect?.width || 0,
                                  topologySearchActionLaneHeight:
                                    topologySearchActionLaneRect?.height || 0,
                                  topologyShortcutsHelpButtonVisible:
                                    Boolean(
                                      topologyShortcutsHelpButtonRect &&
                                      topologyShortcutsHelpButtonStyle &&
                                      topologyShortcutsHelpButtonStyle.display !== "none" &&
                                      topologyShortcutsHelpButtonStyle.visibility !== "hidden" &&
                                      Number(topologyShortcutsHelpButtonStyle.opacity || "1") > 0.01 &&
                                      topologyShortcutsHelpButtonRect.width > 0 &&
                                      topologyShortcutsHelpButtonRect.height > 0
                                    ),
                                  topologyShortcutsHelpButtonWidth:
                                    topologyShortcutsHelpButtonRect?.width || 0,
                                  topologyShortcutsHelpButtonHeight:
                                    topologyShortcutsHelpButtonRect?.height || 0,
                                  topologyCommandChromeState,
                                  topologyUtilityLaneSuppressionContract,
                                  topologyUtilityLaneHeightToken:
                                    topologyCommandChrome?.getAttribute("data-utility-lane-height-token") || "",
                                  topologyUtilityLaneGapToken:
                                    topologyCommandChrome?.getAttribute("data-utility-lane-gap-token") || "",
                                  topologyUtilityLaneCompactWidthToken:
                                    topologyCommandChrome?.getAttribute("data-utility-lane-compact-width-token") || "",
                                  topologyUtilityActionLaneVisible:
                                    Boolean(
                                      topologyUtilityActionLaneRect &&
                                      topologyUtilityActionLaneStyle &&
                                      topologyUtilityActionLaneStyle.display !== "none" &&
                                      topologyUtilityActionLaneStyle.visibility !== "hidden" &&
                                      Number(topologyUtilityActionLaneStyle.opacity || "1") > 0.01 &&
                                      topologyUtilityActionLaneRect.width > 0 &&
                                      topologyUtilityActionLaneRect.height > 0
                                    ),
                                  topologyUtilityActionLaneDensity:
                                    topologyUtilityActionLane?.getAttribute("data-utility-lane-density") || "",
                                  topologyUtilityActionLaneWidth:
                                    topologyUtilityActionLaneRect?.width || 0,
                                  topologyUtilityActionLaneHeight:
                                    topologyUtilityActionLaneRect?.height || 0,
                                  topologyNodePopoverPositionContract:
                                    topologyNodePopoverPositioner?.getAttribute("data-position-contract") || "",
                                  topologyNodePopoverGutterContract:
                                    topologyNodePopoverPositioner?.getAttribute("data-selected-inspector-gutter-contract") || "",
                                  topologyNodePopoverRightInsetToken:
                                    topologyNodePopoverPositioner?.getAttribute("data-position-right-inset-token") || "",
                                  topologyMapEngine,
                                  ontologyMapCanvasInkPixels,
                                  ontologyMapDetailPanelVisible,
                                  ontologyMapDetailPanelNodeId:
                                    ontologyMapDetailPanel?.getAttribute("data-selected-node-id") || "",
                                  ontologyMapDetailPanelNodeKind:
                                    ontologyMapDetailPanel?.getAttribute("data-selected-node-kind") || "",
                                  ontologyMapDetailPanelNodeTitle:
                                    ontologyMapDetailPanel?.getAttribute("data-selected-node-title") || "",
                                  ontologyMapDetailPanelWidth:
                                    ontologyMapDetailPanelRect?.width || 0,
                                  ontologyMapDetailPanelHeight:
                                    ontologyMapDetailPanelRect?.height || 0,
                                  ontologyMapProjectSourceReceiptVisible:
                                    aiSettingsVisible(ontologyMapProjectSourceReceipt),
                                  ontologyMapProjectSourceLayout:
                                    ontologyMapProjectSourceReceipt?.getAttribute("data-source-layout") || "",
                                  ontologyMapProjectSourceTopGap:
                                    ontologyMapProjectSourceReceipt?.getAttribute("data-source-top-gap") || "",
                                  ontologyMapProjectSourceGapVisible:
                                    aiSettingsVisible(ontologyMapProjectSourceGap),
                                  ontologyMapProjectSourceAction:
                                    ontologyMapProjectSourceReceipt?.getAttribute("data-source-action") || "",
                                  ontologyMapProjectSourceReceiptFooterOverlap:
                                    ontologyMapRectOverlapArea(
                                      ontologyMapProjectSourceReceiptRect,
                                      ontologyMapDetailPanelFooterRect
                                    ),
                                  ontologyMapEdgePanelVisible,
                                  ontologyMapEdgePanelRole:
                                    ontologyMapEdgePanel?.getAttribute("role") || "",
                                  ontologyMapEdgePanelAriaLabel:
                                    ontologyMapEdgePanel?.getAttribute("aria-label") || "",
                                  ontologyMapEdgePanelSentence:
                                    ontologyMapEdgePanel?.querySelector(
                                      '[data-testid="map-edge-sentence"]'
                                    )?.textContent || "",
                                  ontologyMapEdgePanelWidth:
                                    ontologyMapEdgePanelRect?.width || 0,
                                  ontologyMapEdgePanelHeight:
                                    ontologyMapEdgePanelRect?.height || 0,
                                  ontologyMapPrefersReducedMotion,
                                }
                              });
                              } catch (markerError) {
                                // Return the error as the payload so a throwing mode does not log empty payloads.
                                return JSON.stringify({
                                  href: location.href,
                                  title: document.title,
                                  bodyText: "",
                                  bodyChildren: document.body ? document.body.children.length : null,
                                  readyState: document.readyState,
                                  visibilityState: document.visibilityState,
                                  bg: "",
                                  color: "",
                                  width: innerWidth,
                                  height: innerHeight,
                                  markers: {
                                    markerScriptError: String(
                                      (markerError && (markerError.message || markerError.stack)) || markerError
                                    )
                                  }
                                });
                              }
                            })()
