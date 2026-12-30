pub(crate) mod map_entry_diagnostic;

use crate::{APP_LOCALES, DEFAULT_APP_LOCALE, MAIN_WINDOW_LABEL};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Manager};

pub(crate) const WEBVIEW_VERIFY_ENV: &str = "ONTOLOGY_ATLAS_VERIFY_WEBVIEW";
const WEBVIEW_VERIFY_ROUTE_ENV: &str = "ONTOLOGY_ATLAS_VERIFY_ROUTE";
const WEBVIEW_VERIFY_VAULT_ENV: &str = "ONTOLOGY_ATLAS_VERIFY_VAULT";
const WEBVIEW_VERIFY_AI_SETTINGS_ENV: &str = "ONTOLOGY_ATLAS_VERIFY_AI_SETTINGS";
const WEBVIEW_VERIFY_AI_BASE_URL_ENV: &str = "ONTOLOGY_ATLAS_VERIFY_AI_BASE_URL";
const WEBVIEW_VERIFY_WINDOW_SIZE_ENV: &str = "ONTOLOGY_ATLAS_VERIFY_WINDOW_SIZE";
/// Set by `pnpm perf:app-open`: the app runs with no visible window, Dock icon or menu bar icon and
/// never takes the focus, so it can be measured while a person works.
const WEBVIEW_VERIFY_OUT_OF_SIGHT_ENV: &str = "ONTOLOGY_ATLAS_VERIFY_OUT_OF_SIGHT";
/// Set beside the one above, so that what Atlas costs while nobody looks can be measured
/// (`scripts/perf/lib/at-rest.mjs`): the window is made and closed again for [`CLOSED`], and never made
/// for any other value.
const WEBVIEW_VERIFY_AT_REST_ENV: &str = "ONTOLOGY_ATLAS_VERIFY_AT_REST";
const CLOSED: &str = "closed";
/// By then a cold page has opened its folder.
const CLOSES_AFTER: Duration = Duration::from_secs(45);
/// Updater checks can only be measured from the installed app (`.claude/rules/testing.md`).
const WEBVIEW_VERIFY_APP_UPDATE_ENV: &str = "ONTOLOGY_ATLAS_VERIFY_APP_UPDATE";
/// Unit tests mock `listenInstallProgress`, so only the app shows whether `app.emit`
/// reaches React. Meaningful only when launched with no tools (`env -i HOME=<empty>`).
const WEBVIEW_VERIFY_AGENT_INSTALL_ENV: &str = "ONTOLOGY_ATLAS_VERIFY_AGENT_INSTALL";
/// One API-key agent turn against the verifier's loopback model, then a Stop. Runs after the AI
/// settings flow, which connects that model the way a person does.
const WEBVIEW_VERIFY_AGENT_TURN_ENV: &str = "ONTOLOGY_ATLAS_VERIFY_AGENT_TURN";
/// The turn waits on a model and a Stop, so the poll ends on the probe's verdict; this count is
/// only the hang detector (1,200 polls of 250 ms).
const WEBVIEW_VERIFY_AGENT_TURN_POLLS: usize = 1200;
const WEBVIEW_VERIFY_AGENT_TURN_POLL_MS: u64 = 250;

const WEBVIEW_VERIFY_ROUTE_ATTEMPTS: usize = 20;
const WEBVIEW_VERIFY_ROUTE_INTERVAL_MS: u64 = 400;
const WEBVIEW_VERIFY_FIXTURE_SETTLE_MS: u64 = 1200;
const WEBVIEW_VERIFY_PLANT_TRIES: usize = 5;
const WEBVIEW_VERIFY_PLANT_LOOKS: usize = 10;
// Every driver ends the app at its first passing snapshot, so attempts lengthen only a failing run.
// Measured: a software-rendered map first drew in the 12th of 12 snapshots on a loaded Fedora 45 container.
const WEBVIEW_VERIFY_MARKER_ATTEMPTS: usize = 60;
const WEBVIEW_VERIFY_MARKER_INTERVAL_MS: u64 = 500;

/// Whether this run stays out of sight: macOS only, and only under the verifier, so no setting a
/// person could leave behind hides the app they opened.
pub(crate) fn stays_out_of_sight() -> bool {
    cfg!(target_os = "macos")
        && std::env::var_os(WEBVIEW_VERIFY_ENV).is_some()
        && std::env::var_os(WEBVIEW_VERIFY_OUT_OF_SIGHT_ENV).is_some()
}

/// Whether this run is measured with nobody looking.
pub(crate) fn is_measured_at_rest() -> bool {
    stays_out_of_sight() && std::env::var_os(WEBVIEW_VERIFY_AT_REST_ENV).is_some()
}

fn closes_its_window() -> bool {
    is_measured_at_rest()
        && std::env::var_os(WEBVIEW_VERIFY_AT_REST_ENV).is_some_and(|it| it == CLOSED)
}

/// Whether this measured run starts as at login, with no window.
#[cfg(target_os = "macos")]
pub(crate) fn starts_without_a_window() -> bool {
    is_measured_at_rest() && !closes_its_window()
}

