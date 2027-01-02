#![expect(
    clippy::disallowed_types,
    reason = "the app runs programs and opens sockets in many places; `clippy.toml`'s list \
              holds only the agent turn's tree, which denies it again (`crates/vault-agent/src/llm/agent_turn.rs`)"
)]
// `unsafe` lives only in `app_shell/system_calls/`: the system calls no safe wrapper in `std` or a linked
// crate (`rustix`, the typed `objc2` crates) can make. Anywhere else a file, process or
// descriptor call goes through those safe crates, so the compiler refuses a new `unsafe`
// outside that module even when it carries a `SAFETY:` comment; `unsafe_confined.rs` refuses
// an `allow` that would reopen it and an `unsafe` under another platform's `cfg`.
#![deny(unsafe_code)]
// The methods `clippy.toml` refuses are ones shipped code must not call. A test may wait on the
// program it started: the test runner ends one that hangs.
#![cfg_attr(test, allow(clippy::disallowed_methods))]

use ::agent_setup::{connectors, detection, install, isolation, runtime};
#[cfg(test)]
use ::branch_acts;
#[cfg(test)]
use ::confined_files::verbatim;
#[cfg(test)]
use ::git_accounts;
#[cfg(test)]
use ::git_auto_pull;
#[cfg(test)]
use ::git_review;
use ::mac_hand;
use agent_harness::{agent_files, harness_improve, harness_scopes};
use agent_programs::{
    FilesOfACall, Over, ReadsCalls, TextOf, address_may_be_seen, claude_calls, claude_run,
    command_changes, command_may_be_seen,
};
use atlas_contract::coded_error;
use connected_code::{code_reader, harness_source::connected_code_folder};
use detection::programs_of_the_person;
use document_recheck::KeptDates;
#[cfg(all(test, unix))]
use git_calls::test_git;
use git_calls::{
    base_line::base_line,
    code_sources::can_be_committed,
    kept_indexes::{PageIndexes, clear_kept_indexes, sweep_kept_indexes},
    repo::{RepositoryAround, find_repo_root, locate_repository, project_around},
    runner::{end_runs, environment_before_hardening, hardened_repository},
    worktree_places::{resolve_as_far_as_it_exists, worktree_folders},
};
use git_history::{NewProjects, ToolReplies};
#[cfg(test)]
use git_review::changed_file_count;
use git_review::is_picture;
use granted_vault as vault;
#[cfg(target_os = "macos")]
use mac_hand::{Desk as HandDesk, control as hand_control, guide as hand_permission};
use machine_calls::home;
#[cfg(test)]
use model_calls::http::USER_AGENT;
use model_calls::meaning;
use session_reading::{agent_sessions, for_tasks};
use shown_changes::withheld::{PrivateName, TextOfTask};
use source_library::{library, project_source};
use std::io::Write;
use std::sync::Arc;
use vault_agent::{agent_setup, jev, llm, vault_agent_tools};
use vault_archives::{
    analysis_append as analysis_archive, meaning_transition_archive, task_baseline, turn_keeper,
    undo_commands as agent_undo,
};
use vault_records::connectors::{Connector, ConnectorTransport, ConnectorVariable, NotToStart};
use vault_screens::{open_vault, organization, source_search, source_text};

// All the updater may ask of the network: one GET.
use model_calls::{
    fetch::Get,
    http::{Flow, Receive, Stop},
};

#[cfg(test)]
use ::test_folder;
use ::workarounds;
#[cfg(all(test, unix))]
use ::workarounds::operations as fix_operations;
use changed_file::Withheld;
use tauri::{Manager, RunEvent};
#[cfg(test)]
use test_git_settings as _;
use work_screen::{harness_conflicts, work_status};
// The stand-in programs of the tests, under the name they had here.
#[cfg(all(test, unix))]
use test_git_settings as test_program;

#[cfg(test)]
#[cfg(unix)]
mod act_crash_tests;
mod app_shell;
#[cfg(test)]
mod area_crates;
mod compositions;
mod features;
#[cfg(test)]
mod keychain_scan;
#[cfg(test)]
mod layout_golden_tests;
#[cfg(test)]
mod library_bindings_tests;
#[cfg(test)]
mod model_commands_tests;
#[cfg(test)]
mod no_console;
mod transports;
#[cfg(test)]
mod tree_facts_bindings_tests;
#[cfg(test)]
mod unsafe_confined;
#[cfg(test)]
mod work_screen_tests;

use app_shell::act_door::{CutShort, finish_work};
#[cfg(desktop)]
use app_shell::answer_deep_link;
use app_shell::app_log::{QuietStderr, install_panic_logger};
#[cfg(desktop)]
use app_shell::deep_link::follow_deep_links;
#[cfg(target_os = "macos")]
use app_shell::open_file_limit::raise_open_file_limit;
use app_shell::title_bar::place_main_window_buttons;
#[cfg(target_os = "macos")]
use app_shell::tray::{ActsAlone, install_native_tray};
use app_shell::webview_verify::{
    WEBVIEW_VERIFY_ENV, apply_verify_window_size, isolate_verify_webview_storage,
    map_entry_diagnostic, write_verify_line,
};
#[cfg(target_os = "macos")]
use app_shell::webview_verify::{make_no_window, starts_without_a_window, stays_out_of_sight};
#[cfg(target_os = "macos")]
use app_shell::window::disable_webview_frame_rate_cap;
use app_shell::window::{
    GEOMETRY_SOURCE_DEFAULT, GEOMETRY_SOURCE_HARNESS, GEOMETRY_SOURCE_RESTORED,
    fit_main_window_to_display, read_saved_window_state, schedule_show_main_window,
    show_main_window,
};
use compositions::opens_with_mac::reads::LoginOpening;
use compositions::task_asks::removal::AgentsOnHold;
use install::clearing::{BusyChat, Chats, HeldChats};
use install::setup::remove::InstalledByAtlas;
use runtime::AgentInstallProgressState;
use vault::{VaultWatcherState, WatchListeners};

// A release whose keys go to the store in memory would lose each of them as it quits.
#[cfg(not(any(test, debug_assertions)))]
const _: () = assert!(!model_calls::secrets::KEYS_STAND_IN);
// A release that has the vault's `test-hooks` would open a folder nobody granted.
#[cfg(not(any(test, debug_assertions)))]
const _: () = assert!(!vault::launch::GRANTS_STAND_IN);
// One that has the crate's `test-hooks` would look for the Git of a test.
#[cfg(not(any(test, debug_assertions)))]
const _: () = assert!(!git_calls::GIT_STANDS_IN);
// One that has the crate's `test-hooks` would say that a sign-in is gone while the keychain keeps it.
#[cfg(not(any(test, debug_assertions)))]
const _: () = assert!(!isolation::KEYCHAIN_STANDS_IN);

// One that has the crate's `test-hooks` would forget with each quit which apps were picked.
#[cfg(not(any(test, debug_assertions)))]
const _: () = assert!(!::mac_hand::PICKS_STAND_IN);
// One made with `ATLAS_HAND_STAND_IN` would start any program at that path in the place of Atlas Hand.
#[cfg(not(any(test, debug_assertions)))]
const _: () = assert!(!::mac_hand::HELPER_STANDS_IN);

#[cfg(target_os = "macos")]
const FILE_BROWSER: vault::launch::FileBrowser = vault::launch::FileBrowser {
    open: app_shell::open_folder_in_finder,
    select: app_shell::select_in_finder,
    open_as_text: app_shell::open_in_editor::open_as_text,
};
/// Explorer and Linux file managers open the parent with the folder selected.
#[cfg(not(target_os = "macos"))]
const FILE_BROWSER: vault::launch::FileBrowser = vault::launch::FileBrowser {
    open: app_shell::reveal_in_file_manager,
    select: app_shell::reveal_in_file_manager,
    open_as_text: app_shell::open_in_editor::open_as_text,
};

fn own_mode(
    folder: &std::path::Path,
    account: &std::path::Path,
    ran: Option<&str>,
) -> agent_talk::program::Mode {
    use agent_talk::program::Mode;
    use harness_scopes::StartMode;

    match harness_scopes::own_start_mode(folder, account, ran) {
        StartMode::Asks => Mode::Asks,
        StartMode::AcceptsEdits => Mode::AcceptsEdits,
        StartMode::Plans => Mode::Plans,
        StartMode::Auto => Mode::Auto,
        StartMode::DeniesWhatWouldAsk => Mode::DeniesWhatWouldAsk,
        StartMode::BypassesPermissions => Mode::BypassesPermissions,
    }
}

/// What a conversation of a panel asks of the rest of the app.
fn what_panels_ask_of<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> compositions::task_asks::panel_run::OfTheApp {
    compositions::task_asks::panel_run::OfTheApp {
        fix: Box::new({
            let app = app.clone();
            move |fix, folder| {
                workarounds::fix_folders::place_of_fix(&app, fix, folder, |checkout| {
                    vault::is_source_granted(checkout) || vault::is_vault_granted(checkout)
                })
            }
        }),
        project_of: Box::new(|folder| {
            let code = connected_code_folder(folder).unwrap_or_else(|| folder.to_path_buf());
            project_around(&code).ok()
        }),
        atlas_server: Box::new({
            let app = app.clone();
            move || agent_setup::program_for_agents(&app)
        }),
        token: Box::new(connectors::secrets::stored_token),
        lines: Arc::new({
            let app = app.clone();
            move |run, folder, lines_for| {
                let app_data = app.path().app_data_dir().ok()?;
                compositions::task_asks::folder_of_lines(&app_data, run, folder, lines_for)
            }
        }),
        adapter_talks: Box::new({
            let app = app.clone();
            move |folder| {
                let app_data = app.path().app_data_dir().ok();
                let home = app_data.and_then(|store| isolation::home_of_adapter_chats(&store));
                home.map_or_default(|home| {
                    session_reading::agent_sessions::conversations_in(&home, folder)
                })
            }
        }),
        conversation_of_task: Box::new(|home, folder, session| {
            use session_reading::agent_sessions::{config_homes, conversation_file};

            let homes = home.map_or_else(config_homes, |home| vec![home.to_path_buf()]);
            conversation_file(&homes, folder, session)
        }),
        keeps_conversation: Box::new({
            let app = app.clone();
            move |file, folder| {
                let own = home::home_folder().map(|home| home.join(".claude"));
                let app_data = app.path().app_data_dir().ok();
                let of_the_adapter =
                    app_data.and_then(|store| isolation::home_of_adapter_chats(&store));
                let accounts = agent_accounts::Accounts::of_the_app().folders();
                let homes = own.into_iter().chain(of_the_adapter).chain(accounts);
                let homes: Vec<_> = homes.collect();
                session_reading::agent_sessions::keeps_conversation(&homes, file, folder)
            }
        }),
        runs_now: Box::new({
            let app = app.clone();
            move |session| {
                let running = work_status::running::Running::of(&app);
                session_reading::agent_sessions::runs_now(&running, session.as_str())
            }
        }),
        own_mode: Box::new(own_mode),
        runs_under: Box::new({
            let app = app.clone();
            move |shell| {
                use compositions::task_asks::operations::{LOOKS_FOR, LeftRunning};
                use work_status::running::{Running, RunsStill};

                match Running::of(&app).commands_under(shell, LOOKS_FOR) {
                    RunsStill::Commands(names) => LeftRunning::Commands { names },
                    RunsStill::Nothing => LeftRunning::Nothing {},
                    RunsStill::NotKnown => LeftRunning::NotKnown {},
                }
            }
        }),
        hand: Arc::new({
            let app = app.clone();
            move || app.try_state::<turn_door::HandFor>()?()
        }),
        // Which folder a new one runs on only the person's shell knows, so each that Atlas knows is looked at.
        file_naming: Box::new(|name, folder, account| {
            let homes = session_reading::agent_sessions::config_homes();
            let folders = home::home_folder().into_iter().chain(homes);
            let folders = folders.chain(account.map(Into::into));
            let own: Vec<_> = folders.map(|one| one.join(".claude.json")).collect();
            connectors::same_name::file_naming(name, folder, &own)
        }),
        codex_models: Box::new({
            use compositions::task_asks::codex_models::models_of;

            let app = app.clone();
            move |folder| models_of(|asked_by, at| codex_to_ask(&app, asked_by, at), folder)
        }),
        files_named: Box::new({
            let on = tauri::async_runtime::handle();
            let files = worktree_files::named_files::NamedFiles::read_on(on.inner());
            move |folder, typed, budget| files.that_fit(folder, typed, budget)
        }),
        is_withheld,
        environment: STARTED_WORK.environment,
    }
}

/// The Codex that would run in a terminal of Atlas's, with the account and the settings it would have there.
#[cfg(unix)]
fn codex_to_ask(
    _: &tauri::AppHandle<impl tauri::Runtime>,
    asked_by: &str,
    folder: &std::path::Path,
) -> Option<std::process::Command> {
    terminal_host::in_own_shell(&format!("codex {asked_by}"), folder)
}

