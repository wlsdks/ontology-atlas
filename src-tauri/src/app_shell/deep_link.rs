//! The one inbound address `ontology-atlas://mcp?install=<payload>`, which only
//! opens a pre-filled form: no node addresses, nothing that writes or executes.
//! It rejects rather than repairs, and a refusal never moves the window.
//!
//! Rust never moves the page itself, since loading a page closes the open folder and ends every
//! conversation: it keeps the form's address until the page takes it and its own router goes there.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

#[cfg(any(target_os = "macos", windows))]
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tauri_plugin_deep_link::DeepLinkExt;
#[cfg(target_os = "macos")]
use tower_watch::Whereabouts;

use crate::MAIN_WINDOW_LABEL;

/// Tells the page an address is waiting; `src/shared/lib/navigation/tauri-install-link.ts` listens.
pub(crate) const INSTALL_LINK_EVENT: &str = "install-link-waiting";

/// A real base64 config is a few hundred bytes; nothing interesting fits beside it.
pub(crate) const MAX_INSTALL_PAYLOAD_BYTES: usize = 4096;

/// Two spellings of one door: `mcp/` comes from clients that root a bare host; anything else
/// is another address.
const INSTALL_DESTINATIONS: [&str; 2] = ["mcp", "mcp/"];

/// The one query key the door reads; any other key, or this one twice, refuses the whole URL.
const INSTALL_KEY: &str = "install";

/// Every variant is logged verbatim so a link that did nothing has a reason.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum DeepLinkRefusal {
    ForeignScheme,
    NotTheInstallDoor,
    NoPayload,
    ExtraQueryKey(String),
    PayloadCharacter(char),
    PayloadTooLong(usize),
}

impl std::fmt::Display for DeepLinkRefusal {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::ForeignScheme => write!(formatter, "not an ontology-atlas: URL"),
            Self::NotTheInstallDoor => {
                write!(formatter, "only ontology-atlas://mcp?install= is answered")
            }
            Self::NoPayload => write!(formatter, "no install payload"),
            Self::ExtraQueryKey(key) => write!(formatter, "unexpected query key {key:?}"),
            Self::PayloadCharacter(character) => {
                write!(formatter, "payload character {character:?} is not URL-safe")
            }
            Self::PayloadTooLong(length) => write!(
                formatter,
                "payload is {length} bytes, over the {MAX_INSTALL_PAYLOAD_BYTES} cap"
            ),
        }
    }
}

/// No ampersand, hash or space, or the payload could add to the address it is written into.
fn is_payload_character(character: char) -> bool {
    character.is_ascii_alphanumeric()
        || matches!(character, '+' | '/' | '=' | '-' | '_' | '.' | '~' | '%')
}

/// Returned still encoded, so the route receives exactly what the web parser
/// (`src/shared/lib/connectors/mcp-install-link.ts`) would get from an address bar.
pub(crate) fn parse_install_deep_link(raw: &str) -> Result<String, DeepLinkRefusal> {
    let trimmed = raw.trim();
    let rest = trimmed
        .strip_prefix("ontology-atlas://")
        .or_else(|| {
            // Only the scheme is case-folded; clients may capitalise it.
            let (scheme, rest) = trimmed.split_once("://")?;
            scheme
                .eq_ignore_ascii_case("ontology-atlas")
                .then_some(rest)
        })
        .ok_or(DeepLinkRefusal::ForeignScheme)?;

    let (destination, query) = match rest.split_once('?') {
        Some((destination, query)) => (destination, query),
        None => (rest, ""),
    };
    if !INSTALL_DESTINATIONS.contains(&destination) {
        return Err(DeepLinkRefusal::NotTheInstallDoor);
    }

    let mut payload: Option<&str> = None;
    for pair in query.split('&').filter(|pair| !pair.is_empty()) {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        if key != INSTALL_KEY {
            return Err(DeepLinkRefusal::ExtraQueryKey(key.to_string()));
        }
        // Picking one of two payloads would be guessing.
        if payload.is_some() {
            return Err(DeepLinkRefusal::ExtraQueryKey(INSTALL_KEY.to_string()));
        }
        payload = Some(value);
    }

    let payload = payload
        .filter(|value| !value.is_empty())
        .ok_or(DeepLinkRefusal::NoPayload)?;
    if payload.len() > MAX_INSTALL_PAYLOAD_BYTES {
        return Err(DeepLinkRefusal::PayloadTooLong(payload.len()));
    }
    if let Some(character) = payload
        .chars()
        .find(|character| !is_payload_character(*character))
    {
        return Err(DeepLinkRefusal::PayloadCharacter(character));
    }
    Ok(payload.to_string())
}