/// Closes the window as its red button does, once a measured run has had it open for a while.
pub(crate) fn close_if_measured(window: &tauri::WebviewWindow) {
    if !closes_its_window() {
        return;
    }
    let window = window.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(CLOSES_AFTER).await;
        if let Err(error) = window.close() {
            log::warn!("verify: the window did not close: {error}");
        }
    });
}

/// Has Tauri make none of the windows its configuration names: `closed_window::makes_first_window` does.
#[cfg(any(target_os = "macos", test))]
pub(crate) fn make_no_window(config: &mut tauri::Config) {
    for window in &mut config.app.windows {
        window.create = false;
    }
}

fn js_string_literal(value: &str) -> String {
    let escaped = value
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\n")
        .replace('\r', "\\r");
    format!("\"{escaped}\"")
}

fn is_safe_webview_verify_route(route: &str) -> bool {
    route.starts_with('/')
        && !route.starts_with("//")
        && !route.contains("://")
        && !route
            .chars()
            .any(|ch| matches!(ch, ' ' | '"' | '\'' | '<' | '>' | '\\'))
}

/// A concept slug travels into the probe and the map's address, so only slug characters pass.
fn is_safe_verify_slug(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 200
        && !value.starts_with('/')
        && !value.split('/').any(|part| part.is_empty() || part == "..")
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '/' | '.'))
}

/// Unsafe characters are rejected, not escaped, even in verification builds.
fn is_safe_verify_base_url(value: &str) -> bool {
    let url = value.trim();
    (url.starts_with("http://") || url.starts_with("https://"))
        && url.len() <= 200
        && !url
            .chars()
            .any(|ch| ch.is_whitespace() || matches!(ch, '"' | '\'' | '`' | '<' | '>' | '\\'))
}

fn webview_verify_locale<'a>(route: &str, locales: &[&'a str]) -> &'a str {
    locales
        .iter()
        .copied()
        .find(|locale| {
            route
                .strip_prefix('/')
                .and_then(|rest| rest.strip_prefix(*locale))
                .is_some_and(|rest| rest.starts_with('/'))
        })
        .unwrap_or(DEFAULT_APP_LOCALE)
}

fn webview_verify_locale_root(route: &str, locales: &[&str]) -> String {
    format!("/{}/", webview_verify_locale(route, locales))
}

fn parse_verify_window_size(value: &str) -> Option<(f64, f64)> {
    let (width, height) = value.split_once('x')?;
    let width = width.parse::<f64>().ok()?;
    let height = height.parse::<f64>().ok()?;
    if width.is_finite() && height.is_finite() && width >= 1.0 && height >= 1.0 {
        Some((width, height))
    } else {
        None
    }
}

pub(crate) fn isolate_verify_webview_storage(config: &mut tauri::Config, enabled: bool) -> usize {
    if !enabled {
        return 0;
    }
    config
        .app
        .windows
        .iter_mut()
        .filter(|window| window.create)
        .map(|window| {
            // Never inherit or delete the user's vault handle: `incognito` maps to WKWebView's
            // nonPersistent store, so the dogfood graph is a deterministic fixture.
            window.incognito = true;
        })
        .count()
}

pub(crate) fn write_verify_line(line: &str) {
    let mut stdout = std::io::stdout().lock();
    let _ = writeln!(stdout, "{line}");
}

fn build_webview_verify_route_reset_script(route: &str) -> String {
    build_webview_verify_route_reset_script_for(route, &APP_LOCALES)
}

fn build_webview_verify_route_reset_script_for(route: &str, locales: &[&str]) -> String {
    let locale_root = js_string_literal(&webview_verify_locale_root(route, locales));
    let locale = js_string_literal(webview_verify_locale(route, locales));
    format!(
        r#"(() => {{
  try {{
    window.localStorage.setItem("ontology-atlas:locale", {locale});
  }} catch (_err) {{}}
  const localeRoot = {locale_root};
  const current = location.pathname + location.search + location.hash;
  if (current !== localeRoot) {{
    location.replace(localeRoot);
  }}
}})()"#,
    )
}

/// `ONTOLOGY_ATLAS_VERIFY_VAULT` may list several folders separated by `::`.
fn verify_vault_roots(raw: &str) -> Vec<&str> {
    raw.split("::")
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect()
}

/// The folders this launch is given, as far as they are there.
pub(crate) fn launch_folders() -> Vec<PathBuf> {
    let raw = std::env::var(WEBVIEW_VERIFY_VAULT_ENV).unwrap_or_default();
    verify_vault_roots(&raw)
        .into_iter()
        .filter_map(|root| ::confined_files::real_path(Path::new(root)).ok())
        .collect()
}

/// Grants a folder for this launch alone, or says why not. The root passes the vault's: the shell
/// asks this module for the window's size, and the vault asks the shell.
type GrantLaunchRoot = fn(&Path) -> Result<PathBuf, String>;