/// No shell reads startup files here, so the program is looked for as it is for a terminal.
#[cfg(not(unix))]
fn codex_to_ask(
    app: &tauri::AppHandle<impl tauri::Runtime>,
    asked_by: &str,
    folder: &std::path::Path,
) -> Option<std::process::Command> {
    let mut codex = runtime::program_here(app, "codex")?;
    codex.arg(asked_by).current_dir(folder);
    Some(codex)
}

/// The conversations of the tasks' agents and of the panels, one set for the app.
fn talks_of<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> compositions::task_asks::reads::Reads {
    if let Some(talks) = app.try_state::<compositions::task_asks::reads::Reads>() {
        return talks.inner().clone();
    }
    let talks = compositions::task_asks::reads::Reads::of(
        app.state::<started_work::StartedWork>().inner().clone(),
        what_panels_ask_of(app),
    );
    app.manage(talks.clone());
    talks
}

/// What keeps `main` up to date where a person switched that on, one for the app.
fn auto_pull_of<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> git_auto_pull::AutoPull {
    if let Some(pull) = app.try_state::<git_auto_pull::AutoPull>() {
        return pull.inner().clone();
    }
    let running = app.clone();
    let pull = git_auto_pull::AutoPull::new(
        app.path().app_data_dir().ok().as_deref(),
        app.state::<act_door::Door>().inner().clone(),
        Box::new(move |folder| agent_there(&running, folder)),
    );
    app.manage(pull.clone());
    pull
}

/// The Git accounts of this computer, one list for the app.
fn git_accounts_of<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> git_accounts::GitAccounts {
    if let Some(accounts) = app.try_state::<git_accounts::GitAccounts>() {
        return accounts.inner().clone();
    }
    let folder = app.path().app_data_dir().ok();
    let accounts = git_accounts::GitAccounts::new(folder.as_deref());
    app.manage(accounts.clone());
    accounts
}

/// What Claude Code does in the worktree `folder`: of two, the one that works, for until it is done no answer
/// lets `main` move. A list that is off or not read tells of none.
#[cfg(target_os = "macos")]
fn agent_there<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    folder: &std::path::Path,
) -> Option<git_auto_pull::AgentThere> {
    use agent_sessions::for_tickets::{AgentStands, agents_in_worktrees};
    use git_auto_pull::AgentThere;

    /// Another read of the list may run, for a second at most.
    const TRIES: u8 = 3;
    let running = work_status::running::Running::of(app);
    let real = |folder: &std::path::Path| ::confined_files::verbatim::canonicalize(folder).ok();
    let folder_at = real(folder);
    for _ in 0..TRIES {
        if let Some(agents) = agents_in_worktrees(&running, folder) {
            let stands = |how: AgentStands| {
                agents.iter().any(|agent| {
                    agent.stands == how && folder_at.is_some() && real(&agent.worktree) == folder_at
                })
            };
            let works = stands(AgentStands::Works).then_some(AgentThere::Works);
            return works.or_else(|| {
                stands(AgentStands::WaitsForThePerson).then_some(AgentThere::WaitsForAnswer)
            });
        }
        if work_status::may_ask().is_err() {
            return None;
        }
        std::thread::sleep(std::time::Duration::from_secs(1));
    }
    None
}

/// Only on macOS does Atlas read a list of sessions.
#[cfg(not(target_os = "macos"))]
fn agent_there<R: tauri::Runtime>(
    _: &tauri::AppHandle<R>,
    _: &std::path::Path,
) -> Option<git_auto_pull::AgentThere> {
    None
}

#[cfg(target_os = "macos")]
fn cleared_alone(app: &tauri::AppHandle) -> Option<app_shell::tray::Cleared> {
    const GIGABYTE: u64 = 1_000_000_000;
    let last = work_status::build_output::BuildOutput::of(app).cleared_alone()?;
    Some(app_shell::tray::Cleared {
        gigabytes: last.gained_bytes.get() / GIGABYTE,
        ended_at: last.ended_at,
    })
}

#[cfg(target_os = "macos")]
fn window_is_in_front(app: &tauri::AppHandle) -> bool {
    let window = app.get_webview_window(MAIN_WINDOW_LABEL);
    window.is_some_and(|it| it.is_focused().unwrap_or(false))
}

#[cfg(target_os = "macos")]
fn named_task(
    work: &started_work::StartedWork,
    id: &str,
) -> Option<app_shell::asks_of_tasks::Task> {
    let task = work.task(id.parse().ok()?)?;
    Some(app_shell::asks_of_tasks::Task {
        id: id.to_owned(),
        name: task.name.unwrap_or(task.title),
        folder: task.folder,
        repository: task.repository,
    })
}

/// `None` for one that tells nothing of itself.
#[cfg(target_os = "macos")]
fn agent_now(
    agent: &compositions::task_asks::operations::AgentStanding,
) -> Option<app_shell::asks_of_tasks::AgentNow> {
    use app_shell::asks_of_tasks::TaskDoing;
    use turn_engine::TalkStanding;

    let doing = match agent.stands {
        TalkStanding::Works => TaskDoing::Works,
        TalkStanding::Asks | TalkStanding::AsksElsewhere => TaskDoing::Asks,
        TalkStanding::Answered => TaskDoing::Finished,
        TalkStanding::NoTurn
        | TalkStanding::Stopped
        | TalkStanding::Failed
        | TalkStanding::Unknown
        | TalkStanding::Ended => TaskDoing::Other,
    };
    (agent.hears == turn_engine::Hears::Yes).then_some(app_shell::asks_of_tasks::AgentNow {
        task: agent.task.0.clone(),
        terminal: agent.terminal.0.clone(),
        doing,
        turn_ended_at: agent.turn_ended_at,
    })
}

/// The same of one that tells it to its terminal alone. `None` where it told nothing.
#[cfg(target_os = "macos")]
fn told_now(agent: started_work::ToldNow) -> Option<app_shell::asks_of_tasks::AgentNow> {
    use app_shell::asks_of_tasks::{TaskDoing, TerminalWish};
    use started_work::ToldState;

    let since = agent
        .told
        .since
        .and_then(atlas_contract::Moment::at_epoch_ms);
    let waits = |wish| TaskDoing::WaitsInItsTerminal { wish, since };
    let doing = match agent.told.state? {
        ToldState::Working => TaskDoing::Works,
        ToldState::Done => TaskDoing::Finished,
        ToldState::Idle => TaskDoing::Rests,
        ToldState::Failed => TaskDoing::Other,
        ToldState::WaitsForLeave => waits(TerminalWish::Leave),
        ToldState::WaitsForAnswer => waits(TerminalWish::Answer),
        ToldState::WaitsForSignIn => waits(TerminalWish::SignIn),
        ToldState::Waits => waits(TerminalWish::Unsaid),
    };
    Some(app_shell::asks_of_tasks::AgentNow {
        task: agent.task.to_string(),
        terminal: agent.terminal,
        doing,
        turn_ended_at: since.filter(|_| doing == TaskDoing::Finished),
    })
}

/// What the agents of started tasks ask, as the menu bar takes it, and the panel's own way to answer.
#[cfg(target_os = "macos")]
fn asks_of_tasks(app: &tauri::AppHandle) -> app_shell::asks_of_tasks::AsksOfTasks {
    use app_shell::asks_of_tasks::{Answer, AsksOfTasks, Became, Request, TasksNow, Words};
    use atlas_contract::Operation;
    use compositions::task_asks::from_menu_bar::answers_alone;
    use compositions::task_asks::operations::TaskAskAnswer;
    use futures_util::future::{Either, select};
    use transports::panel;

    let door = app.state::<act_door::Door>().inner().clone();
    let transport = Arc::new(panel::PanelTransport::of_the_app(
        door,
        TaskAskAnswer::NAME,
        |acts| answers_alone(acts, &talks_of(app)),
    ));
    AsksOfTasks {
        follow: |app| {
            let work = app.state::<started_work::StartedWork>().inner().clone();
            let asks = talks_of(app).talks.follow_asks();
            let terminals_told = Arc::new(tokio::sync::Notify::new());
            let notes = Arc::clone(&terminals_told);
            work.when_told(Arc::new(move || notes.notify_one()));
            let first = (asks, None::<Arc<_>>, work, terminals_told);
            let told = futures_util::stream::unfold(first, |held| async move {
                let (mut asks, last, work, terminals_told) = held;
                let now = {
                    let (asked, told) = (asks.next(), terminals_told.notified());
                    match select(std::pin::pin!(asked), std::pin::pin!(told)).await {
                        Either::Left((now, _)) => Arc::new(now?),
                        Either::Right(((), _)) => last.unwrap_or_default(),
                    }
                };
                let request = |ask: &compositions::task_asks::operations::TaskAsk| {
                    Some(Request {
                        id: ask.id.as_str().to_owned(),
                        terminal: ask.terminal.0.clone(),
                        asked_at: ask.asked_at,
                        task: Arc::new(named_task(&work, &ask.task.0)?),
                    })
                };
                let tasks = TasksNow {
                    requests: now.asks.iter().filter_map(request).collect(),
                    agents: now
                        .standings
                        .iter()
                        .filter_map(agent_now)
                        .chain(work.told_now().into_iter().filter_map(told_now))
                        .collect(),
                };
                Some((tasks, (asks, Some(now), work, terminals_told)))
            });
            Box::pin(told)
        },
        task: |app, id| named_task(&app.state::<started_work::StartedWork>(), id),
        words: |app, ask| {
            talks_of(app).talks.waiting(ask, |_, ask| Words {
                what: Arc::clone(&ask.what),
                elsewhere: ask.elsewhere.clone(),
            })
        },
        programs_in: |app, terminal| {
            app.state::<started_work::StartedWork>()
                .programs_in(terminal)
        },
        answers_for_the_person: Box::new(move |ask, answer| {
            let transport = Arc::clone(&transport);
            Box::pin(async move {
                let answer = match answer {
                    Answer::AllowOnce => panel::Answer::AllowOnce,
                    Answer::Deny => panel::Answer::Deny,
                };
                match transport.answer(&ask, answer).await {
                    panel::Became::Sent => Became::Sent,
                    panel::Became::TooLate => Became::TooLate,
                    panel::Became::NotNoted => Became::NotNoted,
                    panel::Became::NotSent => Became::NotSent,
                    panel::Became::CannotTell => Became::CannotTell,
                }
            })
        }),
    }
}

/// Which app agents may use, and what they do in one.
fn hand_desk<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> mac_hand::Desk {
    let runtime = tauri::async_runtime::handle();
    app.path().app_data_dir().map_or_else(
        |_| mac_hand::Desk::default(),
        |app_data| {
            mac_hand::Desk::of_this_app(&app_data, runtime.inner(), env!("CARGO_PKG_VERSION"))
        },
    )
}

/// As a line pressed in the menu bar's panel does.
#[cfg(target_os = "macos")]
fn opens_hand_talk(app: &tauri::AppHandle) -> app_shell::hand_control::OpensTalk {
    let app = app.clone();
    app_shell::hand_control::OpensTalk(Box::new(move |conversation| {
        show_main_window(&app);
        if let Err(error) = app_shell::deep_link::keep_hand_talk(&app, conversation) {
            log::warn!("the conversation that asks for an app was not opened: {error}");
        }
    }))
}