/// Hands `answer` every address the system opens the app with. The plugin announces the one that
/// started the app before any listener of ours can stand, so it is read once the listener does.
#[cfg(desktop)]
pub(crate) fn follow_deep_links<R: Runtime>(
    app: &AppHandle<R>,
    answer: impl Fn(&str) + Clone + Send + Sync + 'static,
) {
    let while_running = answer.clone();
    app.deep_link().on_open_url(move |event| {
        for url in event.urls() {
            while_running(url.as_str());
        }
    });
    match app.deep_link().get_current() {
        Ok(started_by) => started_by
            .iter()
            .flatten()
            .for_each(|url| answer(url.as_str())),
        Err(error) => log::warn!("deep link: the link that started the app is unread: {error}"),
    }
}

/// Where the page is to go, as text without the language: the connector form of a pressed link, or a
/// setting or a session from the menu bar. Only the last press is kept.
#[derive(Default)]
pub(crate) struct WaitingInstallLink(Mutex<Option<String>>);

/// Keeps the form's address until the page takes it, however long the page needs to come up, and
/// tells a page that is already up. A page that missed the event finds the address when it next asks.
pub(crate) fn keep_install_link<R: Runtime>(
    app: &AppHandle<R>,
    payload: &str,
) -> tauri::Result<()> {
    keep_address(app, format!("/mcp/?tab=connectors&{INSTALL_KEY}={payload}"))
}

/// Has the page show the setting that has session lists read, over the screen on show.
#[cfg(target_os = "macos")]
pub(crate) fn keep_session_setting<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    keep_address(app, "setting:workshop-read-sessions".to_string())
}

/// Has the page show This computer, which every kind of folder has.
#[cfg(target_os = "macos")]
pub(crate) fn keep_resources<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    keep_address(app, "/this-computer/?view=overview".to_string())
}

/// Has the page show Automations, where each schedule says how its last run ended.
#[cfg(target_os = "macos")]
pub(crate) fn keep_automations<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    keep_address(app, "/automations/".to_string())
}

/// Has the page show Agents, where the accounts of an agent and the use of their plans stand.
#[cfg(target_os = "macos")]
pub(crate) fn keep_agents<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    keep_address(app, "/agents/".to_string())
}

/// Has the page bring the person to the conversation in which an agent asks for an app of this Mac.
#[cfg(target_os = "macos")]
pub(crate) fn keep_hand_talk<R: Runtime>(
    app: &AppHandle<R>,
    conversation: &str,
) -> tauri::Result<()> {
    keep_address(app, format!("hand-talk:{conversation}"))
}

/// Has the page bring the person to the session that `lives` there. What it is told is the page's to
/// forget once it has: it stands in no address. Refused where the person chose none of the folders.
#[cfg(target_os = "macos")]
pub(crate) fn keep_session<R: Runtime>(
    app: &AppHandle<R>,
    lives: &Whereabouts,
) -> tauri::Result<()> {
    let who = format!("session:{}:{}", lives.process, lives.started_at_ms);
    let chosen = crate::vault::chosen_folders();
    keep_place(app, &who, &lives.repository, chosen, |folder| {
        lives.folders.iter().any(|one| one == folder)
    })
}

/// The same for a started task, by its id. Its project is each chosen folder that lies in its repository
/// or holds it, and its own opens before one around it.
#[cfg(any(target_os = "macos", windows))]
pub(crate) fn keep_task<R: Runtime>(
    app: &AppHandle<R>,
    id: &str,
    repository: &Path,
) -> tauri::Result<()> {
    let chosen = own_first(crate::vault::chosen_folders(), repository);
    keep_place(app, &format!("task:{id}"), repository, chosen, |folder| {
        folder.starts_with(repository) || repository.starts_with(folder)
    })
}

#[cfg(any(target_os = "macos", windows))]
fn own_first(mut chosen: Vec<PathBuf>, repository: &Path) -> Vec<PathBuf> {
    chosen.sort_by_key(|folder| !folder.starts_with(repository));
    chosen
}