/// The planted store record only names a folder, and `vault::grants` honours no folder
/// the renderer names; without the grant the fixture restores as "grant needed" and
/// every map route falls back to first run. Each root's verdict is printed so a refused
/// fixture is reported as itself, not as a wrong route.
fn grant_and_build_verify_vault_bootstrap(raw: &str, grant: GrantLaunchRoot) -> String {
    for root in verify_vault_roots(raw) {
        let verdict = match grant(Path::new(root)) {
            Ok(granted) => format!("root={} granted=true", granted.display()),
            Err(reason) => format!("root={root} granted=false reason={reason}"),
        };
        write_verify_line(&format!("[ontology-atlas-verify-vault] {verdict}"));
    }
    build_webview_verify_vault_bootstrap_script(raw)
}

/// Runs the bootstrap until the page that is there after its reload says the folder is planted. On a
/// slow computer the script can meet a page that is still to load, or lose its page to the next step
/// before the store has written.
fn plant_verify_vault(window: &tauri::WebviewWindow, raw: &str, bootstrap: &str) -> bool {
    let probe = build_webview_verify_planted_probe(raw);
    for _ in 0..WEBVIEW_VERIFY_PLANT_TRIES {
        let _ = window.eval(bootstrap);
        for _ in 0..WEBVIEW_VERIFY_PLANT_LOOKS {
            std::thread::sleep(Duration::from_millis(WEBVIEW_VERIFY_ROUTE_INTERVAL_MS));
            let (tell, told) = std::sync::mpsc::sync_channel(1);
            let _ = window.eval_with_callback(probe.as_str(), move |result| {
                let _ = tell.send(result.trim() == "true");
            });
            let answer = told.recv_timeout(Duration::from_millis(WEBVIEW_VERIFY_ROUTE_INTERVAL_MS));
            if answer == Ok(true) {
                return true;
            }
        }
    }
    false
}

fn build_webview_verify_planted_probe(raw: &str) -> String {
    let primary = js_string_literal(verify_vault_roots(raw).first().copied().unwrap_or(raw));
    format!(
        r#"(() => {{
  try {{
    return document.readyState === "complete"
      && window.localStorage.getItem("ontology-atlas:verify-fixture-vault") === {primary};
  }} catch (_err) {{
    return false;
  }}
}})()"#,
    )
}

/// The first folder opens and all are planted in the recent list, because the
/// nonPersistent store starts empty every launch and the launch chooser would otherwise
/// be unreachable.
fn build_webview_verify_vault_bootstrap_script(root_path: &str) -> String {
    let roots = verify_vault_roots(root_path);
    let primary = roots.first().copied().unwrap_or(root_path);
    let recent_rows = std::iter::once(primary)
        .chain(roots.iter().skip(1).copied())
        .map(|path| {
            let name = Path::new(path)
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("ontology");
            format!(
                "{{ id: \"current\", handle: {{ name: {} }}, name: {}, desktopRootPath: {}, createdAt: now, lastAccessedAt: now }}",
                js_string_literal(name),
                js_string_literal(name),
                js_string_literal(path),
            )
        })
        .collect::<Vec<_>>()
        .join(", ");
    let fixture_name = js_string_literal(
        Path::new(primary)
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("ontology"),
    );
    let root_path = js_string_literal(primary);
    format!(
        r#"(() => {{
  const rootPath = {root_path};
  const fixtureName = {fixture_name};
  const request = indexedDB.open("demo-kv", 1);
  request.onupgradeneeded = () => {{
    if (!request.result.objectStoreNames.contains("kv")) {{
      request.result.createObjectStore("kv");
    }}
  }};
  request.onerror = () => {{
    window.__ontologyAtlasVerifyFixtureVaultError =
      String(request.error || "fixture vault IndexedDB open failed");
  }};
  request.onsuccess = () => {{
    const db = request.result;
    const transaction = db.transaction("kv", "readwrite");
    const now = Date.now();
    transaction.objectStore("kv").put({{
      id: "current",
      handle: {{ name: fixtureName }},
      name: fixtureName,
      desktopRootPath: rootPath,
      createdAt: now,
      lastAccessedAt: now
    }}, "docs-vault:fs-handle:current");
    // The recent list decides the launch path, so it is planted too; see the note on this
    // function. Counts are deliberately absent, so rows say "not counted yet" rather than
    // claiming numbers the harness never read from disk.
    transaction.objectStore("kv").put([{recent_rows}], "docs-vault:fs-handle:recent");
    transaction.oncomplete = () => {{
      db.close();
      window.localStorage.setItem("ontology-atlas:verify-fixture-vault", rootPath);
      location.reload();
    }};
    transaction.onerror = () => {{
      window.__ontologyAtlasVerifyFixtureVaultError =
        String(transaction.error || "fixture vault IndexedDB write failed");
      db.close();
    }};
  }};
}})()"#,
    )
}