/// Every operation the app answers: one line for each family, bound to what it reads of `app`.
fn register_operations<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    catalogue: &mut act_door::CatalogueBuilder,
) {
    let work = app.state::<started_work::StartedWork>();
    work_status::register(catalogue, &work_status::Owners::of(app));
    document_recheck::operations::register(catalogue, &document_recheck::reads::Reads::of(app));
    agent_harness::operations::register(catalogue, &agent_harness::reads::Reads::default());
    git_history::operations::register(catalogue, &new_projects_of(app));
    git_review::operations::register(catalogue, &git_review::reads::Reads);
    git_accounts::register(catalogue, &git_accounts_of(app));
    vault::operations::register(
        catalogue,
        &vault::reads::Reads::beside(
            app.state::<app_shell::projects_folder::ProjectsFolder>()
                .desk()
                .clone(),
        ),
    );
    compositions::task_asks::operations::register(catalogue, &talks_of(app));
    let desk = hand_desk(app);
    app.manage(compositions::hand_in_talks::hand_for(&desk, {
        let app = app.clone();
        move || agent_setup::program_for_agents(&app)
    }));
    mac_hand::operations::register(catalogue, &desk);
    #[cfg(target_os = "macos")]
    if desk.is_offered() && !stays_out_of_sight() {
        app_shell::hand_guide::stands_by(app, &desk);
        app_shell::hand_control::stands_by(app, &desk);
    }
    workarounds::operations::register(
        catalogue,
        &workarounds::fix_worktree::deletion::Fixes::of(app),
    );
    features::register(app, catalogue);
    organization::operations::register(catalogue, &organization::reads::Reads);
    compositions::cut_off_acts::operations::register(
        catalogue,
        &compositions::cut_off_acts::reads::Reads::through(
            app.state::<act_door::Door>().inner().clone(),
            |folder| {
                let opened = vault::GrantedSource::named(folder).ok()?;
                Some(opened.into_path())
            },
        ),
    );
    compositions::work_changes::operations::register(
        catalogue,
        &compositions::work_changes::reads::Reads::of(
            work.inner().clone(),
            std::sync::Arc::new({
                let app = app.clone();
                move |map, files| {
                    open_vault::places_of_files(&app, MAIN_WINDOW_LABEL, map.into(), files)
                }
            }),
            belongings_on_the_map(app).into(),
            WHAT_IS_SECRET,
            is_picture,
            STARTED_WORK.environment,
        ),
    );
    compositions::projects_folder::operations::register(
        catalogue,
        app.state::<app_shell::projects_folder::ProjectsFolder>()
            .desk(),
    );
    compositions::codex_plan::operations::register(catalogue, &what_codex_told(app));
    compositions::opens_with_mac::operations::register(
        catalogue,
        &compositions::opens_with_mac::reads::Reads::of(login_opening),
    );
    compositions::new_tasks::operations::register(catalogue, work.inner());
    branch_acts::register(catalogue, &branch_acts::BranchActs);
    git_auto_pull::register(catalogue, &auto_pull_of(app));
    register_tickets(app, catalogue);
    compositions::wiki::operations::register(
        catalogue,
        &compositions::wiki::reads::Reads::of(compositions::wiki::reads::Needs {
            is_granted: STARTED_WORK.is_granted,
            belongings: belongings_on_the_map(app),
        }),
    );
    compositions::ended_sessions::operations::register(catalogue, &what_goes_on_here(app));
    compositions::project_terminals::operations::register(catalogue, work.inner());
    compositions::task_folders::operations::register(
        catalogue,
        &compositions::task_folders::reads::Reads::of(work.inner().clone(), WHAT_CLEARS_A_FOLDER),
    );
    compositions::agent_changes::register(
        catalogue,
        work.inner().clone(),
        app_shell::agent_steps_kept::desk_of(app),
    );
    compositions::web_pages::operations::register(catalogue, &web_pages_of(app));
    compositions::waiting_agents::operations::register(catalogue, &waiting_agents(app));
}

/// What was read of them stays in the app's state: a folder taken off the list has it deleted.
fn register_tickets<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    catalogue: &mut act_door::CatalogueBuilder,
) {
    let tickets = compositions::tickets::reads::Reads::of(what_tickets_ask_of(app));
    app.manage(tickets.clone());
    let work = app.state::<started_work::StartedWork>();
    compositions::tickets::register(catalogue, &tickets, work.inner());
}

/// The one count of who waits, made by whoever asks first: the watch of the menu bar may be before the page.
fn waiting_agents<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> compositions::waiting_agents::reads::Reads {
    // It keeps the one that stands there already.
    app.manage(compositions::waiting_agents::reads::Reads::default());
    app.state::<compositions::waiting_agents::reads::Reads>()
        .inner()
        .clone()
}

/// Who waits, as the menu bar counts it, reaches the pages that follow it.
#[cfg(target_os = "macos")]
fn tells_who_waits(app: &tauri::AppHandle, waits: Vec<app_shell::control_tower::WaitsHere>) {
    use compositions::waiting_agents::operations::RepositoryWaits;

    let told = waits.into_iter().map(|here| RepositoryWaits {
        folders: here
            .folders
            .iter()
            .map(|folder| folder.to_string_lossy().into_owned())
            .collect(),
        sessions: here.sessions,
        tasks: here.tasks.into_iter().collect(),
    });
    waiting_agents(app).tell(told.collect());
}

/// What a page of a browser tab says of itself reaches those who read it here.
fn web_pages_of<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> compositions::web_pages::reads::Reads {
    let web_pages = compositions::web_pages::reads::Reads::default();
    let told = web_pages.clone();
    app.manage(app_shell::web_tab::HearsPages(std::sync::Arc::new(
        move |page, state| told.tell(page, state),
    )));
    web_pages
}

fn what_codex_told<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> compositions::codex_plan::reads::Reads {
    let app = app.clone();
    compositions::codex_plan::reads::Reads::of(move |asks| {
        app_shell::plan_use::codex_told(&app, asks)
    })
}

/// The folder the person shows for new projects is kept beside the reads that make one there.
fn new_projects_of<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> git_history::reads::Reads {
    let projects = NewProjects::default();
    app.manage(projects.clone());
    git_history::reads::Reads::beside(projects, app.path().app_data_dir().ok().as_deref())
}

/// The acts that clone or make a project, in a place that a test planted.
#[cfg(all(test, unix))]
fn register_new_projects_in(place: &std::path::Path, catalogue: &mut act_door::CatalogueBuilder) {
    let projects = NewProjects::default();
    assert!(projects.take_place(place));
    git_history::operations::register(
        catalogue,
        &git_history::reads::Reads::beside(projects, None),
    );
}

/// The reads of Git as the app has them, with its switches in a folder that a test planted.
#[cfg(all(test, unix))]
fn register_git_reads_beside(
    app_folder: &std::path::Path,
    catalogue: &mut act_door::CatalogueBuilder,
) {
    let reads = git_history::reads::Reads::beside(NewProjects::default(), Some(app_folder));
    git_history::operations::register(catalogue, &reads);
}

fn what_goes_on_here<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> compositions::ended_sessions::reads::Reads {
    let ended_of = {
        let app = app.clone();
        move |pid| {
            let running = work_status::running::Running::of(&app);
            session_reading::agent_sessions::ended_session(&running, pid)
        }
    };
    compositions::ended_sessions::reads::Reads::of(
        app.state::<started_work::StartedWork>().inner().clone(),
        std::sync::Arc::new(ended_of),
        compositions::ended_sessions::reads::account_it_ran_with,
    )
}

/// What holds the files of a task's folder, takes that away and says why one stays.
const WHAT_CLEARS_A_FOLDER: compositions::task_folders::reads::Needs = {
    use branch_acts::holding;
    use compositions::task_folders::reads::{
        BranchStands, ClearedAway, HeldAs, InTheFolder, Into, NamedPaths, Needs, Room, WhyItStays,
    };

    fn named(mut paths: Vec<String>) -> NamedPaths {
        const NAMED: usize = 3;
        let more = u32::try_from(paths.len().saturating_sub(NAMED)).unwrap_or(u32::MAX);
        paths.truncate(NAMED);
        NamedPaths { paths, more }
    }

    #[cfg(not(windows))]
    fn why(why: work_screen::staying::Stays) -> WhyItStays {
        use work_screen::staying::{Named, Stays};
        let named = |Named { paths, more }| NamedPaths { paths, more };
        match why {
            Stays::Agent => WhyItStays::Agent,
            Stays::Program => WhyItStays::Program,
            Stays::Terminal => WhyItStays::Terminal,
            Stays::Locked => WhyItStays::Locked,
            Stays::Unfinished => WhyItStays::Unfinished,
            Stays::Submodule => WhyItStays::Submodule,
            Stays::HoldsWorktree(paths) => WhyItStays::HoldsWorktree {
                named: named(paths),
            },
            Stays::Secret(paths) => WhyItStays::Secret {
                named: named(paths),
            },
            Stays::TooMuch(paths) => WhyItStays::TooMuch {
                named: named(paths),
            },
            Stays::Filtered(paths) | Stays::Repositories(paths) => WhyItStays::CannotHold {
                named: named(paths),
            },
            Stays::NoWorktree | Stays::Untold => WhyItStays::Untold,
        }
    }

    Needs {
        is_opened: |folder| {
            let chosen = granted_vault::chosen_folders();
            chosen.iter().any(|it| it.starts_with(folder))
        },
        #[cfg(not(windows))]
        ignored_files: |folder| work_screen::staying::ignored_files(folder).map_err(why),
        #[cfg(not(windows))]
        ignored_files_while_used: |folder| {
            work_screen::staying::ignored_files_while_used(folder).map_err(why)
        },
        #[cfg(not(windows))]
        ignored_files_of_moved: |folder| {
            work_screen::staying::ignored_files_of_moved(folder).map_err(why)
        },
        #[cfg(windows)]
        ignored_files: |_| Err(WhyItStays::Untold),
        #[cfg(windows)]
        ignored_files_while_used: |_| Err(WhyItStays::Untold),
        #[cfg(windows)]
        ignored_files_of_moved: |_| Err(WhyItStays::Untold),
        in_the_folder: |folder| match holding::Holdable::read(folder) {
            Ok(holds) => Ok(InTheFolder {
                branch: holds.branch,
                head: holds.head,
                files: holds.files,
                ignored: holds.ignored,
            }),
            Err(why) => Err(match why {
                holding::NotHeld::Files(files) => WhyItStays::CannotHold {
                    named: named(files),
                },
                holding::NotHeld::BeingWritten(files) => WhyItStays::BeingWritten {
                    named: named(files),
                },
                holding::NotHeld::Unfinished => WhyItStays::Unfinished,
                holding::NotHeld::NoBranch => WhyItStays::NoBranch,
                holding::NotHeld::HoldsOthers
                | holding::NotHeld::NotNoted
                | holding::NotHeld::Stopped => WhyItStays::Untold,
            }),
        },
        clear_away: |turn, what, is_noted, may_go| {
            let seen = holding::Holdable {
                branch: what.seen.branch.clone(),
                head: what.seen.head.clone(),
                files: what.seen.files.clone(),
                ignored: what.seen.ignored.clone(),
            };
            let to_clear = holding::ToClear {
                main: what.main,
                folder: what.folder,
                seen: &seen,
                whose: what.whose,
                earlier: what.earlier,
            };
            let is_noted = |held: Option<&holding::Held>| {
                let held = held.map(|held| HeldAs {
                    name: &held.name,
                    changes: held.changes.as_deref(),
                });
                is_noted(held.as_ref())
            };
            match holding::clear_away(turn, &to_clear, &is_noted, may_go) {
                Ok(holding::Removed::Gone) => ClearedAway::Gone,
                Ok(holding::Removed::Left(folder)) => ClearedAway::Left(folder),
                Err(holding::NotHeld::HoldsOthers) => ClearedAway::HoldsOthers,
                Err(holding::NotHeld::NotNoted) => ClearedAway::NotNoted,
                Ok(holding::Removed::NotBegun) | Err(_) => ClearedAway::NotBegun,
            }
        },
        make_room: |turn, back| {
            let known = holding::ToMakeAgain {
                branch: back.branch,
                head: back.head,
                points_at: back.points_at,
            };
            match holding::make_room(turn, back.main, back.folder, &known) {
                holding::Room::Back => Room::Back,
                holding::Room::Free => Room::Free,
                holding::Room::No => Room::No,
            }
        },
        give_back: |turn, folder, tidied, into| {
            let into = match into {
                Into::Standing => holding::Into::Standing,
                Into::New => holding::Into::New,
                Into::HalfMade => holding::Into::HalfMade,
            };
            let (name, commit) = (tidied.name.as_str(), tidied.points_at());
            holding::give_back(turn, folder, name, commit, into) == holding::GivenBack::Whole
        },
        let_go: holding::let_go,
        branch: |main, branch, own| {
            let stands = branch_acts::ending::stands(main, branch, own).map_err(|_| ())?;
            Ok(stands.map(|it| BranchStands {
                at: it.at,
                only_here: it.only_here,
                is_base: it.is_base,
                open_in: it.open_in,
            }))
        },
        on_no_branch: |main, commit| {
            branch_acts::ending::on_no_branch(main, commit).map_err(|_| ())
        },
        was_cut_off: holding::was_cut_off,
        end_branch: branch_acts::ending::end,
        later: |work| {
            actor_kit::blocking::start_blocking(tauri::async_runtime::handle().inner(), work);
        },
    }
};

/// Where files and concepts stand on the map the main window holds.
fn belongings_on_the_map<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> Box<compositions::tickets::reads::FindBelongings> {
    let app = app.clone();
    Box::new(move |map, files, concepts| {
        open_vault::belongings_of_files(&app, MAIN_WINDOW_LABEL, map.into(), files, concepts)
    })
}

fn forget_ticket_ties(app: &tauri::AppHandle, leaving: &vault::launch::Leaving) {
    if let Some(tickets) = app.try_state::<compositions::tickets::reads::Reads>() {
        let left = leaving.code.iter().map(std::path::PathBuf::as_path);
        tickets.forget(std::iter::once(leaving.root).chain(left), leaving.staying);
    }
}

fn clear_ticket_ties(app: &tauri::AppHandle) {
    if let Some(tickets) = app.try_state::<compositions::tickets::reads::Reads>() {
        tickets.forget_all();
    }
}