#[cfg(any(target_os = "macos", windows))]
fn keep_place<R: Runtime>(
    app: &AppHandle<R>,
    who: &str,
    repository: &Path,
    chosen: Vec<PathBuf>,
    is_its: impl Fn(&Path) -> bool,
) -> tauri::Result<()> {
    // Work reads no folder that was not granted, as the repository of a worktree chosen alone is not.
    let is_read = crate::vault::is_source_granted(repository);
    let told = told_place(who, is_read.then_some(repository), chosen, is_its);
    keep_address(app, told?)
}

/// Who, the repository Work reads, the chosen folders of that project, and after an empty line the other
/// projects inside one of them, whose map is not this one's.
#[cfg(any(target_os = "macos", windows))]
fn told_place(
    who: &str,
    repository: Option<&Path>,
    chosen: Vec<PathBuf>,
    is_its: impl Fn(&Path) -> bool,
) -> std::io::Result<String> {
    let refused = |why: &str| std::io::Error::new(std::io::ErrorKind::InvalidInput, why);
    let (folders, mut others): (Vec<PathBuf>, Vec<PathBuf>) =
        chosen.into_iter().partition(|folder| is_its(folder));
    let opens = folders
        .first()
        .ok_or_else(|| refused("the folder of the session is none the person chose"))?;
    let repository = repository.unwrap_or(opens);
    others.retain(|other| folders.iter().any(|folder| other.starts_with(folder)));

    let mut told = who.to_owned();
    let folders = folders.iter().map(PathBuf::as_path);
    let others = others.iter().map(PathBuf::as_path);
    let every = std::iter::once(repository).chain(folders);
    for folder in every.chain([Path::new("")]).chain(others) {
        let name = folder.to_str().filter(|name| !name.contains('\n'));
        let name = name.ok_or_else(|| refused("a folder has no name the page can read"))?;
        told.push('\n');
        told.push_str(name);
    }
    Ok(told)
}

fn keep_address<R: Runtime>(app: &AppHandle<R>, address: String) -> tauri::Result<()> {
    *app.state::<WaitingInstallLink>()
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(address);
    app.emit_to(MAIN_WINDOW_LABEL, INSTALL_LINK_EVENT, ())
}