/// One state machine leaves a result on `window` for the marker probe. Every step
/// logs what it waited for; toggling controls are clicked once per cooldown. The address
/// is substituted rather than `format!`-ed, since the JS is full of braces.
fn build_webview_verify_ai_settings_script(base_url: &str) -> String {
    AI_SETTINGS_VERIFY_SCRIPT.replace("__ATLAS_AI_BASE_URL__", &js_string_literal(base_url))
}

/// Measures whether an install started on Agents reaches the screen, not its success.
const AGENT_INSTALL_VERIFY_SCRIPT: &str = include_str!("webview_verify/agent_install_verify.js");

/// Clicks for real: the plugin import, network round trip and `getVersion()` exist
/// only in the installed app.
const APP_UPDATE_VERIFY_SCRIPT: &str = include_str!("webview_verify/app_update_verify.js");

const AI_SETTINGS_VERIFY_SCRIPT: &str = include_str!("webview_verify/ai_settings_verify.js");

/// Runs a turn and a Stop through the panel only the real runner can answer, recording the turn's
/// channel events, the panel and the Stop timings for the verifier.
const AGENT_TURN_VERIFY_SCRIPT: &str = include_str!("webview_verify/agent_turn_verify.js");

fn build_webview_verify_agent_turn_script(slug: &str, vault_root: &str) -> String {
    AGENT_TURN_VERIFY_SCRIPT
        .replace("__ATLAS_AGENT_TURN_SLUG__", &js_string_literal(slug))
        .replace("__ATLAS_AGENT_TURN_VAULT__", &js_string_literal(vault_root))
}

/// Whether the probe's state, as `eval_with_callback` hands it over (the JSON text of the string
/// the expression returned), says the run is over.
fn agent_turn_verify_finished(result: &str) -> bool {
    let inner = serde_json::from_str::<String>(result).unwrap_or_else(|_| result.to_string());
    serde_json::from_str::<serde_json::Value>(&inner)
        .ok()
        .and_then(|state| {
            state
                .get("state")
                .and_then(|value| value.as_str().map(str::to_owned))
        })
        .is_some_and(|state| state == "done" || state == "failed")
}

/// Prints the probe's state each time it changes, until it says done or failed.
async fn report_agent_turn_verify(window: &tauri::WebviewWindow) {
    let last = Arc::new(std::sync::Mutex::new(String::new()));
    let finished = Arc::new(std::sync::atomic::AtomicBool::new(false));
    for _ in 0..WEBVIEW_VERIFY_AGENT_TURN_POLLS {
        let last = Arc::clone(&last);
        let flag = Arc::clone(&finished);
        let _ = window.eval_with_callback(
            "JSON.stringify(window.__ontologyAtlasAgentTurnVerify || {})",
            move |result| {
                let mut seen = last
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner);
                if *seen != result {
                    write_verify_line(&format!("[ontology-atlas-agent-turn-verify] {result}"));
                    if agent_turn_verify_finished(&result) {
                        flag.store(true, std::sync::atomic::Ordering::SeqCst);
                    }
                    *seen = result;
                }
            },
        );
        tokio::time::sleep(Duration::from_millis(WEBVIEW_VERIFY_AGENT_TURN_POLL_MS)).await;
        if finished.load(std::sync::atomic::Ordering::SeqCst) {
            break;
        }
    }
}

/// The file bytes are the probe.
const DOM_MARKER_PROBE_SCRIPT: &str = include_str!("webview_verify/dom_marker_probe.js");

/// Swaps the address for the client router. Only soft-navigating surfaces (map,
/// workshop) change screen, so pair `--require-webview-route` with the route's own
/// markers via `--require-webview-content`; real navigation would wipe the seeded vault.
fn build_webview_verify_route_script(route: &str) -> String {
    let route = js_string_literal(route);
    format!(
        r#"(() => {{
  const target = {route};
  const targetUrl = new URL(target, location.href);
  const current = location.pathname + location.search + location.hash;
  const next = targetUrl.pathname + targetUrl.search + targetUrl.hash;
  window.__ontologyAtlasVerifyExpectedRoute = next;
  // Returned to Rust through `eval_with_callback`, so the harness can stop as soon as the route is
  // actually live instead of running a fixed number of blind attempts and assuming the best.
  const arrived = () =>
    (location.pathname + location.search + location.hash) === next;
  if (!window.__ontologyAtlasVerifyRouteInterval) {{
    window.__ontologyAtlasVerifyRouteTicks = 0;
    window.__ontologyAtlasVerifyRouteInterval = window.setInterval(() => {{
      window.__ontologyAtlasVerifyRouteTicks =
        Number(window.__ontologyAtlasVerifyRouteTicks || 0) + 1;
      const expected = window.__ontologyAtlasVerifyExpectedRoute || "";
      const live = location.pathname + location.search + location.hash;
      if (expected && live !== expected) {{
        history.replaceState({{}}, "", expected);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }}
      if (window.__ontologyAtlasVerifyRouteTicks >= 60) {{
        window.clearInterval(window.__ontologyAtlasVerifyRouteInterval);
        window.__ontologyAtlasVerifyRouteInterval = null;
      }}
    }}, {WEBVIEW_VERIFY_ROUTE_INTERVAL_MS});
  }}
  if (current !== next) {{
    const targetPath = targetUrl.pathname.replace(/\/$/, "");
    const currentPath = location.pathname.replace(/\/$/, "");
    if (currentPath === targetPath) {{
      history.replaceState({{}}, "", next);
      window.dispatchEvent(new PopStateEvent("popstate"));
      return arrived();
    }}
    const targetLink = Array.from(document.querySelectorAll("a[href]"))
      .find((link) => {{
        try {{
          const href = new URL(link.getAttribute("href") || "", location.href);
          return href.pathname.replace(/\/$/, "") === targetPath;
        }} catch (_err) {{
          return false;
        }}
      }});
    if (targetLink && typeof targetLink.click === "function") {{
      window.__ontologyAtlasVerifyRouteMisses = 0;
      targetLink.click();
      return arrived();
    }}
    window.__ontologyAtlasVerifyRouteMisses =
      Number(window.__ontologyAtlasVerifyRouteMisses || 0) + 1;
    if (window.__ontologyAtlasVerifyRouteMisses < 14) {{
      return arrived();
    }}
    history.replaceState({{}}, "", next);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }}
  return arrived();
}})()"#,
    )
}