/// What the tickets ask of the rest of the app.
fn what_tickets_ask_of<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> compositions::tickets::reads::Needs {
    use compositions::tickets::agents::TalkNow;
    use task_changes::TaskId;

    compositions::tickets::reads::Needs {
        is_granted: STARTED_WORK.is_granted,
        is_listed: Box::new({
            let app = app.clone();
            move |folder| {
                let projects = app.state::<app_shell::projects_folder::ProjectsFolder>();
                vault::is_listed(folder, projects.desk().chosen())
            }
        }),
        belongings: belongings_on_the_map(app),
        names: Box::new({
            let app = app.clone();
            move |map| open_vault::concept_names(&app, MAIN_WINDOW_LABEL, map.into())
        }),
        folder_of_map: Box::new({
            let app = app.clone();
            move |map| open_vault::folder_of_map(&app, MAIN_WINDOW_LABEL, map.into())
        }),
        sessions: Box::new({
            let app = app.clone();
            move |top| {
                let running = work_status::running::Running::of(&app);
                agent_sessions::for_tickets::agents_in_worktrees(&running, top)
            }
        }),
        tasks: Box::new({
            let work = app.state::<started_work::StartedWork>().inner().clone();
            move |top| {
                let tasks = work.task_folders(top).map_or_default(|found| found.tasks);
                let there = tasks.into_iter().filter_map(|task| match task.stands {
                    started_work::Standing::At { folder, .. } => {
                        Some((TaskId(task.id.to_string()), folder))
                    }
                    _ => None,
                });
                there.collect()
            }
        }),
        talks: Box::new({
            let talks = talks_of(app).talks;
            move || {
                let now = talks.of_tasks_now().into_iter();
                now.map(|(task, stands, asked_at)| {
                    TalkNow::of(TaskId(task.to_string()), stands, asked_at)
                })
                .collect()
            }
        }),
        holds_secret: WHAT_IS_SECRET.of_the_list,
        environment: STARTED_WORK.environment,
        cache: Box::new({
            let app = app.clone();
            move || app.path().app_cache_dir().ok()
        }),
        later: Box::new(|work| {
            actor_kit::blocking::start_blocking(tauri::async_runtime::handle().inner(), work);
        }),
    }
}

#[cfg(target_os = "macos")]
fn login_opening() -> LoginOpening {
    use app_shell::opens_with_mac::{LoginItem, state};
    match state() {
        Some(LoginItem::On) => LoginOpening::On,
        Some(LoginItem::Off) => LoginOpening::Off,
        Some(LoginItem::TurnedOffInSettings) => LoginOpening::TurnedOffInSettings,
        None => LoginOpening::NotHere,
    }
}

#[cfg(not(target_os = "macos"))]
fn login_opening() -> LoginOpening {
    LoginOpening::NotHere
}

fn needs_of_running<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> work_status::running::NeedsOfRunning {
    let (app, of_tasks, of_projects) = (app.clone(), app.clone(), app.clone());
    work_status::running::NeedsOfRunning {
        task_folders: Arc::new(move || {
            let started = of_tasks.try_state::<started_work::StartedWork>()?;
            work_status::running::folders_of_tasks(&started)
        }),
        open_task_folders: Arc::new(move || {
            let started = app.try_state::<started_work::StartedWork>();
            started.map_or_default(|started| work_status::running::folders_of_open_tasks(&started))
        }),
        in_project_terminals: Arc::new(move || {
            let started = of_projects.try_state::<started_work::StartedWork>();
            started.map_or_default(|started| {
                work_status::running::programs_in_project_terminals(&started)
            })
        }),
        #[cfg(not(windows))]
        turns_of_an_offer: app_shell::act_door::turns_of_an_offer(),
        #[cfg(not(windows))]
        holds_files: HOLDS_FILES,
    }
}

/// How clean-up keeps the ignored files that a worktree alone has.
#[cfg(not(windows))]
const HOLDS_FILES: work_status::running::HoldsFiles = {
    use branch_acts::holding;
    use work_status::running::{FilesHeld, HeldAt, HoldsFiles, IntoFolder};

    HoldsFiles {
        hold: |turn, folder, files| {
            let held = holding::Held::of_ignored(turn, folder, files, "cleanup").ok()?;
            let (name, commit) = (held.name.clone(), held.points_at().to_string());
            Some(FilesHeld {
                at: HeldAt { name, commit },
                is_all_of: Box::new(move |folder| held.is_all_of(folder)),
            })
        },
        give_back: |turn, folder, at, into| {
            let into = match into {
                IntoFolder::Standing => holding::Into::Standing,
                IntoFolder::New => holding::Into::New,
            };
            let given = holding::give_back(turn, folder, &at.name, &at.commit, into);
            given == holding::GivenBack::Whole
        },
        let_go: |turn, folder, at| holding::let_go(turn, folder, &at.name, &at.commit),
    }
};

fn chosen_projects(app: &tauri::AppHandle) -> folder_projects::Desk {
    let folder = app.state::<app_shell::projects_folder::ProjectsFolder>();
    folder.desk().clone()
}

fn projects_folder() -> app_shell::projects_folder::ProjectsFolder {
    app_shell::projects_folder::ProjectsFolder::new(
        folder_projects::Desk::new(folder_projects::Needs {
            home: home::home_folder,
            may_open: vault::may_open_project,
            allow: vault::allow_chosen_projects,
            allow_as_one: vault::allow_as_one,
            open: vault::open_granted,
        }),
        vault::folder_to_look_through,
    )
}

fn operations_before<R: tauri::Runtime>(
    command_list: impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static,
) -> impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static {
    transports::page::handler(register_operations, command_list)
}

fn end_talks_off_the_list(app: &tauri::AppHandle) {
    if let Some(talks) = app.try_state::<compositions::task_asks::reads::Reads>() {
        talks.end_off_the_list();
    }
}

fn end_unseen_runs(app: &tauri::AppHandle) {
    if let Some(talks) = app.try_state::<compositions::task_asks::reads::Reads>() {
        talks.page_is_gone();
    }
}

const MAIN_WINDOW_LABEL: &str = "main";
/// Small on purpose: enough evidence for a bug report, not a history of the machine.
const APP_LOG_MAX_FILE_BYTES: u128 = 5 * 1024 * 1024;
/// Crates whose own log lines carry the full path of each file change they see; a path from a
/// watched vault or worktree never reaches the app log.
const PATH_LOGGING_TARGETS: [&str; 2] = ["notify", "notify_debouncer_full"];

fn app_log_levels(builder: tauri_plugin_log::Builder) -> tauri_plugin_log::Builder {
    let builder = builder.level(log::LevelFilter::Info);
    #[cfg(debug_assertions)]
    let builder = builder.level_for(transports::page::LOG_TARGET, log::LevelFilter::Debug);
    PATH_LOGGING_TARGETS
        .iter()
        .fold(builder, |builder, target| {
            builder.level_for(*target, log::LevelFilter::Off)
        })
}
/// Restoring `FULLSCREEN` adds a Space transition, `VISIBLE` can launch with no
/// window, and `DECORATIONS` never changes here.
#[cfg(desktop)]
const WINDOW_STATE_FLAGS: tauri_plugin_window_state::StateFlags =
    tauri_plugin_window_state::StateFlags::SIZE
        .union(tauri_plugin_window_state::StateFlags::POSITION)
        .union(tauri_plugin_window_state::StateFlags::MAXIMIZED);
pub(crate) const APP_LOCALES: [&str; 4] = ["en", "ko", "ja", "zh"];
const DEFAULT_APP_LOCALE: &str = "en";

/// Set for the app alone by `LSEnvironment` in `Info.plist`: malloc gives freed large blocks back.
const MALLOC_LARGE_CACHE_ENV: &str = "MallocLargeCache";

pub fn embed_worker_requested(args: &[std::ffi::OsString]) -> bool {
    meaning::is_embed_worker(args)
}

/// Serves the built-in model on stdin and stdout; returns the exit code.
pub fn run_embed_worker() -> i32 {
    // Its protocol rides on stdin and stdout, which the app hands it as pipes; a socket a stranger
    // handed instead is pointed away before a reply could make this Atlas-signed process its last user.
    #[cfg(target_os = "macos")]
    machine_calls::macos::inherited::replace_inherited_sockets();
    meaning::run_embed_worker()
}

/// Ends a start of the app that a build for tests left behind (`cargo build --all-targets`): it would
/// say that a key is saved, and lose it on quitting.
fn refuse_a_store_in_memory() {
    let is_in_memory = model_calls::secrets::KEYS_STAND_IN;
    assert!(
        !is_in_memory,
        "this build is for tests and keeps no keys: start the app with `pnpm desktop:dev`"
    );
}

/// The agents in Atlas's terminals.
struct AgentsOfTerminals<'a>(&'a tauri::AppHandle);

/// `None` where Atlas installed no program that one could run on.
struct TerminalsOnHold(Option<AgentsOnHold>);

impl Chats for AgentsOfTerminals<'_> {
    fn hold_for_removal<'a>(
        &'a self,
        runtime_id: &str,
    ) -> Result<Box<dyn HeldChats + 'a>, BusyChat> {
        let app = self.0;
        let app_data = app.path().app_data_dir().ok();
        let installed = app_data.and_then(|data| InstalledByAtlas::find(runtime_id, &data));
        let reads = app.try_state::<compositions::task_asks::reads::Reads>();
        let held = installed.zip(reads).map(|(program, reads)| {
            let terminals = app.state::<terminal_host::Terminals>();
            reads.hold_agents_on(&terminals, &program.command, &program.folders)
        });
        let held = held.transpose().map_err(|folder| BusyChat { folder })?;
        Ok(Box::new(TerminalsOnHold(held)))
    }
}

impl HeldChats for TerminalsOnHold {
    fn has_idle_chats(&self) -> bool {
        self.0.as_ref().is_some_and(AgentsOnHold::has_idle_agents)
    }