/// Hands the waiting address over once.
#[tauri::command]
pub(crate) fn take_install_link(waiting: State<'_, WaitingInstallLink>) -> Option<String> {
    waiting
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .take()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `src/shared/lib/navigation/session-arrival.ts` reads this text.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_task_is_told_with_its_project_and_what_lies_in_that() {
        let chosen = ["/code/shop/docs", "/code/atlas", "/code/shop/docs/other"];
        let chosen = || chosen.map(PathBuf::from).to_vec();
        let repository = Path::new("/code/shop");
        let is_docs = |folder: &Path| folder == Path::new("/code/shop/docs");
        assert_eq!(
            told_place("task:7", Some(repository), chosen(), is_docs).unwrap(),
            "task:7\n/code/shop\n/code/shop/docs\n\n/code/shop/docs/other"
        );
        assert_eq!(
            told_place("task:7", None, chosen(), is_docs).unwrap(),
            "task:7\n/code/shop/docs\n/code/shop/docs\n\n/code/shop/docs/other"
        );
        assert!(told_place("task:7", Some(repository), chosen(), |_| false).is_err());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_folder_of_the_repository_opens_before_one_around_it() {
        let chosen = ["/code", "/code/shop/docs", "/code/atlas", "/code/shop"];
        let chosen = chosen.map(PathBuf::from).to_vec();
        let ordered = ["/code/shop/docs", "/code/shop", "/code", "/code/atlas"];
        assert_eq!(
            own_first(chosen, Path::new("/code/shop")),
            ordered.map(PathBuf::from)
        );
    }

    /// Every word written in this file. A second spelling the door accepts has to be written
    /// here, as a constant or in a branch of its own, so trying each word finds it.
    fn words_of_this_file() -> Vec<String> {
        let mut words: Vec<String> = include_str!("deep_link.rs")
            .split(|character: char| {
                !(character.is_ascii_alphanumeric() || "_-./%".contains(character))
            })
            .filter(|word| !word.is_empty())
            .map(String::from)
            .collect();
        words.sort();
        words.dedup();
        words
    }

    #[test]
    fn the_mcp_install_door_hands_back_its_payload_untouched() {
        let payload = "eyJuYW1lIjoiTm90aW9uIiwidHlwZSI6Imh0dHAiLCJ1cmwiOiJodHRwczovL21jcC5ub3Rpb24uY29tL21jcCJ9";
        assert_eq!(
            parse_install_deep_link(&format!("ontology-atlas://mcp?install={payload}")),
            Ok(payload.to_string())
        );
    }

    #[test]
    fn a_rooted_path_and_a_capitalised_scheme_are_the_same_door() {
        assert_eq!(
            parse_install_deep_link("ontology-atlas://mcp/?install=e30"),
            Ok("e30".to_string())
        );
        assert_eq!(
            parse_install_deep_link("Ontology-Atlas://mcp?install=e30"),
            Ok("e30".to_string())
        );
    }

    /// A token beside the payload refuses the whole URL, or a link could carry a
    /// credential into the app.
    #[test]
    fn a_url_carrying_a_token_is_refused_whole() {
        for url in [
            "ontology-atlas://mcp?install=e30&token=sk-live-0123456789",
            "ontology-atlas://mcp?token=sk-live-0123456789&install=e30",
            "ontology-atlas://mcp?install=e30&access_token=abc",
        ] {
            assert!(
                matches!(
                    parse_install_deep_link(url),
                    Err(DeepLinkRefusal::ExtraQueryKey(_))
                ),
                "{url} must be refused whole, not trimmed down to its payload"
            );
        }
    }

    #[test]
    fn a_second_install_parameter_refuses_rather_than_picks() {
        assert!(parse_install_deep_link("ontology-atlas://mcp?install=e30&install=e31").is_err());
    }

    #[test]
    fn no_other_destination_is_answered() {
        for url in [
            "ontology-atlas://concept/9d1f?install=e30",
            "ontology-atlas://topology?install=e30",
            "ontology-atlas://mcp/install?config=e30",
            "ontology-atlas://mcp/connectors?install=e30",
            "ontology-atlas://",
        ] {
            assert!(
                parse_install_deep_link(url).is_err(),
                "{url} must not open anything"
            );
        }
    }

    /// Every short spelling near the door, every other address the product names and every word
    /// of this file: only the two spellings of `mcp` open it, so a third destination fails here,
    /// whether it joins the constant or gets a branch of its own.
    #[test]
    fn mcp_is_the_only_destination_the_door_answers() {
        const ALPHABET: [char; 6] = ['m', 'c', 'p', '/', 'M', '.'];

        assert_eq!(INSTALL_DESTINATIONS, ["mcp", "mcp/"]);
        let mut destinations = vec![String::new()];
        let mut shorter = vec![String::new()];
        for _ in 0..5 {
            shorter = shorter
                .iter()
                .flat_map(|prefix| {
                    ALPHABET
                        .iter()
                        .map(move |letter| format!("{prefix}{letter}"))
                })
                .collect();
            destinations.extend(shorter.iter().cloned());
        }
        destinations.extend(
            [
                "concept",
                "node",
                "uid",
                "topology",
                "library",
                "docs",
                "install",
                "connectors",
                "settings",
                "open",
                "run",
                "exec",
                "write",
                "mcp-install",
                "mcp/install",
                "mcp%2F",
            ]
            .map(String::from),
        );
        destinations.extend(words_of_this_file());
        for destination in destinations {
            let answered =
                parse_install_deep_link(&format!("ontology-atlas://{destination}?install=e30"))
                    .is_ok();
            assert_eq!(
                answered,
                INSTALL_DESTINATIONS.contains(&destination.as_str()),
                "destination {destination:?}"
            );
        }
    }

    /// Any query key but `install`, beside a valid payload, refuses the whole URL: every near
    /// spelling and every word of this file, so a second key fails here whether it joins the
    /// constant or gets a branch of its own.
    #[test]
    fn install_is_the_only_query_key_the_door_accepts() {
        assert_eq!(INSTALL_KEY, "install");
        let near = [
            "config",
            "url",
            "name",
            "command",
            "args",
            "env",
            "headers",
            "uid",
            "node",
            "path",
            "Install",
            "INSTALL",
            "installs",
            "install%20",
            "install[]",
            "_install",
            "i",
        ]
        .map(String::from);
        let keys = near
            .into_iter()
            .chain(words_of_this_file())
            .filter(|key| key != INSTALL_KEY);
        for key in keys {
            assert_eq!(
                parse_install_deep_link(&format!("ontology-atlas://mcp?install=e30&{key}=e30")),
                Err(DeepLinkRefusal::ExtraQueryKey(key.clone())),
                "{key} must refuse the URL"
            );
        }
    }

    /// The door checks characters and hands the payload on; the form decodes it once.
    #[test]
    fn the_payload_is_handed_on_still_encoded() {
        assert_eq!(
            parse_install_deep_link("ontology-atlas://mcp?install=e30%3D"),
            Ok("e30%3D".to_string())
        );
    }

    #[test]
    fn a_foreign_scheme_is_refused_before_anything_else() {
        assert_eq!(
            parse_install_deep_link("https://ontologyatlas.com/mcp?install=e30"),
            Err(DeepLinkRefusal::ForeignScheme)
        );
        assert_eq!(
            parse_install_deep_link("file:///etc/passwd"),
            Err(DeepLinkRefusal::ForeignScheme)
        );
    }

    #[test]
    fn a_payload_with_an_unsafe_character_is_refused() {
        for url in [
            "ontology-atlas://mcp?install=e30\"+alert(1)",
            "ontology-atlas://mcp?install=e30'",
            "ontology-atlas://mcp?install=e30\\",
            "ontology-atlas://mcp?install=e 30",
            "ontology-atlas://mcp?install=<script>",
        ] {
            assert!(
                matches!(
                    parse_install_deep_link(url),
                    Err(DeepLinkRefusal::PayloadCharacter(_))
                ),
                "{url} must be refused for its characters"
            );
        }
    }

    #[test]
    fn an_oversized_payload_is_refused_rather_than_truncated() {
        let payload = "a".repeat(MAX_INSTALL_PAYLOAD_BYTES + 1);
        assert_eq!(
            parse_install_deep_link(&format!("ontology-atlas://mcp?install={payload}")),
            Err(DeepLinkRefusal::PayloadTooLong(
                MAX_INSTALL_PAYLOAD_BYTES + 1
            ))
        );
    }

    /// The real plugin, as the app's builder sets it up, and the addresses the app answered.
    struct OpenedApp {
        app: tauri::App<tauri::test::MockRuntime>,
        plugin: Box<dyn tauri::plugin::Plugin<tauri::test::MockRuntime>>,
        answered: std::sync::Arc<Mutex<Vec<String>>>,
    }

    impl OpenedApp {
        fn new() -> Self {
            let app = tauri::test::mock_app();
            let mut plugin: Box<dyn tauri::plugin::Plugin<_>> =
                Box::new(tauri_plugin_deep_link::init());
            let config = serde_json::json!({ "desktop": { "schemes": ["ontology-atlas"] } });
            plugin.initialize(app.handle(), config).unwrap();
            Self {
                app,
                plugin,
                answered: std::sync::Arc::default(),
            }
        }

        /// The system opening `url` with the app, the way each platform tells the plugin.
        fn system_opens(&mut self, url: &str) {
            #[cfg(target_os = "macos")]
            {
                let urls = vec![url.parse().unwrap()];
                let event = tauri::RunEvent::Opened { urls };
                self.plugin.on_event(self.app.handle(), &event);
            }
            #[cfg(not(target_os = "macos"))]
            {
                let _ = &self.plugin;
                let arguments = ["ontology-atlas", url];
                self.app.deep_link().handle_cli_arguments(arguments.iter());
            }
        }

        fn follow(&self) {
            let answered = std::sync::Arc::clone(&self.answered);
            follow_deep_links(self.app.handle(), move |url| {
                answered.lock().unwrap().push(url.to_string());
            });
        }

        fn answered(&self) -> Vec<String> {
            self.answered.lock().unwrap().clone()
        }
    }

    #[test]
    fn the_link_that_started_the_app_is_answered_once() {
        let mut opened = OpenedApp::new();
        opened.system_opens("ontology-atlas://mcp?install=e30");
        opened.follow();
        assert_eq!(opened.answered(), ["ontology-atlas://mcp?install=e30"]);
    }

    #[test]
    fn a_link_pressed_while_the_app_runs_is_answered_once() {
        let mut opened = OpenedApp::new();
        opened.follow();
        assert!(opened.answered().is_empty());
        opened.system_opens("ontology-atlas://mcp?install=e31");
        assert_eq!(opened.answered(), ["ontology-atlas://mcp?install=e31"]);
    }

    /// `run` needs a live event loop, so the call is pinned in its code.
    #[test]
    fn the_app_follows_its_links_at_start() {
        assert!(include_str!("../lib.rs").contains("follow_deep_links(app.handle(), "));
    }

    fn mock_window() -> tauri::WebviewWindow<tauri::test::MockRuntime> {
        let app = tauri::test::mock_builder()
            .manage(WaitingInstallLink::default())
            .invoke_handler(tauri::generate_handler![take_install_link])
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        tauri::WebviewWindowBuilder::new(&app, MAIN_WINDOW_LABEL, tauri::WebviewUrl::default())
            .build()
            .unwrap()
    }

    /// What the page gets from the command, through Tauri's own IPC.
    fn taken_by_the_page(
        window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    ) -> Option<String> {
        tauri::test::get_ipc_response(
            window,
            tauri::webview::InvokeRequest {
                cmd: "take_install_link".into(),
                callback: tauri::ipc::CallbackFn(0),
                error: tauri::ipc::CallbackFn(1),
                url: if cfg!(windows) {
                    "http://tauri.localhost"
                } else {
                    "tauri://localhost"
                }
                .parse()
                .unwrap(),
                body: tauri::ipc::InvokeBody::default(),
                headers: reqwest::header::HeaderMap::default(),
                invoke_key: tauri::test::INVOKE_KEY.to_string(),
            },
        )
        .expect("the command answers")
        .deserialize()
        .expect("an address or nothing")
    }

    /// Counts the event the page listens for.
    fn events_of(
        window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    ) -> std::sync::Arc<std::sync::atomic::AtomicUsize> {
        use tauri::Listener;
        let count = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let seen = std::sync::Arc::clone(&count);
        window.listen(INSTALL_LINK_EVENT, move |_| {
            seen.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        });
        count
    }

    #[test]
    fn a_link_pressed_before_the_page_is_up_waits_for_it_and_is_handed_over_once() {
        let window = mock_window();
        keep_install_link(window.app_handle(), "e30").unwrap();
        assert_eq!(
            taken_by_the_page(&window).as_deref(),
            Some("/mcp/?tab=connectors&install=e30")
        );
        assert_eq!(taken_by_the_page(&window), None);
    }

    /// The second press of one link is a press like any other: the page hears of it and gets it.
    #[test]
    fn the_same_link_pressed_twice_reaches_the_page_twice_without_moving_it() {
        let window = mock_window();
        let events = events_of(&window);
        let address_before = window.url().unwrap();
        for press in 1..=2 {
            keep_install_link(window.app_handle(), "e30").unwrap();
            assert_eq!(events.load(std::sync::atomic::Ordering::SeqCst), press);
            assert!(taken_by_the_page(&window).is_some(), "press {press}");
        }
        assert_eq!(window.url().unwrap(), address_before);
    }

    #[test]
    fn of_two_links_waiting_the_page_gets_the_last() {
        let window = mock_window();
        keep_install_link(window.app_handle(), "e30").unwrap();
        keep_install_link(window.app_handle(), "e31").unwrap();
        assert_eq!(
            taken_by_the_page(&window).as_deref(),
            Some("/mcp/?tab=connectors&install=e31")
        );
        assert_eq!(taken_by_the_page(&window), None);
    }

    /// It has to be a setting of the page, whose catalog names its id.
    #[cfg(target_os = "macos")]
    #[test]
    fn the_panel_hands_over_a_setting_the_page_has() {
        let window = mock_window();
        keep_session_setting(window.app_handle()).unwrap();
        let taken = taken_by_the_page(&window).expect("a setting");
        let id = taken
            .strip_prefix("setting:")
            .expect("the page's word for one");
        let catalog = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../src/widgets/app-settings-menu/model/catalog");
        let is_listed = std::fs::read_dir(catalog)
            .unwrap()
            .map(|file| file.unwrap().path())
            .filter(|file| !file.to_string_lossy().ends_with(".test.ts"))
            .any(|file| {
                std::fs::read_to_string(file)
                    .unwrap()
                    .contains(&format!("id: '{id}'"))
            });
        assert!(is_listed, "{id}");
    }

    #[cfg(target_os = "macos")]
    fn lives(repository: &str, folders: &[&str], process: u32) -> Whereabouts {
        Whereabouts {
            repository: repository.into(),
            folders: folders.iter().map(PathBuf::from).collect(),
            process,
            started_at_ms: 1_798_000_000_123,
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_session_waits_for_the_page_and_is_handed_over_once_and_only_the_last() {
        let shop = "/code/the shop: two";
        let _scope = crate::vault::EnforcedScope::granting(&[shop.into()]);
        let window = mock_window();
        keep_session_setting(window.app_handle()).unwrap();
        keep_session(window.app_handle(), &lives(shop, &[shop], 7)).unwrap();
        keep_session(window.app_handle(), &lives(shop, &[shop], 8)).unwrap();
        assert_eq!(
            taken_by_the_page(&window),
            Some(format!("session:8:1798000000123\n{shop}\n{shop}\n"))
        );
        assert_eq!(taken_by_the_page(&window), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_session_is_handed_over_with_every_folder_of_its_project_and_those_of_others_in_it() {
        let folders = ["/code/shop", "/code/shop/docs", "/code/shop-fix/docs"];
        let inner = "/code/shop/parts/docs";
        let chosen = [&folders[..], &[inner, "/code/tools"]].concat();
        let chosen: Vec<PathBuf> = chosen.iter().map(PathBuf::from).collect();
        let _scope = crate::vault::EnforcedScope::granting(&chosen);
        let window = mock_window();
        let gone = [&folders[..], &["/code/gone"]].concat();
        keep_session(window.app_handle(), &lives("/code/shop", &gone, 7)).unwrap();
        let taken = taken_by_the_page(&window).expect("a session");
        let told: Vec<&str> = taken.lines().skip(1).collect();
        let [docs, fix] = [folders[1], folders[2]];
        assert_eq!(told[0], "/code/shop", "the repository");
        assert_eq!(told[1], "/code/shop", "what opens it");
        assert_eq!(told.len(), 6);
        assert!(told[2..4].contains(&docs) && told[2..4].contains(&fix));
        assert_eq!(told[4..], ["", inner]);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_repository_nobody_granted_is_read_by_the_worktree_that_was_chosen() {
        let worktree = "/code/shop-fix";
        let _scope = crate::vault::EnforcedScope::granting(&[worktree.into()]);
        let window = mock_window();
        keep_session(window.app_handle(), &lives("/code/shop", &[worktree], 7)).unwrap();
        let taken = taken_by_the_page(&window).expect("a session");
        assert_eq!(taken.lines().nth(1), Some(worktree));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_session_of_a_folder_nobody_chose_is_refused_and_moves_nothing() {
        let two_lines = "/code/shop/two\nlines";
        let chosen = ["/code/shop", two_lines].map(PathBuf::from);
        let _scope = crate::vault::EnforcedScope::granting(&chosen);
        let window = mock_window();
        let events = events_of(&window);
        for folder in ["/code", "/code/shop/docs", "/code/shopping", "", two_lines] {
            let kept = keep_session(window.app_handle(), &lives("/code/shop", &[folder], 7));
            assert!(kept.is_err(), "{folder:?}");
        }
        assert_eq!(events.load(std::sync::atomic::Ordering::SeqCst), 0);
        assert_eq!(taken_by_the_page(&window), None);
    }

    /// Whatever a link carries, the page gets the address of the form or nothing.
    #[test]
    fn no_link_from_outside_names_a_session() {
        for url in [
            "ontology-atlas://session:7:/code/shop",
            "ontology-atlas://session?install=7",
            "ontology-atlas://mcp?session=7:/code/shop",
            "ontology-atlas://mcp?install=session:7:/code/shop",
        ] {
            assert!(parse_install_deep_link(url).is_err(), "{url}");
        }
        let window = mock_window();
        let payload = parse_install_deep_link("ontology-atlas://mcp?install=session%3A7").unwrap();
        keep_install_link(window.app_handle(), &payload).unwrap();
        let taken = taken_by_the_page(&window).expect("the form's address");
        assert!(taken.starts_with("/mcp/?"), "{taken}");
    }
}