pub(crate) fn apply_verify_window_size(app: &AppHandle) {
    if std::env::var_os(WEBVIEW_VERIFY_ENV).is_none() {
        return;
    }
    let Ok(raw_size) = std::env::var(WEBVIEW_VERIFY_WINDOW_SIZE_ENV) else {
        return;
    };
    let Some((width, height)) = parse_verify_window_size(&raw_size) else {
        return;
    };
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.set_fullscreen(false);
        let _ = window.unmaximize();
        let resize_result = window.set_size(tauri::LogicalSize::new(width, height));
        // Out of sight the window keeps the display `unseen_window` gave it; centring would move it
        // to whichever display the person is working on.
        if !stays_out_of_sight() {
            let _ = window.center();
        }
        let inner_size = window.inner_size().map_or_else(
            |err| format!("unavailable:{err}"),
            |size| format!("{}x{}", size.width, size.height),
        );
        write_verify_line(&format!(
            "[ontology-atlas-window-verify] requested={}x{} resize_ok={} inner_size={}",
            width,
            height,
            resize_result.is_ok(),
            inner_size
        ));
    }
}

pub(crate) fn spawn_webview_verify(window: &tauri::WebviewWindow, grant: GrantLaunchRoot) {
    let verify_window = window.clone();
    let verify_route = std::env::var(WEBVIEW_VERIFY_ROUTE_ENV)
        .ok()
        .filter(|route| is_safe_webview_verify_route(route));
    let verify_vault = std::env::var(WEBVIEW_VERIFY_VAULT_ENV)
        .ok()
        .filter(|path| !path.trim().is_empty());
    let verify_vault_raw = verify_vault.clone();
    let verify_ai_settings = std::env::var_os(WEBVIEW_VERIFY_AI_SETTINGS_ENV).is_some();
    let verify_ai_base_url = std::env::var(WEBVIEW_VERIFY_AI_BASE_URL_ENV)
        .ok()
        .filter(|url| is_safe_verify_base_url(url));
    let verify_app_update = std::env::var_os(WEBVIEW_VERIFY_APP_UPDATE_ENV).is_some();
    let verify_agent_install = std::env::var_os(WEBVIEW_VERIFY_AGENT_INSTALL_ENV).is_some();
    let verify_agent_turn = std::env::var(WEBVIEW_VERIFY_AGENT_TURN_ENV)
        .ok()
        .filter(|slug| is_safe_verify_slug(slug));
    tauri::async_runtime::spawn(async move {
        if let Some(vault_path) = verify_vault {
            let bootstrap_script = grant_and_build_verify_vault_bootstrap(&vault_path, grant);
            let is_planted = plant_verify_vault(&verify_window, &vault_path, &bootstrap_script);
            write_verify_line(&format!(
                "[ontology-atlas-verify-planted] planted={is_planted}"
            ));
            std::thread::sleep(Duration::from_millis(WEBVIEW_VERIFY_FIXTURE_SETTLE_MS));
        }
        if let Some(route) = verify_route {
            let reset_script = build_webview_verify_route_reset_script(&route);
            let _ = verify_window.eval(&reset_script);
            std::thread::sleep(Duration::from_millis(WEBVIEW_VERIFY_ROUTE_INTERVAL_MS));
            let script = build_webview_verify_route_script(&route);
            // The script reports arrival, so the harness stops on it and says when it never arrives.
            let arrived = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
            let mut attempts_used = WEBVIEW_VERIFY_ROUTE_ATTEMPTS;
            for attempt in 1..=WEBVIEW_VERIFY_ROUTE_ATTEMPTS {
                let sink = std::sync::Arc::clone(&arrived);
                let _ = verify_window.eval_with_callback(script.as_str(), move |result| {
                    if result.trim() == "true" {
                        sink.store(true, std::sync::atomic::Ordering::SeqCst);
                    }
                });
                std::thread::sleep(Duration::from_millis(WEBVIEW_VERIFY_ROUTE_INTERVAL_MS));
                if arrived.load(std::sync::atomic::Ordering::SeqCst) {
                    attempts_used = attempt;
                    break;
                }
            }
            let landed = arrived.load(std::sync::atomic::Ordering::SeqCst);
            write_verify_line(&format!(
                "[ontology-atlas-verify-route] route={route} arrived={landed} attempts={attempts_used}"
            ));
        } else {
            std::thread::sleep(Duration::from_millis(2000));
        }
        if verify_agent_install {
            let _ = verify_window.eval(AGENT_INSTALL_VERIFY_SCRIPT);
            // Ample time for a 52MB download; the accumulated steps are the answer even if cut off.
            std::thread::sleep(Duration::from_secs(90));
        }
        if verify_app_update {
            let _ = verify_window.eval(APP_UPDATE_VERIFY_SCRIPT);
            // Two clicks and one network round trip must finish before marker collection.
            std::thread::sleep(Duration::from_secs(12));
        }
        if verify_ai_settings {
            match verify_ai_base_url.as_deref() {
                Some(base_url) => {
                    let _ = verify_window.eval(build_webview_verify_ai_settings_script(base_url));
                    // Five clicks and one HTTP round trip must finish before marker collection.
                    std::thread::sleep(Duration::from_secs(12));
                }
                None => {
                    // A missing or unsafe address is left as a marker so the verifier turns red.
                    let _ = verify_window.eval(
                        r#"(() => {
                                          window.__ontologyAtlasAiSettingsVerify = {
                                            attempted: false,
                                            step: "start",
                                            reason: "ONTOLOGY_ATLAS_VERIFY_AI_BASE_URL was missing or unsafe"
                                          };
                                        })()"#,
                    );
                }
            }
        }
        if let (Some(slug), Some(raw_vault)) =
            (verify_agent_turn.as_deref(), verify_vault_raw.as_deref())
            && let Some(root) = verify_vault_roots(raw_vault).first()
        {
            let _ = verify_window.eval(build_webview_verify_agent_turn_script(slug, root));
            report_agent_turn_verify(&verify_window).await;
        }
        for _ in 0..WEBVIEW_VERIFY_MARKER_ATTEMPTS {
            let _ = verify_window.eval_with_callback(DOM_MARKER_PROBE_SCRIPT, |result| {
                write_verify_line(&format!("[ontology-atlas-webview-verify] {result}"));
            });
            std::thread::sleep(Duration::from_millis(WEBVIEW_VERIFY_MARKER_INTERVAL_MS));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn webview_verify_locale_follows_the_injected_list() {
        let four = ["en", "ko", "ja", "zh"];
        for (route, expected) in [
            ("/ja/topology/", "ja"),
            ("/zh/", "zh"),
            ("/ko/topology/", "ko"),
            ("/en/topology/", "en"),
            ("/jax/", "en"),
            ("/ja", "en"),
            ("", "en"),
            ("/", "en"),
        ] {
            assert_eq!(
                super::webview_verify_locale(route, &four),
                expected,
                "{route}"
            );
        }
        assert_eq!(
            super::webview_verify_locale("/ja/topology/", &crate::APP_LOCALES),
            "ja"
        );
        assert_eq!(super::webview_verify_locale_root("/zh/map/", &four), "/zh/");
        let script = super::build_webview_verify_route_reset_script_for("/ja/topology/", &four);
        assert!(script.contains("\"/ja/\""));
        assert!(script.contains("\"ja\""));
    }

    #[test]
    fn verify_base_url_guard_rejects_literal_breaking_values() {
        assert!(is_safe_verify_base_url("http://localhost:11434"));
        assert!(is_safe_verify_base_url("https://runner.internal:8080/v1"));
        for unsafe_url in [
            "",
            "localhost:11434",
            "http://localhost:11434\"",
            "http://localhost:11434 && echo",
            "http://local\\host",
            "javascript:alert(1)",
        ] {
            assert!(!is_safe_verify_base_url(unsafe_url), "{unsafe_url}");
        }
    }

    #[test]
    fn ai_settings_verify_script_carries_the_requested_base_url_and_settings_controls() {
        let script = build_webview_verify_ai_settings_script("http://127.0.0.1:1234");

        assert!(script.contains("const baseUrl = \"http://127.0.0.1:1234\""));
        assert!(!script.contains("__ATLAS_AI_BASE_URL__"));
        assert!(script.contains("window.__ontologyAtlasAiSettingsVerify = result"));
        for test_id in [
            "agents-tab-models",
            "app-nav-rail",
            "ai-connection-view",
            "ai-provider-local-custom",
            "ai-register-local-custom",
            "ai-local-url",
            "ai-verify-local",
            "ai-local-model-listbox",
            "ai-local-connected",
        ] {
            assert!(script.contains(test_id), "{test_id}");
        }
        // Clicking every poll toggles the control open and shut.
        assert!(script.contains("CLICK_COOLDOWN"));
        // Only one place declares success.
        assert_eq!(script.matches("\"done\"").count(), 1);
    }

    #[test]
    fn agent_turn_verify_slug_guard_passes_only_slug_characters() {
        for slug in [
            "capabilities/mcp-tool-server",
            "domains/agent-access",
            "a.b_c-d",
        ] {
            assert!(is_safe_verify_slug(slug), "{slug}");
        }
        for slug in [
            "",
            "/capabilities/x",
            "capabilities//x",
            "capabilities/../x",
            "capabilities/x\"",
            "capabilities/x y",
            "capabilities/x&guides=on",
            "capabilities/x?p=y",
        ] {
            assert!(!is_safe_verify_slug(slug), "{slug}");
        }
    }

    #[test]
    fn agent_turn_verify_script_carries_its_slug_and_vault_and_drives_the_panel() {
        let script = build_webview_verify_agent_turn_script(
            "capabilities/mcp-tool-server",
            "/tmp/Atlas Fixture/ontology",
        );

        assert!(script.contains("const slug = \"capabilities/mcp-tool-server\""));
        assert!(script.contains("const rootPath = \"/tmp/Atlas Fixture/ontology\""));
        assert!(!script.contains("__ATLAS_AGENT_TURN_"));
        assert!(script.contains("window.__ontologyAtlasAgentTurnVerify = result"));
        // It waits for the AI settings flow to have connected the loopback model.
        assert!(script.contains("__ontologyAtlasAiSettingsVerify"));
        for test_id in [
            "map-detail-panel-action-ask-agent",
            "agent-scope-accept",
            "vault-agent-input",
            "vault-agent-send",
            "vault-agent-stop",
            "agent-tool-line",
            "agent-answer",
            "agent-citation-chip",
        ] {
            assert!(script.contains(test_id), "{test_id}");
        }
        // Only one place declares success.
        assert_eq!(script.matches("result.state = \"done\"").count(), 1);
    }

    #[test]
    fn agent_turn_verify_ends_its_poll_only_on_a_verdict() {
        let wrapped = |state: &str| {
            serde_json::to_string(&format!(r#"{{"state":"{state}","step":"x"}}"#)).unwrap()
        };
        assert!(agent_turn_verify_finished(&wrapped("done")));
        assert!(agent_turn_verify_finished(&wrapped("failed")));
        assert!(!agent_turn_verify_finished(&wrapped("running")));
        assert!(agent_turn_verify_finished(r#"{"state":"done"}"#));
        assert!(!agent_turn_verify_finished(r#""{}""#));
        assert!(!agent_turn_verify_finished("not json"));
    }

    #[test]
    fn webview_verify_route_script_navigates_to_target_path() {
        let script = build_webview_verify_route_script("/en/topology/");

        assert!(script.contains("document.querySelectorAll(\"a[href]\")"));
        assert!(script.contains("currentPath === targetPath"));
        assert!(script.contains("targetLink.click()"));
        assert!(script.contains("__ontologyAtlasVerifyRouteMisses < 14"));
        assert!(script.contains("__ontologyAtlasVerifyExpectedRoute"));
        assert!(script.contains("window.setInterval"));
        assert!(script.contains("__ontologyAtlasVerifyRouteTicks >= 60"));
        assert!(script.contains("history.replaceState({}, \"\", next)"));
        assert!(script.contains("window.dispatchEvent(new PopStateEvent(\"popstate\"))"));
        assert!(!script.contains("app:urlchange"));
        assert!(!script.contains("location.replace(next)"));
        assert!(script.contains("location.pathname + location.search + location.hash"));
        assert!(script.contains("\"/en/topology/\""));
    }

    #[test]
    fn webview_verify_probe_reports_the_map_engine_and_drawn_canvas() {
        let source = include_str!("webview_verify/dom_marker_probe.js");

        assert!(source.contains("topologyMapEngine"));
        // Guards against a canvas that exists but draws nothing.
        assert!(source.contains("ontologyMapCanvasInkPixels"));
        assert!(source.contains("getImageData"));
    }

    #[test]
    fn webview_verify_route_reset_script_returns_to_the_locale_root_before_click_navigation() {
        let script = build_webview_verify_route_reset_script("/ko/topology/");

        assert!(script.contains("window.localStorage.setItem(\"ontology-atlas:locale\", \"ko\")"));
        assert!(script.contains("location.replace(localeRoot)"));
        assert!(script.contains("\"/ko/\""));
        assert!(!script.contains("\"/ko/topology/\""));
    }

    #[test]
    fn webview_verify_vault_bootstrap_targets_only_the_incognito_key_value_store() {
        let script =
            build_webview_verify_vault_bootstrap_script("/tmp/Atlas Fixture/docs/ontology");

        assert!(script.contains("indexedDB.open(\"demo-kv\", 1)"));
        assert!(script.contains("\"docs-vault:fs-handle:current\""));
        assert!(script.contains("desktopRootPath: rootPath"));
        assert!(script.contains("\"/tmp/Atlas Fixture/docs/ontology\""));
        assert!(script.contains("const fixtureName = \"ontology\""));
        assert!(script.contains("ontology-atlas:verify-fixture-vault"));
        assert!(script.contains("location.reload()"));
        assert!(!script.contains("indexedDB.deleteDatabase"));
        // One folder resumes rather than asking.
        assert!(script.contains("\"docs-vault:fs-handle:recent\""));
    }

    /// Several folders are the only way a desktop check reaches the chooser.
    #[test]
    fn webview_verify_planted_probe_asks_for_the_first_folder_after_the_page_loaded() {
        let probe = build_webview_verify_planted_probe("/one::/two");
        assert!(probe.contains("=== \"/one\""), "{probe}");
        assert!(!probe.contains("/two"));
        assert!(probe.contains("document.readyState === \"complete\""));
    }

    #[test]
    fn webview_verify_vault_bootstrap_plants_every_named_folder_in_the_recent_list() {
        let script = build_webview_verify_vault_bootstrap_script(
            "/tmp/Atlas Fixture/atlas-map::/tmp/Atlas Fixture/atlas-wiki",
        );

        assert!(script.contains("const rootPath = \"/tmp/Atlas Fixture/atlas-map\""));
        assert!(script.contains("const fixtureName = \"atlas-map\""));
        assert!(script.contains("\"docs-vault:fs-handle:recent\""));
        assert!(script.contains("desktopRootPath: \"/tmp/Atlas Fixture/atlas-map\""));
        assert!(script.contains("desktopRootPath: \"/tmp/Atlas Fixture/atlas-wiki\""));
        // No counts: the harness never read those folders.
        assert!(!script.contains("docCount"));
        assert!(!script.contains("conceptCount"));
    }

    /// A planted but ungranted fixture restores as "grant needed", so `/ko/topology/` falls back to first run.
    #[test]
    fn every_fixture_folder_planted_in_the_webview_is_granted_for_the_launch() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-verify-grant");
        let map = base.join("atlas-map");
        let wiki = base.join("atlas-wiki");
        std::fs::create_dir_all(&map).unwrap();
        std::fs::create_dir_all(&wiki).unwrap();
        let _scope = crate::vault::EnforcedScope::granting(&[]);
        let map_path = map.to_string_lossy().to_string();
        let wiki_path = wiki.to_string_lossy().to_string();
        assert_eq!(
            crate::vault::GrantedVault::named(&map_path).unwrap_err(),
            "vault-root-not-granted"
        );

        let script = grant_and_build_verify_vault_bootstrap(
            &format!("{map_path}::{wiki_path}"),
            crate::vault::grant_launch_vault_root,
        );

        assert!(script.contains("\"docs-vault:fs-handle:current\""));
        assert!(
            crate::vault::GrantedVault::named(&map_path).is_ok(),
            "the folder that opens"
        );
        assert!(
            crate::vault::GrantedVault::named(&wiki_path).is_ok(),
            "the chooser's other folder"
        );
    }

    #[test]
    fn a_start_at_rest_makes_none_of_the_apps_windows() {
        let shipped = include_str!("../../tauri.conf.json");
        let mut config: tauri::Config = serde_json::from_str(shipped).unwrap();
        assert!(config.app.windows.iter().any(|window| window.create));

        make_no_window(&mut config);

        assert!(config.app.windows.iter().all(|window| !window.create));
    }

    #[test]
    fn a_checked_run_never_opens_the_persons_own_storage() {
        let shipped = include_str!("../../tauri.conf.json");
        let mut config: tauri::Config = serde_json::from_str(shipped).unwrap();
        assert_ne!(isolate_verify_webview_storage(&mut config, true), 0);
        make_no_window(&mut config);
        assert!(config.app.windows.iter().all(|window| window.incognito));
    }

    #[test]
    fn webview_verifier_isolates_created_windows_without_mutating_normal_app_storage() {
        let mut config = tauri::Config::default();
        config
            .app
            .windows
            .push(tauri::utils::config::WindowConfig::default());
        config
            .app
            .windows
            .push(tauri::utils::config::WindowConfig::default());
        config.app.windows[1].create = false;

        assert_eq!(isolate_verify_webview_storage(&mut config, false), 0);
        assert!(!config.app.windows[0].incognito);
        assert!(!config.app.windows[1].incognito);

        assert_eq!(isolate_verify_webview_storage(&mut config, true), 1);
        assert!(config.app.windows[0].incognito);
        assert!(!config.app.windows[1].incognito);
    }

    #[test]
    fn parse_verify_window_size_accepts_width_by_height_only() {
        assert_eq!(parse_verify_window_size("1100x800"), Some((1100.0, 800.0)));
        assert_eq!(parse_verify_window_size("1100"), None);
        assert_eq!(parse_verify_window_size("widextall"), None);
        assert_eq!(parse_verify_window_size("0x800"), None);
    }
}