    fn end_idle_chats(&mut self) -> Result<(), String> {
        self.0
            .as_mut()
            .map_or(Ok(()), AgentsOnHold::end_idle_agents)
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
pub fn run() {
    #[cfg(target_os = "macos")]
    raise_open_file_limit();
    // Before any line is logged: a socket Atlas was handed would otherwise take its first log line,
    // which makes the kernel name Atlas the socket's last user.
    #[cfg(target_os = "macos")]
    machine_calls::macos::inherited::replace_inherited_sockets();
    install_panic_logger(open_vault::withholds_message);
    refuse_a_store_in_memory();
    vault::launch::refuse_grants_nobody_gave();
    git_calls::refuse_the_git_of_a_test();
    isolation::refuse_the_keychain_of_a_test();
    // Malloc read it as the process started, and git, hooks, npm and agents must not run under it.
    app_shell::system_calls::environment::remove_before_any_thread(MALLOC_LARGE_CACHE_ENV);
    if let Some(path) = std::env::var_os("PATH") {
        app_shell::system_calls::environment::set_before_any_thread(
            "PATH",
            detection::search_path::sanitized_process_path(&path),
        );
    }
    // Before any thread starts: WebKitGTK reads the variable once, and `set_var` races readers.
    #[cfg(target_os = "linux")]
    if app_shell::webkit_graphics::would_paint_a_blank_window() {
        app_shell::system_calls::environment::set_before_any_thread(
            app_shell::webkit_graphics::WEBKIT_DMABUF_ENV,
            "1",
        );
    }
    // Before the first webview, which reads these settings once.
    #[cfg(target_os = "macos")]
    app_shell::system_calls::macos::typed_text::keep_typed_text_as_typed();
    // Before the updater plugin's first check, which builds a client of its own.
    model_calls::http::install_tls_provider();
    let verify_webview = std::env::var_os(WEBVIEW_VERIFY_ENV).is_some();
    let mut context = tauri::generate_context!();
    let isolated_window_count =
        isolate_verify_webview_storage(context.config_mut(), verify_webview);
    // Only once the app has launched is it known whether macOS opened it at login, with no window.
    #[cfg(target_os = "macos")]
    make_no_window(context.config_mut());
    if verify_webview {
        write_verify_line(&format!(
            "[ontology-atlas-webview-storage] mode=incognito windows={isolated_window_count}"
        ));
    }

    let terminals = terminal_host::Terminals::default();
    let sign_ins = terminal_host::SignIns::default();
    let mut builder = tauri::Builder::default();

    // First plugin, as it requires: a second launch focuses the existing window, or two
    // instances would write the same vault.
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }));
        // Right after single-instance, so a second link press routes the existing window.
        builder = builder.plugin(tauri_plugin_deep_link::init());
    }

    #[cfg(target_os = "linux")]
    if app_shell::webkit_graphics::ends_the_app_on_a_view_transition() {
        builder = builder.plugin(app_shell::webkit_graphics::without_view_transitions());
    }

    // Read-only diagnostic, independent of the verifier.
    if map_entry_diagnostic::enabled_from_env() {
        builder = builder.plugin(map_entry_diagnostic::init());
    }

    // Not under the harness: the plugin writes on exit, so a harness resize would overwrite the saved
    // window geometry and make `--min-window-size` results depend on it.
    if !verify_webview {
        builder = builder.plugin(
            tauri_plugin_window_state::Builder::new()
                // See `WINDOW_STATE_FLAGS`.
                .with_state_flags(WINDOW_STATE_FLAGS)
                // The plugin restores after `setup`, so the fit would check the default and let the
                // restored geometry land unchecked; the restore is done explicitly below.
                .skip_initial_state(MAIN_WINDOW_LABEL)
                .build(),
        );
    }

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .menu(app_shell::quit::app_menu)
            .on_menu_event(app_shell::quit::answer_menu);
    }

    #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
    let mut app = open_vault::manage(builder)
        // Outside the vault, at `Info`: what the app did, never vault content, prompts or secrets.
        .plugin(
            app_log_levels(tauri_plugin_log::Builder::new())
                .targets([
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir {
                        file_name: Some("ontology-atlas".to_string()),
                    }),
                    // Not `TargetKind::Stderr`: fern panics on a failed stderr write, and a harness that
                    // exits with a piped stderr makes every later line abort the app.
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Dispatch(
                        tauri_plugin_log::fern::Dispatch::new()
                            .chain(Box::new(QuietStderr) as Box<dyn Write + Send>),
                    )),
                ])
                // Local time, matching crash report names.
                .timezone_strategy(tauri_plugin_log::TimezoneStrategy::UseLocal)
                .max_file_size(APP_LOG_MAX_FILE_BYTES)
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepOne)
                .build(),
        )
        // Updates install only with a valid minisign signature (public key in `tauri.conf.json`).
        // The process plugin exists for the one post-update restart.
        .plugin(
            tauri_plugin_updater::Builder::new()
                .default_version_comparator(|current, remote| {
                    app_shell::update_offer::offers_update(&current, &remote.version)
                })
                .build(),
        )
        .plugin(tauri_plugin_process::init())
        .plugin(app_shell::own_pages::plugin())
        .manage(VaultWatcherState::telling(WatchListeners {
            note_watching: vault_search::launch::note_watching,
            note_changes: vault_search::launch::note_changes,
            tell_held: open_vault::folder_changed,
        }))
        .manage(vault::launch::KeptOfFolders {
            forget_improve_history: harness_improve::runtime::forget,
            forget_workaround_weeks: workarounds::count::forget,
            forget_ticket_ties,
            clear_ticket_ties,
            forget_agent_steps: app_shell::agent_steps_kept::forget,
            delete_search_index: vault_search::launch::delete_index,
            clear_kept_indexes,
            end_talks: end_talks_off_the_list,
            chosen_projects,
        })
        .manage(app_shell::deep_link::WaitingInstallLink::default())
        .manage(app_shell::quit::QuitQuestion::default())
        .manage(CONCEPT_CODE)
        .manage(terminals.clone())
        // One for both, as two questions at once could renew one sign-in and lose it.
        .manage(sign_ins.clone())
        .manage(projects_folder())
        .manage(started_work::StartedWork::new(
            STARTED_WORK,
            terminals,
            agent_accounts::Accounts::of_the_app(),
            sign_ins,
        ))
        .manage(AgentInstallProgressState::default())
        .manage(install::setup::jobs::SetupJobs::default())
        .manage(install::clearing::ChatsOfTheApp(|app| {
            Box::new(AgentsOfTerminals(app))
        }))
        .manage(std::sync::Arc::<KeptDates>::default())
        .manage(source_search::SourceSearches::default())
        .manage(transports::page::PageStreams::default())
        .manage(workarounds::count::CountCache::default())
        .manage(app_shell::closed_window::ClosedWindow::new(
            |app: &tauri::AppHandle| {
                let folders = app.state::<open_vault::HeldFolders>();
                folders.folder_of(MAIN_WINDOW_LABEL).is_some()
            },
        ))
        .manage(workarounds::fix_worktree::FixStarts::default())
        .manage(workarounds::fix_worktree::FixConversations::<tauri::Wry> {
            end_all: |app, fix_id| {
                let talks = app.try_state::<compositions::task_asks::reads::Reads>();
                talks.map_or(Ok(()), |talks| talks.end_of_fix(fix_id))
            },
        })
        .manage(ToolReplies(vault_agent_tools::replies_sent_in))
        .manage::<llm::InstalledFolderSide>(Arc::new(vault_agent_tools::AgentFolder::installed()))
        .manage(workarounds::fix_check::FixVerdicts::default())
        // A reload never runs the stage's cleanup, so arming would outlive the drop area.
        .on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Started {
                library::dropped::disarm_source_drop();
                webview
                    .state::<app_shell::quit::QuitQuestion>()
                    .forget_page();
                app_shell::closed_window::page_loads(webview.app_handle());
                app_shell::web_tab::close_all(webview.app_handle(), webview.label());
                // The terminals run on, and the page that comes next is sent what they drew.
                webview.state::<terminal_host::Terminals>().detach_pages();
                agent_undo::end_the_turns_of_the_page();
                end_unseen_runs(webview.app_handle());
                // A reload forgets its conversations: its requests and agent turns end, and
                // their tool children go with them.
                llm::end_requests_of(Some(webview.label()));
                vault_agent_tools::close_window(Some(webview.label()));
                open_vault::forget_window(webview, webview.label());
                webview
                    .state::<source_search::SourceSearches>()
                    .forget_window(webview.label());
                webview
                    .state::<transports::page::PageStreams>()
                    .forget_page(webview.label());
            }
        })
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            {
                app_shell::closed_window::remembers(app.handle());
                let is_login = app_shell::opens_with_mac::opened_at_login();
                if starts_without_a_window() || is_login {
                    app_shell::closed_window::starts_unopened(app.handle());
                } else {
                    app_shell::closed_window::makes_first_window(app.handle())?;
                }
                if is_login {
                    // Tauri's event loop takes the keyboard as it launches; this gives it back.
                    let _ = app.handle().hide();
                }
            }
            if let Ok(cache) = app.path().app_cache_dir() {
                app.manage(PageIndexes::inside(&cache));
            }
            // Read the grants before any command can run: choose where they persist, and re-grant
            // the app's own vault container plus every vault and code folder a prior launch recorded.
            let app_data = app.path().app_data_dir().ok();
            vault::launch::initialize(app_data.as_deref(), FILE_BROWSER, |folder| {
                find_repo_root(folder).ok().flatten()
            });
            work_status::build_output::watch_from_now_on(app.handle());
            #[cfg(target_os = "macos")]
            app.manage(ActsAlone(cleared_alone));
            if let Some(store) = app_data {
                let accounts = agent_accounts::Accounts::of_the_app();
                accounts.keep_in(&store.join("agent-accounts"));
                #[cfg(target_os = "macos")]
                if let Some(home) = crate::home::home_folder() {
                    accounts.look_in(
                        home,
                        machine_calls::terminal_profiles::terminal_profile_homes,
                    );
                }
                #[cfg(target_os = "macos")]
                {
                    app.manage(work_status::list_choice_in(&store));
                    app.manage(work_status::LoadChoice::inside(&store));
                    app_shell::this_mac::stands_by(app.handle());
                    let asks = app.handle().clone();
                    let work = app.state::<started_work::StartedWork>().inner().clone();
                    let plans = compositions::plans_used::plans(
                        agent_accounts::Accounts::of_the_app(),
                        move || work.hear_usage(),
                        Box::new(move |asked_by, folder| codex_to_ask(&asks, asked_by, folder)),
                    );
                    app_shell::plan_use::stands_by(app.handle(), &store, plans);
                }
                app.state::<app_shell::projects_folder::ProjectsFolder>()
                    .desk()
                    .keep_in(&store);
                let work = app.state::<started_work::StartedWork>();
                work.keep_in(&store.join("started-work"));
                work.keep_settings_in(&store);
                work.keep_rules_in(&store);
                if let Ok(cache) = app.path().app_cache_dir() {
                    let desk = app_shell::agent_steps_kept::keep(
                        app.handle(),
                        agent_steps::Settings {
                            folder: store.join("agent-steps"),
                            indexes: cache.join("agent-steps-indexes"),
                            environment: STARTED_WORK.environment,
                            is_withheld,
                            limits: agent_steps::Limits::default(),
                        },
                    );
                    compositions::agent_changes::watch_from_now_on(
                        &app.state::<started_work::StartedWork>(),
                        &desk,
                    );
                }
                let launched = app_shell::webview_verify::launch_folders();
                let app_data = store.clone();
                let launching = app.handle().clone();
                std::thread::spawn(move || {
                    sweep_kept_indexes(&launching);
                    app_shell::agent_steps_kept::tidy(&launching);
                    vault::launch::finish_removals(launched);
                    #[cfg(target_os = "macos")]
                    isolation::end_copy_at_start(&app_data);
                    ::agent_setup::left_behind::remove_what_an_earlier_atlas_left(&app_data);
                    terminal_host::Terminals::clear_what_a_crash_left();
                    compositions::hand_in_talks::clear_what_a_crash_left();
                    install::setup::commands::delete_replaced_node(&app_data);
                });
                // After the choice whether Atlas may ask for agents is read above.
                tauri::async_runtime::spawn(auto_pull_of(app.handle()).watch());
                harness_improve::runtime::commands::install(app.handle(), store);
            } else {
                log::error!(
                    "the app data folder could not be named; no folder choice is restored or kept"
                );
            }

            app_shell::update_install::grant_in_place_install(
                app.handle(),
                tauri::utils::platform::bundle_type().as_ref(),
            )?;

            #[cfg(target_os = "macos")]
            if !stays_out_of_sight() {
                app.set_activation_policy(tauri::ActivationPolicy::Regular);
                install_native_tray(app)?;
                app.manage(opens_hand_talk(app.handle()));
            }
            features::load(app.handle());
            #[cfg(target_os = "macos")]
            if (!stays_out_of_sight() || app_shell::webview_verify::is_measured_at_rest())
                && let Ok(data_folder) = app.path().app_data_dir()
            {
                app_shell::control_tower::watch_from_now_on(
                    app.handle(),
                    app_shell::control_tower::Sources {
                        settings: work_status::config_homes,
                        may_ask: work_status::may_ask,
                        lists: work_status::every_home,
                        chosen: vault::chosen_folders,
                        worktrees_of: |folder| {
                            let worktrees = worktree_folders(folder).into_iter();
                            worktrees.map(|(folder, _)| folder).collect()
                        },
                        when_switched: work_status::when_switched,
                        when_opened: |app, tell| {
                            app.state::<open_vault::HeldFolders>().when_changed(tell);
                        },
                        is_in_front: window_is_in_front,
                        tells_page: tells_who_waits,
                        data_folder,
                    },
                    asks_of_tasks(app.handle()),
                );
                app_shell::occasions::watch_from_now_on(app.handle(), window_is_in_front);
                app_shell::keeps_awake::watch_from_now_on(app.handle(), |app| {
                    talks_of(app).talks.turns_at_work()
                });
            }

            #[cfg(desktop)]
            {
                let answering = app.handle().clone();
                follow_deep_links(app.handle(), move |url| answer_deep_link(&answering, url));
            }

            // Without the version a log cannot be matched to its build.
            log::info!(
                "ontology atlas {} started",
                app.handle().package_info().version
            );

            if !app_shell::closed_window::is_unopened(app.handle()) {
                show_main_window(app.handle());
            }
            apply_verify_window_size(app.handle());

            // The payload contract asserts this line.
            write_verify_line(&format!(
                "[ontology-atlas-window-verify] state_plugin={}",
                if verify_webview {
                    "disabled"
                } else {
                    "enabled"
                }
            ));
            prepare_main_window(app.handle());

            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL)
                && std::env::var_os(WEBVIEW_VERIFY_ENV).is_some()
            {
                app_shell::webview_verify::spawn_webview_verify(
                    &window,
                    vault::launch::grant_launch_vault_root,
                );
                app_shell::webview_verify::close_if_measured(&window);
            }

            Ok(())
        })
        .invoke_handler(operations_before(tauri::generate_handler![
            runtime::acp_detect_runtimes,
            install::clearing::acp_reset_connection,
            app_shell::open_external_url,
            app_shell::deep_link::take_install_link,
            app_shell::covered_window::window_covered,
            app_shell::quit::quit_words_held,
            app_shell::quit::quit_question_answered,
            app_shell::git_key_place::git_key_pick,
            app_shell::new_project_place::new_project_place_pick,
            app_shell::new_task_place::new_task_place_pick,
            app_shell::new_task_place::new_task_settings_show_file,
            app_shell::opens_with_mac::opens_with_mac_set,
            app_shell::plan_use::plan_use_set_read,
            app_shell::update_offer::update_required_system_version,
            app_shell::update_install::update_install_target,
            app_shell::update_install::update_download_package,
            runtime::acp_node_plan,
            runtime::acp_install_node,
            runtime::acp_install_plan,
            runtime::acp_install_cli,
            runtime::acp_install_progress,
            install::setup::commands::acp_setup_plan,
            install::clearing::acp_setup_remove,
            task_baseline::acp_task_baseline_capture,
            vault::commands::pick_vault_directory,
            app_shell::save_text_file::save_text_file,
            app_shell::concept_code_file::concept_code_file_pick,
            app_shell::terminal::terminal_attach,
            app_shell::terminal::terminal_detach,
            app_shell::terminal::terminal_write,
            app_shell::terminal::terminal_resize,
            app_shell::terminal::terminal_drawn,
            app_shell::terminal::terminal_end,
            app_shell::terminal::terminal_runs_program,
            app_shell::terminal::terminals_list,
            app_shell::web_tab::web_tab_open,
            app_shell::web_tab::web_tab_go,
            app_shell::web_tab::web_tab_step,
            app_shell::web_tab::web_tab_place,
            app_shell::web_tab::web_tab_focus,
            app_shell::web_tab::web_tab_picture,
            app_shell::web_tab::web_tab_close,
            vault::commands::pick_source_directory,
            app_shell::projects_folder::projects_folder_add,
            app_shell::projects_folder::projects_folder_find,
            app_shell::projects_folder::projects_folder_pick,
            app_shell::projects_folder::projects_folder_show_settings,
            app_shell::started_work::started_work_preview,
            app_shell::started_work::started_work_start,
            app_shell::started_work::started_work_list,
            app_shell::started_work::started_work_continue,
            app_shell::started_work::started_work_open_terminal,
            app_shell::started_work::started_work_end,
            app_shell::started_work::started_work_set_aside,
            app_shell::started_work::started_work_put_back,
            app_shell::started_work::started_work_take_off,
            app_shell::started_work::started_work_lost,
            app_shell::started_work::started_work_rename,
            app_shell::agent_accounts::agent_sign_in,
            app_shell::agent_accounts::agent_accounts_list,
            app_shell::agent_accounts::agent_accounts_find,
            app_shell::agent_accounts::agent_accounts_choose_folder,
            app_shell::agent_accounts::agent_accounts_add,
            app_shell::agent_accounts::agent_accounts_rename,
            app_shell::agent_accounts::agent_accounts_accept,
            app_shell::agent_accounts::agent_accounts_open_new_tasks_on,
            app_shell::agent_accounts::agent_accounts_use_in_project,
            app_shell::agent_accounts::agent_accounts_take_off,
            app_shell::agent_accounts::agent_accounts_put_back,
            app_shell::agent_accounts::agent_accounts_repick,
            app_shell::agent_accounts::agent_accounts_show_folder,
            app_shell::agent_accounts::started_work_repick_account,
            agent_files::scan_agent_files,
            agent_files::read_harness_experiments,
            agent_files::read_harness_experiment_text,
            code_reader::read_code_window,
            code_reader::code_file_stamp,
            harness_improve::runtime::commands::harness_improve_state,
            harness_improve::runtime::commands::harness_improve_notice_shown,
            harness_improve::runtime::commands::harness_improve_check_now,
            harness_improve::runtime::commands::harness_improve_keep,
            harness_improve::runtime::commands::harness_improve_undo,
            harness_improve::runtime::commands::harness_improve_dismiss,
            harness_improve::runtime::commands::harness_improve_restore,
            harness_improve::runtime::commands::harness_improve_choose_memory_folder,
            harness_improve::runtime::commands::harness_improve_settings,
            harness_improve::runtime::commands::harness_improve_set_enabled,
            harness_improve::runtime::commands::harness_improve_set_interval,
            harness_improve::runtime::commands::harness_improve_set_retention,
            harness_improve::runtime::commands::harness_improve_delete_history,
            harness_conflicts::harness_conflicts_read,
            workarounds::commands::workarounds_read,
            workarounds::commands::workarounds_fix_start,
            workarounds::commands::workarounds_fix_list,
            workarounds::commands::workarounds_fix_check_prepare,
            workarounds::commands::workarounds_fix_judge,
            workarounds::commands::workarounds_map_folder_brief,
            harness_scopes::read_harness_scopes,
            harness_scopes::pick_harness_scope_file,
            project_source::inspect_project_source,
            project_source::screen::read_project_source_bindings,
            project_source::screen::read_project_source,
            project_source::screen::propose_project_source,
            project_source::screen::measure_project_source,
            project_source::continuity::inspect_project_source_continuity,
            vault::commands::list_vault_directory,
            vault_search::commands::vault_index_status,
            vault_search::commands::vault_index_sync,
            vault_search::commands::vault_index_search,
            vault_search::commands::vault_index_clear,
            vault::commands::vault_index_forget,
            vault::commands::last_place_read,
            vault::commands::last_place_write,
            vault_search::commands::vault_vectors_probe,
            vault_search::commands::vault_vectors_status,
            vault_search::commands::vault_vectors_prepare,
            vault_search::commands::vault_vectors_stop,
            vault_search::commands::vault_vectors_warm,
            vault_search::commands::vault_vectors_search,
            vault_search::commands::vault_vectors_delete,
            vault_search::commands::vault_vectors_delete_model,
            vault_search::commands::vault_vectors_reveal_model,
            vault::commands::read_vault_text_file,
            vault::commands::read_vault_binary_file,
            source_search::search_source_units,
            source_search::close_source_search,
            source_text::read_source_units,
            source_text::read_source_passage,
            open_vault::commands::recorded_unknowns,
            open_vault::commands::recorded_unknown_counts,
            open_vault::commands::recorded_unknowns_in_texts,
            open_vault::commands::for_you_rows,
            open_vault::commands::for_you_row_count,
            open_vault::commands::document_answers,
            open_vault::commands::read_map_analysis_record,
            open_vault::commands::widest_mapped_share,
            organization::organization_overview,
            organization::organization_meeting_brief,
            organization::organization_chart,
            organization::organization_report,
            organization::organization_deliverables,
            organization::map::organization_map,
            organization::map::organization_map_ways,
            organization::map::organization_map_find,
            organization::measures::organization_measures,
            organization::flow::organization_flow,
            organization::today::organization_today,
            organization::today::organization_certainty,
            automations::commands::list_automations,
            automations::commands::ready_made_automations,
            automations::commands::add_ready_made_automation,
            automations::map_check::run_map_check,
            automations::map_check::stop_map_check,
            automations::map_check::map_check_may_start,
            organization::organization_judge_write,
            organization::organization_rule,
            organization::organization_ask_rule_out,
            organization::organization_rule_out,
            organization::organization_restore,
            organization::organization_log_read,
            organization::hand::organization_add_document,
            organization::hand::organization_relation_choices,
            organization::hand::organization_add_relation,
            organization::hand::organization_add_reading,
            organization::hand::organization_set_target,
            organization::hand::organization_undo_hand_write,
            organization::jobs::organization_keep_job_answer,
            vault::commands::write_vault_text_file,
            vault_agent_tools::vault_agent_apply_held,
            vault_agent_tools::vault_agent_tools_close,
            agent_undo::agent_undo_begin_turn,
            agent_undo::agent_undo_tracks,
            agent_undo::agent_undo_close_group,
            agent_undo::agent_undo_end_turn,
            agent_undo::agent_undo_changes,
            agent_undo::agent_undo_undo,
            vault::commands::write_library_collections,
            vault::commands::vault_connectors_change,
            vault::commands::create_vault_text_file,
            open_vault::commands::vault_edit_frontmatter,
            open_vault::commands::vault_edit_body,
            open_vault::commands::vault_edit_new_file,
            open_vault::commands::vault_edit_rename,
            open_vault::commands::vault_edit_slug,
            open_vault::commands::vault_edit_check_text,
            open_vault::commands::vault_edit_text,
            open_vault::commands::vault_edit_moved_text,
            open_vault::commands::vault_edit_description,
            open_vault::commands::vault_edit_evidence_mark,
            open_vault::commands::vault_edit_patch_preview,
            vault::commands::read_note_texts,
            analysis_archive::append_analysis_record,
            meaning_transition_archive::observe_meaning_transition_root,
            meaning_transition_archive::append::append_meaning_transition_bundle,
            meaning_transition_archive::read::read_meaning_transition_record_text,
            meaning_transition_archive::read::read_meaning_transition_artifact_text,
            meaning_transition_archive::record::meaning_transition_prepare,
            meaning_transition_archive::record::meaning_transition_verify,
            meaning_transition_archive::record::meaning_transition_parse,
            vault::commands::remove_vault_entry,
            vault::commands::ensure_vault_directory,
            vault::commands::vault_path_exists,
            vault::commands::open_vault_in_finder,
            app_shell::app_log::reveal_app_log_dir,
            vault::commands::ensure_default_vault_parent_dir,
            library::file_hashing::hash_vault_files,
            library::page_write_judgement::wiki_judge_page_write,
            library::round_texts::read_round_texts,
            library::source_picker::pick_source_files,
            library::note_vault::pick_note_vault,
            library::note_vault::scan_note_vault,
            library::note_vault::stop_note_vault_scan,
            library::source_import::import_source_files,
            library::source_import::import_offered_sources,
            library::running_imports::stop_source_import,
            library::import_undo::undo_source_import,
            library::source_discovery::discover_source_candidates,
            library::reveal::reveal_vault_file,
            library::reveal::reveal_sources_folder,
            library::dropped::arm_source_drop,
            vault::commands::start_vault_watch,
            open_vault::commands::vault_history_stamp,
            open_vault::commands::read_listed_folder,
            open_vault::commands::read_picked_folder,
            open_vault::commands::read_project_outline,
            vault_agent_tools::code_reach::read_code_reach,
            open_vault::commands::open_vault_start,
            open_vault::commands::open_vault_resync,
            open_vault::commands::open_vault_check,
            open_vault::commands::open_vault_part_taken,
            open_vault::commands::open_vault_layout,
            open_vault::commands::open_vault_search,
            open_vault::commands::open_vault_name_filter,
            open_vault::commands::open_vault_similar_title,
            open_vault::commands::open_vault_rank_projects,
            open_vault::commands::open_vault_rank_documents,
            open_vault::commands::open_vault_question_desk,
            open_vault::commands::open_vault_reach,
            open_vault::commands::open_vault_health,
            open_vault::commands::open_vault_changes,
            open_vault::commands::open_vault_validation,
            open_vault::commands::open_vault_line_cite,
            open_vault::commands::open_vault_library,
            open_vault::commands::open_vault_evidence_states,
            open_vault::commands::open_vault_doc_dates,
            open_vault::commands::open_vault_tree_facts,
            app_shell::app_log::log_webview_error,
            llm::commands::secret_set,
            llm::commands::secret_status,
            llm::commands::secret_clear,
            jev::jev_secret_set,
            jev::jev_secret_status,
            jev::jev_secret_clear,
            jev::jev_judge,
            llm::commands::secret_verify,
            git_history::commands::source_model_verify,
            git_history::commands::source_model_capacity,
            git_history::commands::source_briefing_chat,
            llm::commands::agent_turn,
            llm::commands::agent_turn_gate,
            llm::commands::compile_turn,
            llm::commands::llm_chat_prepare,
            llm::commands::llm_chat_cancel,
            git_history::commands::git_status,
            git_history::commands::git_enclosing_repository,
            git_history::commands::git_init_project,
            git_history::commands::git_probe,
            git_history::commands::git_init,
            git_review::commands::git_set_remote,
            git_review::commands::git_push_only,
            git_history::commands::git_history,
            git_history::commands::git_change_briefing,
            git_history::commands::git_change_briefing_patch,
            git_history::commands::git_source_briefing,
            git_history::commands::git_source_briefing_patch,
            git_history::commands::git_change_release_span,
            git_history::commands::git_source_release_span,
            git_history::commands::git_change_releases,
            git_history::commands::git_source_releases,
            git_history::commands::git_change_release_walk,
            git_history::commands::git_source_release_walk,
            git_history::commands::git_briefing_repositories,
            git_history::commands::git_briefing_public_repositories,
            git_history::commands::git_briefing_public_inventory,
            git_history::commands::git_briefing_pull_descriptions,
            git_history::commands::git_briefing_saved_pull_descriptions,
            git_history::commands::git_briefing_clear_saved_pulls,
            document_recheck::commands::summary_freshness,
            document_recheck::commands::git_recheck_state,
            document_recheck::commands::git_recheck_diffs,
            document_recheck::commands::git_recheck_marks_hold,
            document_recheck::commands::git_uncommitted_paths,
            document_recheck::commands::git_recheck_commit,
            document_recheck::commands::git_recheck_recover,
            document_recheck::commands::git_recheck_undo,
            document_recheck::commands::git_recheck_causes,
            git_history::commands::git_diff,
            git_history::commands::git_commit_diff,
            git_review::commands::git_repository_changes,
            git_review::commands::git_file_lines,
            git_review::commands::git_changed_file_count,
            git_review::commands::git_commit_chosen,
            git_review::commands::git_commit_stop,
            git_review::commands::git_open_in_editor,
            git_review::commands::git_held_texts,
            git_review::commands::git_held_text,
            git_review::commands::git_put_back,
            git_review::commands::git_discard_ask,
            git_review::commands::git_discard,
            git_review::commands::git_show_trashed,
            stopped_merge::commands::git_stopped,
            stopped_merge::commands::git_conflict_lines,
            stopped_merge::commands::git_conflict_image,
            stopped_merge::commands::git_conflict_settle,
            stopped_merge::commands::git_merge_finish,
            stopped_merge::commands::git_merge_abort_ask,
            stopped_merge::commands::git_merge_abort,
            git_history::commands::git_incoming,
            git_accounts::commands::git_identity,
            git_accounts::commands::git_identity_set,
            git_accounts::commands::git_identity_undo,
            git_history::commands::git_repository_history,
            git_history::commands::git_repository_commit,
            git_review::commands::git_pull,
            git_review::commands::git_fetch,
            git_review::commands::git_fetch_code_folder,
            git_review::commands::git_restore_file,
            git_review::commands::git_document_diff,
            agent_setup::mcp_bundled_server,
            connectors::discover_mcp_connectors,
            connectors::runtimes::resolve_connector_runtimes,
            connectors::secrets::connector_secret_set,
            connectors::secrets::connector_secret_status,
            connectors::secrets::connector_secret_delete,
            work_status::git_agents_here,
            work_status::work_status_set_agent_sessions_read,
            work_status::work_status_set_session_names,
            work_status::work_status_set_steps_read,
            work_status::work_status_pause_file_pulse,
            work_status::work_status_set_file_pulse,
            work_status::work_status_set_load,
            app_shell::act_door::acts_cut_off_dismiss,
        ]))
        .build(context)
        .expect("error while building ontology-atlas desktop app");
    // Before the event loop opens the window, whose page may ask at once.
    app.manage(app_shell::act_door::of(app.handle()));
    app.manage(needs_of_running(app.handle()));
    talks_of(app.handle());
    app_shell::act_door::take_the_log(&app.state::<act_door::Door>());
    // Before the event loop starts: macOS activates the app at launch, before `setup` runs, and an
    // app that is prohibited from activating gets neither the focus nor a Dock icon.
    #[cfg(target_os = "macos")]
    if stays_out_of_sight() {
        app.set_activation_policy(tauri::ActivationPolicy::Prohibited);
    }
    app.run(|app_handle, event| {
        let stays = app_shell::closed_window::stays(app_handle);
        let door = app_handle.state::<act_door::Door>();
        let cut_short = shut_down(shutdown_for(&event, stays), &door, || {
            // First, so that a delete under way ends before its next file and not with the drain's limit.
            work_status::build_output::stop_on_exit(app_handle);
            llm::end_requests_of(None);
            vault_agent_tools::close_window(None);
            vault_search::launch::stop_all_on_exit();
            automations::map_check::stop_all_on_exit();
            // Before the terminals: a start that is cut short clears what it made.
            app_handle.state::<started_work::StartedWork>().stop();
            app_shell::terminal::end_all(&app_handle.state::<terminal_host::Terminals>());
            if let Some(setups) = app_handle.try_state::<install::setup::jobs::SetupJobs>() {
                setups.stop_all();
            }
            // After the agents, so the last scan sees what they left.
            agent_undo::end_open_turns_on_exit();
        });
        cut_short.log();
        on_run_event(app_handle, event);
    });
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Shutdown {
    None,
    /// Adapters and their children must not outlive the window.
    StopAgents,
    /// Every exit path reaches `Exit`, including the Dock's Quit and a log out, which skip
    /// `ExitRequested` and cannot be prevented, so a save already running finishes its rename here.
    StopAgentsAndFinishWork,
}

/// Whether this is only the last window going, which nobody asked the app to end for.
const fn is_only_the_window(event: &RunEvent) -> bool {
    matches!(event, RunEvent::ExitRequested { code: None, .. })
}

/// `stays` says that closing the window leaves the app running.
fn shutdown_for(event: &RunEvent, stays: bool) -> Shutdown {
    match event {
        _ if stays && is_only_the_window(event) => Shutdown::None,
        RunEvent::ExitRequested { .. } => Shutdown::StopAgents,
        RunEvent::Exit => Shutdown::StopAgentsAndFinishWork,
        _ => Shutdown::None,
    }
}

impl From<&compositions::work_changes::operations::AskedMap> for open_vault::HeldMap {
    fn from(map: &compositions::work_changes::operations::AskedMap) -> Self {
        Self {
            open_id: map.open_id,
            revision: map.revision,
            look: map.look,
        }
    }
}

/// Which text of a started task's files is not shown: the Git screens' own rule, asked of the commits
/// and the disk together.
pub(crate) const WHAT_IS_SECRET: changed_file::SecretRules<'static> = changed_file::SecretRules {
    of_the_list: &harness_conflicts::holds_secrets,
    of_name: &|name| PrivateName::of(name).map(withheld_for),
    of_origin: &|changed| {
        let text = TextOfTask {
            worktree: changed.folder,
            since: changed.since,
            names: changed.names,
            text: changed.text,
            filters_off: changed.filters_off,
        };
        match text.came_from_secret() {
            Some(true) => Some(Withheld::FromSecret),
            Some(false) => None,
            None => Some(Withheld::UnknownOrigin),
        }
    },
};

/// By its name alone, for a file that is read before Git knows of it.
fn is_withheld(name: &str) -> bool {
    (WHAT_IS_SECRET.of_name)(name).is_some() || (WHAT_IS_SECRET.of_the_list)(name)
}

fn withheld_for(name: PrivateName) -> Withheld {
    match name {
        PrivateName::Secret => Withheld::SecretName,
        PrivateName::LoginFile => Withheld::LoginFile,
        PrivateName::Unclear => Withheld::UnclearName,
    }
}

/// What a start of work asks the app.
const STARTED_WORK: started_work::Settings = started_work::Settings {
    program: &agent_programs::ClaudeCode,
    others: &[&agent_programs::Codex],
    other_agents: &agent_programs::PLAIN_AGENTS,
    is_granted: |folder| vault::GrantedSource::named(&folder.to_string_lossy()).is_ok(),
    environment: environment_before_hardening,
    base_line: |read| {
        let found = base_line(&|args| read(args))?;
        Some(started_work::BaseLine {
            branch: found.branch,
            reference: found.reference,
        })
    },
    have_begun: work_status::begun_among,
    holds_conversation: work_status::holds_conversation,
    own_status_line: harness_scopes::own_status_line,
    denied_reads: harness_scopes::denied_reads,
};

const CONCEPT_CODE: app_shell::concept_code_file::ConceptCode =
    app_shell::concept_code_file::ConceptCode {
        folder: |webview, at, slug| {
            Box::pin(async move {
                let folders = webview.state::<open_vault::HeldFolders>();
                let at = open_vault::OpenVaultIdentity {
                    open_id: at.open_id,
                    revision: at.revision,
                };
                open_vault::concept_code_folder(&folders, webview.label(), at, slug).await
            })
        },
        path_in: code_reader::linked_file::path_in,
        can_be_committed,
    };

fn shut_down(step: Shutdown, door: &act_door::Door, stop_agents: impl FnOnce()) -> CutShort {
    if step == Shutdown::None {
        return CutShort::NOTHING;
    }
    // Nothing turns back from here, and stopping the agents takes its time: no act begins meanwhile.
    door.close();
    stop_agents();
    if step == Shutdown::StopAgentsAndFinishWork {
        finish_work(door, actor_kit::blocking::EXIT_DRAIN_LIMIT, end_runs())
    } else {
        CutShort::NOTHING
    }
}

/// Fits a window that was just made to its display, before it is shown.
pub(crate) fn prepare_main_window(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    let is_measured = std::env::var_os(WEBVIEW_VERIFY_ENV).is_some();
    // Its presence separates a restored window from the config default.
    let saved = if is_measured {
        None
    } else {
        read_saved_window_state(app)
    };
    let source = match (is_measured, saved.is_some()) {
        (true, _) => GEOMETRY_SOURCE_HARNESS,
        (false, true) => GEOMETRY_SOURCE_RESTORED,
        (false, false) => GEOMETRY_SOURCE_DEFAULT,
    };
    fit_main_window_to_display(&window, saved, source);
    place_main_window_buttons(app);

    #[cfg(target_os = "macos")]
    {
        let diagnostic_default_pacing = map_entry_diagnostic::default_pacing_from_env();
        map_entry_diagnostic::write_pacing_metadata(diagnostic_default_pacing);
        if !diagnostic_default_pacing {
            disable_webview_frame_rate_cap(&window);
        }
    }
}

fn on_run_event(app_handle: &tauri::AppHandle, event: RunEvent) {
    match event {
        RunEvent::ExitRequested { ref api, .. }
            if app_shell::closed_window::stays(app_handle) && is_only_the_window(&event) =>
        {
            api.prevent_exit();
        }
        RunEvent::Ready if !app_shell::closed_window::is_unopened(app_handle) => {
            show_main_window(app_handle);
            apply_verify_window_size(app_handle);
            place_main_window_buttons(app_handle);
            schedule_show_main_window(app_handle.clone());
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            show_main_window(app_handle);
            apply_verify_window_size(app_handle);
            place_main_window_buttons(app_handle);
            schedule_show_main_window(app_handle.clone());
        }
        RunEvent::WindowEvent {
            label,
            event:
                tauri::WindowEvent::Resized(_)
                | tauri::WindowEvent::ScaleFactorChanged { .. }
                | tauri::WindowEvent::Focused(_)
                | tauri::WindowEvent::ThemeChanged(_),
            ..
        } if label == MAIN_WINDOW_LABEL => place_main_window_buttons(app_handle),
        // Closing the one window ends the app, or gives its page back.
        RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::CloseRequested { api, .. },
            ..
        } if label == MAIN_WINDOW_LABEL => {
            let stands = if app_shell::closed_window::stays(app_handle) {
                app_shell::closed_window::hides(app_handle)
            } else {
                !app_shell::quit::may_end_now(app_handle)
            };
            if stands {
                api.prevent_close();
            }
        }
        RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::Destroyed,
            ..
        } => {
            app_shell::web_tab::close_all(app_handle, &label);
            llm::end_requests_of(Some(&label));
            vault_agent_tools::close_window(Some(&label));
            open_vault::forget_window(app_handle, &label);
            app_handle
                .state::<source_search::SourceSearches>()
                .forget_window(&label);
            app_handle
                .state::<transports::page::PageStreams>()
                .forget_page(&label);
            end_unseen_runs(app_handle);
            if app_shell::closed_window::stays(app_handle) && label == MAIN_WINDOW_LABEL {
                app_handle
                    .state::<app_shell::quit::QuitQuestion>()
                    .forget_page();
                app_shell::closed_window::page_went(app_handle);
            }
        }
        RunEvent::WindowEvent {
            event: tauri::WindowEvent::DragDrop(drop),
            ..
        } => library::dropped::answer_drag_drop(app_handle, &drop),
        _ => {}
    }
}

#[cfg(test)]
mod log_tests {
    use super::PATH_LOGGING_TARGETS;

    /// `notify` traces every notice's full path, and the debouncer every event; both are named
    /// by the crate the watchers use, so a rename or a new watcher crate must be named here too.
    #[test]
    fn the_watcher_crates_never_reach_the_app_log() {
        let watcher = std::any::type_name::<notify_debouncer_full::notify::RecommendedWatcher>();
        let debouncer = std::any::type_name::<notify_debouncer_full::NoCache>();
        for type_path in [watcher, debouncer] {
            let crate_name = type_path.split("::").next().unwrap_or_default();
            assert!(
                PATH_LOGGING_TARGETS.contains(&crate_name),
                "{crate_name} logs paths and is not silenced"
            );
        }
    }
}

#[cfg(test)]
mod shutdown_tests {
    use super::{CutShort, Shutdown, shut_down, shutdown_for};
    use act_door::Door;
    use tauri::RunEvent;

    #[test]
    fn exit_stops_agents_and_waits_for_running_work() {
        assert_eq!(
            shutdown_for(&RunEvent::Exit, true),
            Shutdown::StopAgentsAndFinishWork
        );
        assert_eq!(shutdown_for(&RunEvent::Ready, false), Shutdown::None);
        let mut stopped = false;
        assert!(!actor_kit::blocking::is_closing());
        assert_eq!(
            shut_down(
                shutdown_for(&RunEvent::Exit, true),
                &Door::default(),
                || {
                    stopped = true;
                }
            ),
            CutShort::NOTHING
        );
        assert!(stopped);
        assert!(
            actor_kit::blocking::is_closing(),
            "exit returned without waiting for running file or keychain work"
        );
    }

    /// An `ExitRequested` cannot be made in a test, so what it is told apart by stands in the code.
    #[test]
    fn an_exit_ends_the_app_whether_or_not_it_outlives_its_window() {
        for stays in [true, false] {
            assert_eq!(
                shutdown_for(&RunEvent::Exit, stays),
                Shutdown::StopAgentsAndFinishWork
            );
        }
    }

    #[test]
    fn a_non_exit_event_leaves_work_running() {
        let mut stopped = false;
        assert_eq!(
            shut_down(
                shutdown_for(&RunEvent::Ready, false),
                &Door::default(),
                || {
                    stopped = true;
                }
            ),
            CutShort::NOTHING
        );
        assert!(!stopped);
        assert!(!actor_kit::blocking::is_closing());
    }

    /// The door is closed before this closure and drained after it. The tests of build output prove what
    /// this does to a delete under way.
    #[test]
    fn a_quit_cuts_a_clear_before_it_ends_anything_else() {
        let (code, _) = include_str!("lib.rs")
            .split_once("mod shutdown_tests {")
            .expect("the shutdown tests follow the code they pin");
        let lines = code.lines().map(str::trim);
        let code: String = lines.filter(|line| !line.starts_with("//")).collect();
        let first = [
            "shutdown_for(&event, stays), &door, || {",
            "work_status::build_output::stop_on_exit(app_handle);",
        ];
        assert!(
            code.contains(&first.concat()),
            "a quit leaves a clear running"
        );
    }

    /// The two commands that install need the running app, so their hold on a quit is pinned in
    /// the code; `blocking`'s own test proves what the hold does.
    #[test]
    fn a_quit_waits_for_the_clean_up_of_every_install() {
        let runtime = include_str!("../crates/agent-setup/src/runtime.rs");
        for name in ["acp_install_node", "acp_install_cli"] {
            let (_, body) = runtime
                .split_once(&format!("fn {name}("))
                .expect("the command is in this file");
            let body = body.split("#[tauri::command").next().unwrap_or(body);
            assert!(
                body.contains("blocking::in_place_to_the_end("),
                "quitting cuts {name} off before it takes away what it added"
            );
        }
    }

    /// The person who is asked and stays has quit nothing: the question comes before the window
    /// closes and before `exit`, and from `ExitRequested` on, where agents and installs end for
    /// good, nothing in the app turns back.
    #[test]
    fn what_ends_for_good_at_a_quit_waits_for_an_exit_nothing_cancels() {
        let (code, _) = include_str!("lib.rs")
            .split_once("mod shutdown_tests {")
            .expect("the shutdown tests follow the code they pin");
        // But for the one event that is no quit, which `shutdown_for` lets pass.
        assert_eq!(code.matches("prevent_exit").count(), 1);
        let only = "RunEvent::ExitRequested{refapi,..}ifapp_shell::closed_window::stays(app_handle)&&is_only_the_window(&event)=>{api.prevent_exit();}";
        let code: String = code.split_whitespace().collect();
        assert!(code.contains(only));
        assert_eq!(code.matches("setups.stop_all()").count(), 1);
    }

    /// `run` needs a live event loop, so its call is pinned in the code above this module only;
    /// the whole file would also match this test's own text.
    #[test]
    fn the_event_loop_routes_every_event_through_the_shutdown_path() {
        let file = include_str!("lib.rs");
        let (code, _) = file
            .split_once("mod shutdown_tests {")
            .expect("the shutdown tests follow the code they pin");
        let code: String = code.split_whitespace().collect();
        let the_apps_door = ".run(|app_handle,event|{letstays=app_shell::closed_window::stays(app_handle);letdoor=app_handle.state::<act_door::Door>();letcut_short=";
        let call = ["shut_down(", "shutdown_for(&event,stays),&door,"].concat();
        assert!(
            code.contains(&[the_apps_door, &call].concat()),
            "the event loop no longer hands each event to the shutdown step"
        );
        let step = ["automations::map_check::", "stop_all_on_exit();"].concat();
        assert!(
            code.contains(&step),
            "quitting no longer ends the Git of a map check"
        );
        let step = ["agent_undo::", "end_open_turns_on_exit();"].concat();
        assert!(
            code.contains(&step),
            "quitting during an agent's turn loses the undo of its last writes"
        );
        let step = ["app_shell::terminal::", "end_all(&app_handle"].concat();
        assert!(
            code.contains(&step),
            "quitting leaves the programs of a terminal running"
        );
        let step = ["state::<started_work::", "StartedWork>().stop();"].concat();
        assert!(
            code.contains(&step),
            "quitting while a folder is made leaves its half behind"
        );
    }
}

#[cfg(test)]
mod startup_tests {
    /// The code above the tests, without its spaces.
    fn shipped_code() -> String {
        let (code, _) = include_str!("lib.rs")
            .split_once("mod log_tests {")
            .expect("the tests follow the code they pin");
        code.split_whitespace().collect()
    }

    /// `run` needs a live event loop, so its first step is pinned in the code above the tests:
    /// the open-file limit rises before any file or FSEvents stream opens. `open_file_limit`'s
    /// own test proves what the raise does.
    #[test]
    fn the_app_raises_the_open_file_limit_before_anything_else() {
        let first = [
            "pubfnrun(){",
            "#[cfg(target_os=\"macos\")]",
            "raise_open_file_limit();",
        ];
        assert!(
            shipped_code().contains(&first.concat()),
            "`run` no longer raises the open-file limit first"
        );
    }

    /// A hook wired to nothing still compiles and fails no other test, while a history is kept
    /// after it was forgotten or an agent writes on in a discarded fix.
    #[test]
    fn each_hook_the_root_passes_down_is_wired_to_the_function_that_does_it() {
        let code = shipped_code();
        let hooks = [
            "VaultWatcherState::telling(WatchListeners{\
             note_watching:vault_search::launch::note_watching,\
             note_changes:vault_search::launch::note_changes,\
             tell_held:open_vault::folder_changed,}))",
            "vault::launch::KeptOfFolders{forget_improve_history:harness_improve::runtime::forget,\
             forget_workaround_weeks:workarounds::count::forget,\
             forget_ticket_ties,clear_ticket_ties,\
             forget_agent_steps:app_shell::agent_steps_kept::forget,\
             delete_search_index:vault_search::launch::delete_index,\
             clear_kept_indexes,end_talks:end_talks_off_the_list,chosen_projects,})",
            "tickets.forget(std::iter::once(leaving.root).chain(left),leaving.staying);",
            "app.manage(tickets.clone());",
            "tickets.forget_all();",
            "letOk(cache)=app.path().app_cache_dir(){app.manage(PageIndexes::inside(&cache));}",
            "workarounds::fix_worktree::FixConversations::<tauri::Wry>{\
             end_all:|app,fix_id|{\
             lettalks=app.try_state::<compositions::task_asks::reads::Reads>();\
             talks.map_or(Ok(()),|talks|talks.end_of_fix(fix_id))},})",
            "|folder|{find_repo_root(folder).ok().flatten()});",
            "FileBrowser{open:app_shell::open_folder_in_finder,select:app_shell::select_in_finder,\
             open_as_text:app_shell::open_in_editor::open_as_text,};",
            "FileBrowser{open:app_shell::reveal_in_file_manager,select:app_shell::reveal_in_file_manager,\
             open_as_text:app_shell::open_in_editor::open_as_text,};",
            "manage(ToolReplies(vault_agent_tools::replies_sent_in))",
            "letlaunched=app_shell::webview_verify::launch_folders();",
            "std::thread::spawn(move||{sweep_kept_indexes(&launching);\
             app_shell::agent_steps_kept::tidy(&launching);\
             vault::launch::finish_removals(launched);",
        ];
        let unwired: Vec<_> = hooks.iter().filter(|hook| !code.contains(**hook)).collect();
        assert!(unwired.is_empty(), "wired to something else: {unwired:#?}");
    }

    /// What the handler list names of the scan.
    #[test]
    fn the_harness_scan_is_registered() {
        let source = include_str!("lib.rs");
        let handler = source
            .split("tauri::generate_handler![")
            .nth(1)
            .and_then(|rest| rest.split("])").next())
            .expect("Tauri invoke handler");
        assert!(handler.contains("agent_files::scan_agent_files"));
        assert!(!handler.contains("harness_source::"));
    }

    #[test]
    fn inspect_project_source_is_registered_with_the_tauri_invoke_handler() {
        let source = include_str!("lib.rs");
        let handler = source
            .split("tauri::generate_handler![")
            .nth(1)
            .and_then(|rest| rest.split("])").next())
            .expect("Tauri invoke handler");

        assert!(handler.contains("project_source::inspect_project_source,"));
    }

    /// The plugin's reveal is called as a plain function, so this shows the Windows shell call
    /// itself succeeds, by the file manager the root names. It opens a real Explorer window, so it runs
    /// only on CI runners.
    #[cfg(windows)]
    #[test]
    fn reveal_selects_a_real_vault_file_through_the_windows_shell_on_ci() {
        if std::env::var_os("CI").is_none() {
            return;
        }
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join("atlas-reveal-real");
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join("docs\\note.md"), "note").unwrap();
        let vault = root.to_string_lossy().to_string();
        crate::vault::launch::initialize(None, crate::FILE_BROWSER, |_| None);
        let shown = crate::library::reveal::reveal_vault_file(vault, "docs\\note.md".into());
        tauri::async_runtime::block_on(shown).unwrap();
    }
}

/// The root alone names a command, so a quit in the middle of a commit is told here.
#[cfg(test)]
#[cfg(unix)]
mod quit_tests {
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::path::Path;
    use std::process::Command;
    use std::task::{Context, Poll, Waker};
    use std::time::{Duration, Instant};

    use serde_json::json;
    use tauri::async_runtime::block_on;

    use super::*;

    const HUNG: Duration = Duration::from_secs(25);

    fn git(folder: &Path, args: &[&str]) -> String {
        let out = Command::new("git").args(args).current_dir(folder).output();
        String::from_utf8(out.unwrap().stdout)
            .unwrap()
            .trim()
            .into()
    }

    /// The limit of a quit is over while the hook still runs.
    #[test]
    fn a_quit_ends_the_commit_it_cannot_wait_for_and_leaves_the_repository_as_it_was() {
        let folder = crate::test_folder::TestFolder::new("quit-ends-a-commit");
        test_git_settings::repository(&folder, &test_git_settings::TESTER);
        fs::write(folder.join("one.md"), "one\n").unwrap();
        git(&folder, &["add", "one.md"]);
        git(&folder, &["commit", "-qm", "one"]);
        fs::write(folder.join("one.md"), "mine\n").unwrap();
        let hooks = folder.join(".git/test-hooks");
        fs::create_dir_all(&hooks).unwrap();
        let body = "echo $$ > .git/hook-pid.new; mv .git/hook-pid.new .git/hook-pid; exec sleep 60";
        let hook = hooks.join("pre-commit");
        fs::write(&hook, format!("#!/bin/sh\n{body}\n")).unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        git(
            &folder,
            &["config", "core.hooksPath", &hooks.to_string_lossy()],
        );
        let before = git(&folder, &["rev-parse", "HEAD"]);

        let vault = folder.to_string_lossy().into_owned();
        let one = serde_json::from_value(json!([{ "path": "one.md" }])).unwrap();
        let shown = git_review::repository_changes::file_lines(
            &vault,
            None,
            one,
            &[],
            &PageIndexes::default(),
        );
        let shown = json!(shown.unwrap());
        let stamp = shown[0]["stamp"].as_str().expect("its stamp");
        let chosen = json!([{ "path": "one.md", "oldPath": null, "stamp": stamp }]);
        let chosen = serde_json::from_value(chosen).unwrap();
        let branch = Some("main".to_string());
        // Asked on this thread, whose own count of what runs the quit below reads.
        let mut committing = Box::pin(git_review::commands::git_commit_chosen(
            vault,
            "Mine".into(),
            None,
            branch,
            chosen,
        ));
        let mut context = Context::from_waker(Waker::noop());
        assert!(matches!(
            committing.as_mut().poll(&mut context),
            Poll::Pending
        ));
        let pid = folder.join(".git/hook-pid");
        let until = Instant::now() + HUNG;
        while !pid.exists() {
            assert!(Instant::now() < until, "the hook never ran");
            std::thread::yield_now();
        }

        let door = act_door::Door::without_a_log(act_door::Turns::of_the_app());
        let cut_short = finish_work(&door, Duration::from_millis(10), end_runs());
        assert_eq!(cut_short, CutShort::NOTHING);
        assert_eq!(json!(block_on(committing).unwrap())["state"], "stopped");
        let hook = fs::read_to_string(&pid).unwrap();
        let runs = Command::new("kill").args(["-0", hook.trim()]).output();
        assert!(!runs.unwrap().status.success(), "the hook goes on");
        assert_eq!(git(&folder, &["rev-parse", "HEAD"]), before);
        assert_eq!(git(&folder, &["status", "--porcelain"]), "M one.md");
        assert!(!folder.join(".git/index.lock").exists());
    }
}
