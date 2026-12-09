use std::io::Write;
use tauri::{Manager, RunEvent};

mod acp;
mod agent_setup;
mod agent_undo;
mod analysis_archive;
mod app_shell;
mod audit_read;
mod automations;
mod blocking;
mod child_process;
mod code_reader;
mod coded_error;
#[cfg(unix)]
mod confined_files;
mod connectors;
#[cfg(unix)]
mod directory_handles;
mod git;
mod gray_area;
mod harness_scopes;
mod harness_source;
mod jev;
mod library;
mod llm;
mod llm_audit;
mod lower_hex;
mod meaning_transition_archive;
mod open_vault;
mod organization;
mod project_source;
mod rfc3339;
mod secrets;
mod system_calls;
mod update_offer;
mod vault;
mod vault_agent_tools;
mod webview_verify;
mod work_status;

use acp::runtime::AcpInstallProgressState;
use acp::session::{terminate_all_acp_sessions, AcpSessions};
#[cfg(desktop)]
use app_shell::answer_deep_link;
use app_shell::app_log::{install_panic_logger, QuietStderr};
#[cfg(target_os = "macos")]
use app_shell::open_file_limit::raise_open_file_limit;
use app_shell::title_bar::place_main_window_buttons;
#[cfg(target_os = "macos")]
use app_shell::tray::install_native_tray;
#[cfg(target_os = "macos")]
use app_shell::window::disable_webview_frame_rate_cap;
use app_shell::window::{
    fit_main_window_to_display, read_saved_window_state, schedule_show_main_window,
    show_main_window,
};
pub(crate) use project_source::{run_source_git, source_digest};
use vault::location::default_vault_parent_dir;
pub(crate) use vault::scope::{
    canonical_root, canonical_source_root, resolve_existing_inside, vault_root_rejection,
};
#[cfg(not(unix))]
pub(crate) use vault::scope::{
    ensure_inside_canonical, resolve_directory_target_inside, resolve_write_target_inside,
};
use vault::watch::VaultWatcherState;
use webview_verify::{
    apply_verify_window_size, isolate_verify_webview_storage, map_entry_diagnostic,
    WEBVIEW_VERIFY_ENV,
};
pub(crate) use webview_verify::{js_string_literal, write_verify_line};

const MAIN_WINDOW_LABEL: &str = "main";
/// Small on purpose: enough evidence for a bug report, not a history of the machine.
const APP_LOG_MAX_FILE_BYTES: u128 = 5 * 1024 * 1024;
/// Crates whose own log lines carry the full path of each file change they see; a path from a
/// watched vault or worktree never reaches the app log.
const PATH_LOGGING_TARGETS: [&str; 2] = ["notify", "notify_debouncer_full"];

fn app_log_levels(builder: tauri_plugin_log::Builder) -> tauri_plugin_log::Builder {
    PATH_LOGGING_TARGETS
        .iter()
        .fold(builder.level(log::LevelFilter::Info), |builder, target| {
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

pub fn embed_worker_requested(args: &[std::ffi::OsString]) -> bool {
    llm::embed::builtin::worker::requested(args)
}

/// Serves the built-in model on stdin and stdout; returns the exit code.
pub fn run_embed_worker() -> i32 {
    llm::embed::builtin::worker::run()
}

pub fn run() {
    #[cfg(target_os = "macos")]
    raise_open_file_limit();
    install_panic_logger();
    if let Some(path) = std::env::var_os("PATH") {
        std::env::set_var(
            "PATH",
            acp::detection::search_path::sanitized_process_path(&path),
        );
    }
    let verify_webview = std::env::var_os(WEBVIEW_VERIFY_ENV).is_some();
    let mut context = tauri::generate_context!();
    let isolated_window_count =
        isolate_verify_webview_storage(context.config_mut(), verify_webview);
    if verify_webview {
        write_verify_line(format!(
            "[ontology-atlas-webview-storage] mode=incognito windows={isolated_window_count}"
        ));
    }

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
        // Reached from Rust only (`agent_attention`); the window holds no `notification:` grant.
        builder = builder.plugin(tauri_plugin_notification::init());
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

    builder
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
                    update_offer::offers_update(&current, &remote.version)
                })
                .build(),
        )
        .plugin(tauri_plugin_process::init())
        .manage(VaultWatcherState::default())
        .manage(AcpInstallProgressState::default())
        .manage(acp::install::adapter::AdapterFetches::default())
        .manage(AcpSessions::default())
        .manage(open_vault::OpenVaults::default())
        // A reload never runs the stage's cleanup, so arming would outlive the drop area.
        .on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Started {
                library::dropped::disarm_source_drop();
                agent_undo::end_open_turns();
                // A reload forgets its conversations, so their tool children go with them.
                vault_agent_tools::close_window(Some(webview.label()));
                webview
                    .state::<open_vault::OpenVaults>()
                    .forget_window(webview.label());
            }
        })
        .setup(move |app| {
            // Seed the vault-grant registry before any command can run: turn the
            // boundary on, choose where grants persist, and re-grant the app's own
            // vault container plus every vault a prior launch recorded.
            if let Ok(store) = app.path().app_data_dir() {
                let container = std::env::var("HOME")
                    .ok()
                    .map(|home| default_vault_parent_dir(&home));
                vault::grants::initialize(store.join("granted-vault-roots.json"), container);
                agent_undo::initialize(store.join("agent-undo"));
            }

            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Regular);

            #[cfg(target_os = "macos")]
            install_native_tray(app)?;

            // Before anything slow: the plugin holds a cold-start link only until a handler exists.
            #[cfg(desktop)]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let deep_link_app = app.handle().clone();
                app.deep_link().on_open_url(move |event| {
                    for url in event.urls() {
                        answer_deep_link(&deep_link_app, url.as_str());
                    }
                });
            }

            // Without the version a log cannot be matched to its build.
            log::info!(
                "ontology atlas {} started",
                app.handle().package_info().version
            );

            show_main_window(app.handle());
            apply_verify_window_size(app.handle());

            // The payload contract asserts this line.
            write_verify_line(format!(
                "[ontology-atlas-window-verify] state_plugin={}",
                if verify_webview {
                    "disabled"
                } else {
                    "enabled"
                }
            ));
            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                // Its presence at setup separates a restored window from the config default.
                let saved = if verify_webview {
                    None
                } else {
                    read_saved_window_state(app.handle())
                };
                let source = match (verify_webview, saved.is_some()) {
                    (true, _) => "harness",
                    (false, true) => "restored",
                    (false, false) => "default",
                };
                fit_main_window_to_display(&window, saved, source);
            }
            place_main_window_buttons(app.handle());

            #[cfg(target_os = "macos")]
            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                let diagnostic_default_pacing = map_entry_diagnostic::default_pacing_from_env();
                map_entry_diagnostic::write_pacing_metadata(diagnostic_default_pacing);
                if !diagnostic_default_pacing {
                    disable_webview_frame_rate_cap(&window);
                }
            }

            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                if std::env::var_os(WEBVIEW_VERIFY_ENV).is_some() {
                    webview_verify::spawn_webview_verify(&window);
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            acp::runtime::acp_detect_runtimes,
            acp::runtime::acp_diagnose,
            acp::runtime::acp_repair,
            acp::runtime::acp_reset_connection,
            app_shell::open_external_url,
            update_offer::update_required_system_version,
            acp::runtime::acp_node_plan,
            acp::runtime::acp_install_node,
            acp::runtime::acp_install_plan,
            acp::runtime::acp_install_cli,
            acp::runtime::acp_install_progress,
            acp::runtime::acp_prepare_adapter,
            acp::session::acp_start,
            acp::session::acp_send,
            acp::session::acp_stop,
            acp::session::acp_permission_verdict,
            acp::session::acp_command_verdict,
            vault::location::pick_vault_directory,
            project_source::access::pick_source_directory,
            harness_source::list_harness_source_directory,
            harness_source::read_harness_source_text,
            harness_source::harness_source_path_exists,
            code_reader::read_code_window,
            code_reader::code_file_stamp,
            harness_scopes::read_harness_scopes,
            harness_scopes::pick_harness_scope_file,
            project_source::inspect_project_source,
            project_source::continuity::inspect_project_source_continuity,
            vault::walk::list_vault_directory,
            vault::walk::vault_fingerprint,
            vault::index::vault_index_status,
            vault::index::vault_index_sync,
            vault::index::vault_index_search,
            vault::index::vault_index_clear,
            vault::index::vault_index_forget,
            vault::index::rows::vault_index_rows_get,
            vault::index::rows::vault_index_rows_put,
            vault::vectors::commands::vault_vectors_probe,
            vault::vectors::commands::vault_vectors_status,
            vault::vectors::commands::vault_vectors_prepare,
            vault::vectors::commands::vault_vectors_stop,
            vault::vectors::commands::vault_vectors_warm,
            vault::vectors::commands::vault_vectors_search,
            vault::vectors::commands::vault_vectors_delete,
            vault::vectors::commands::vault_vectors_delete_model,
            vault::vectors::commands::vault_vectors_reveal_model,
            vault::read::read_vault_text_file,
            vault::read::read_vault_text_files,
            vault::read::read_vault_text_tail,
            vault::read::read_vault_binary_file,
            vault::recorded_unknowns::recorded_unknowns,
            vault::recorded_unknowns::recorded_unknown_counts,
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
            automations::list_automations,
            automations::ready_made_automations,
            automations::add_ready_made_automation,
            organization::organization_judge_write,
            organization::organization_rule,
            organization::organization_restore,
            organization::organization_log_read,
            organization::hand::organization_add_document,
            organization::hand::organization_relation_choices,
            organization::hand::organization_add_relation,
            organization::hand::organization_add_reading,
            organization::hand::organization_set_target,
            organization::hand::organization_undo_hand_write,
            audit_read::audit_read_prepare,
            audit_read::audit_read_begin,
            audit_read::audit_read_pull,
            audit_read::audit_read_finish,
            audit_read::audit_read_cancel,
            vault::write::write_vault_text_file,
            vault_agent_tools::vault_agent_tools,
            vault_agent_tools::vault_agent_tool_call,
            vault_agent_tools::vault_agent_tools_close,
            agent_undo::agent_undo_begin_turn,
            agent_undo::agent_undo_tracks,
            agent_undo::agent_undo_close_group,
            agent_undo::agent_undo_end_turn,
            agent_undo::agent_undo_changes,
            agent_undo::agent_undo_undo,
            vault::library_collections::read_library_collections,
            vault::library_collections::write_library_collections,
            vault::create::create_vault_text_file,
            analysis_archive::append_analysis_record,
            analysis_archive::read_analysis_record_text,
            meaning_transition_archive::observe_meaning_transition_root,
            meaning_transition_archive::append::append_meaning_transition_bundle,
            meaning_transition_archive::read::read_meaning_transition_record_text,
            meaning_transition_archive::read::read_meaning_transition_artifact_text,
            meaning_transition_archive::history::list_meaning_transition_history,
            vault::write::remove_vault_entry,
            vault::write::ensure_vault_directory,
            vault::write::vault_path_exists,
            vault::location::open_vault_in_finder,
            app_shell::app_log::reveal_app_log_dir,
            vault::location::ensure_default_vault_parent_dir,
            library::file_hashing::hash_vault_files,
            gray_area::read_gray_area_evidence,
            gray_area::preview_gray_area_scope,
            gray_area::check_gray_area_evidence,
            library::source_picker::pick_source_files,
            library::source_import::import_source_files,
            library::source_import::import_offered_sources,
            library::running_imports::stop_source_import,
            library::source_discovery::discover_source_candidates,
            library::reveal::reveal_vault_file,
            library::reveal::reveal_sources_folder,
            library::dropped::arm_source_drop,
            vault::watch::start_vault_watch,
            open_vault::open_vault_snapshot,
            open_vault::search::open_vault_search,
            app_shell::app_log::log_webview_error,
            secrets::secret_set,
            secrets::secret_status,
            secrets::secret_clear,
            jev::jev_secret_set,
            jev::jev_secret_status,
            jev::jev_secret_clear,
            jev::jev_judge,
            llm::verify::secret_verify,
            llm::verify::source_model_verify,
            llm::chat::source::source_model_capacity,
            llm::chat::source::source_briefing_chat,
            llm::chat::llm_chat,
            llm::requests::llm_chat_prepare,
            llm::requests::llm_chat_cancel,
            git::status::git_status,
            git::setup::git_probe,
            git::setup::git_init,
            git::remote::git_set_remote,
            git::snapshot::git_snapshot,
            git::snapshot::git_push_only,
            git::commits::git_history,
            git::briefing::git_change_briefing,
            git::briefing::git_change_briefing_patch,
            git::briefing::git_source_briefing,
            git::briefing::git_source_briefing_patch,
            git::briefing::git_change_release_span,
            git::briefing::git_source_release_span,
            git::releases::git_change_releases,
            git::releases::git_source_releases,
            git::releases::git_change_release_walk,
            git::releases::git_source_release_walk,
            git::briefing::prs::git_briefing_repositories,
            git::briefing::prs::inventory::git_briefing_public_repositories,
            git::briefing::prs::inventory::git_briefing_public_inventory,
            git::briefing::prs::git_briefing_pull_descriptions,
            git::briefing::prs::cache::git_briefing_saved_pull_descriptions,
            git::briefing::prs::cache::git_briefing_clear_saved_pulls,
            git::history::vault_node_revisions,
            git::history::vault_node_revision_content,
            git::evidence::git_paths_last_change,
            git::evidence::text::git_evidence_text_pairs,
            git::evidence::bound::git_bound_evidence_dates,
            git::recheck::git_recheck_state,
            git::recheck::git_recheck_diffs,
            git::recheck::git_recheck_marks_hold,
            git::recheck::git_uncommitted_paths,
            git::recheck::git_recheck_commit,
            git::recheck::git_recheck_recover,
            git::recheck::git_recheck_undo,
            git::commits::git_diff,
            git::commits::git_commit_diff,
            git::remote::git_pull,
            git::remote::git_fetch,
            git::document::git_restore_file,
            git::document::git_document_diff,
            agent_setup::mcp_bundled_server,
            connectors::discover_mcp_connectors,
            connectors::runtimes::resolve_connector_runtimes,
            connectors::secrets::connector_secret_set,
            connectors::secrets::connector_secret_status,
            connectors::secrets::connector_secret_delete,
            work_status::work_status_read,
            work_status::work_status_fingerprint,
            work_status::work_status_activity_stamps,
            work_status::work_status_activity,
            work_status::work_status_merged_count,
            work_status::work_status_agent_sessions,
            work_status::work_status_set_agent_sessions_read,
            work_status::work_status_set_session_names,
            work_status::work_status_file_pulse,
            work_status::work_status_pause_file_pulse,
            work_status::work_status_set_file_pulse,
            work_status::work_status_load,
            work_status::work_status_set_load,
            agent_attention::attention_readiness,
            agent_attention::attention_allow_notifications,
            agent_attention::attention_notify,
            agent_attention::attention_request,
            agent_attention::attention_window_focused,
        ])
        .build(context)
        .expect("error while building ontology-atlas desktop app")
        .run(|app_handle, event| {
            let unfinished = shut_down(shutdown_for(&event), || {
                llm::requests::cancel_owner(None);
                audit_read::cancel_owner(None);
                vault::vectors::stop_all_on_exit();
                terminate_all_acp_sessions(app_handle);
                acp::isolation::stop_sign_in();
                vault_agent_tools::close_window(None);
                if let Some(fetches) =
                    app_handle.try_state::<acp::install::adapter::AdapterFetches>()
                {
                    fetches.terminate_all();
                }
            });
            if unfinished > 0 {
                log::warn!("exit cut {unfinished} file or keychain operation(s) short");
            }
            on_run_event(app_handle, event);
        });
}

#[derive(Debug, PartialEq, Eq)]
enum Shutdown {
    None,
    /// Adapters and their children must not outlive the window.
    StopAgents,
    /// Every exit path reaches `Exit`, including Cmd+Q, which skips `ExitRequested` and
    /// cannot be prevented, so a save already running finishes its rename here.
    StopAgentsAndFinishWork,
}

fn shutdown_for(event: &RunEvent) -> Shutdown {
    match event {
        RunEvent::ExitRequested { .. } => Shutdown::StopAgents,
        RunEvent::Exit => Shutdown::StopAgentsAndFinishWork,
        _ => Shutdown::None,
    }
}

/// Returns how many blocking operations were still running when the exit wait ended.
fn shut_down(step: Shutdown, stop_agents: impl FnOnce()) -> usize {
    if step == Shutdown::None {
        return 0;
    }
    stop_agents();
    if step == Shutdown::StopAgentsAndFinishWork {
        blocking::drain(blocking::EXIT_DRAIN_LIMIT)
    } else {
        0
    }
}

fn on_run_event(app_handle: &tauri::AppHandle, event: RunEvent) {
    match event {
        RunEvent::Ready => {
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
        RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::Destroyed,
            ..
        } => {
            llm::requests::cancel_owner(Some(&label));
            audit_read::cancel_owner(Some(&label));
            vault_agent_tools::close_window(Some(&label));
            app_handle
                .state::<open_vault::OpenVaults>()
                .forget_window(&label);
        }
        RunEvent::WindowEvent {
            event: tauri::WindowEvent::DragDrop(drop),
            ..
        } => app_shell::answer_drag_drop(app_handle, &drop),
        _ => {}
    }
}

/// Tells the person an agent needs them while the window is in the background. The page decides
/// when and sends one short title and body; notifications go through the plugin's Rust side, so
/// the webview holds no `notification:` grant.
mod agent_attention {
    use serde::Serialize;
    use tauri::{AppHandle, Manager, UserAttentionType};

    use super::MAIN_WINDOW_LABEL;

    /// A notification line longer than this is cut: the page sends an agent and a folder name.
    const MAX_LINE_CHARS: usize = 160;

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct AttentionReadiness {
        platform: &'static str,
        /// `granted`, `denied`, `prompt` or `unavailable`.
        notifications: &'static str,
    }

    fn platform() -> &'static str {
        if cfg!(target_os = "macos") {
            "macos"
        } else if cfg!(windows) {
            "windows"
        } else {
            "linux"
        }
    }

    #[cfg(desktop)]
    fn permission_word(state: tauri::plugin::PermissionState) -> &'static str {
        use tauri::plugin::PermissionState;
        match state {
            PermissionState::Granted => "granted",
            PermissionState::Denied => "denied",
            _ => "prompt",
        }
    }

    /// One line, no control characters, at most `MAX_LINE_CHARS` characters.
    fn notification_line(text: &str) -> String {
        text.chars()
            .map(|c| if c.is_control() { ' ' } else { c })
            .take(MAX_LINE_CHARS)
            .collect::<String>()
            .trim()
            .to_string()
    }

    #[tauri::command]
    pub fn attention_readiness(app: AppHandle) -> AttentionReadiness {
        #[cfg(desktop)]
        let notifications = {
            use tauri_plugin_notification::NotificationExt;
            app.notification()
                .permission_state()
                .map_or("unavailable", permission_word)
        };
        #[cfg(not(desktop))]
        let notifications = {
            let _ = &app;
            "unavailable"
        };
        AttentionReadiness {
            platform: platform(),
            notifications,
        }
    }

    /// Asked only from the person's own press: turning system notifications on, or Send a test.
    #[tauri::command]
    pub fn attention_allow_notifications(app: AppHandle) -> &'static str {
        #[cfg(desktop)]
        {
            use tauri_plugin_notification::NotificationExt;
            app.notification()
                .request_permission()
                .map_or("unavailable", permission_word)
        }
        #[cfg(not(desktop))]
        {
            let _ = &app;
            "unavailable"
        }
    }

    #[tauri::command]
    pub fn attention_notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
        let title = notification_line(&title);
        let body = notification_line(&body);
        if title.is_empty() {
            return Err("empty-title".to_string());
        }
        #[cfg(desktop)]
        {
            use tauri_plugin_notification::NotificationExt;
            app.notification()
                .builder()
                .title(title)
                .body(body)
                .show()
                .map_err(|error| error.to_string())
        }
        #[cfg(not(desktop))]
        {
            let _ = (&app, body);
            Err("unavailable".to_string())
        }
    }

    /// A waiting agent keeps asking until the person returns; a finished or failed task asks once.
    #[tauri::command]
    pub fn attention_request(app: AppHandle, waiting: bool) -> Result<(), String> {
        let window = app
            .get_webview_window(MAIN_WINDOW_LABEL)
            .ok_or_else(|| "no-window".to_string())?;
        let kind = if waiting {
            UserAttentionType::Critical
        } else {
            UserAttentionType::Informational
        };
        window
            .request_user_attention(Some(kind))
            .map_err(|error| error.to_string())
    }

    #[tauri::command]
    pub fn attention_window_focused(app: AppHandle) -> bool {
        app.get_webview_window(MAIN_WINDOW_LABEL)
            .and_then(|window| window.is_focused().ok())
            .unwrap_or(false)
    }

    #[cfg(test)]
    mod tests {
        use super::notification_line;

        #[test]
        fn a_notification_line_is_one_short_line() {
            assert_eq!(notification_line("  Claude\nCode\u{7}  "), "Claude Code");
            assert_eq!(notification_line(&"a".repeat(400)).chars().count(), 160);
        }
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
    use super::{shut_down, shutdown_for, Shutdown};
    use tauri::RunEvent;

    #[test]
    fn exit_stops_agents_and_waits_for_running_work() {
        assert_eq!(
            shutdown_for(&RunEvent::Exit),
            Shutdown::StopAgentsAndFinishWork
        );
        assert_eq!(shutdown_for(&RunEvent::Ready), Shutdown::None);
        let mut stopped = false;
        assert!(!crate::blocking::is_closing());
        assert_eq!(
            shut_down(shutdown_for(&RunEvent::Exit), || stopped = true),
            0
        );
        assert!(stopped);
        assert!(
            crate::blocking::is_closing(),
            "exit returned without waiting for running file or keychain work"
        );
    }

    #[test]
    fn a_non_exit_event_leaves_work_running() {
        let mut stopped = false;
        assert_eq!(
            shut_down(shutdown_for(&RunEvent::Ready), || stopped = true),
            0
        );
        assert!(!stopped);
        assert!(!crate::blocking::is_closing());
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
        let call = ["shut_down(", "shutdown_for(&event),"].concat();
        assert!(
            code.contains(&[".run(|app_handle,event|{letunfinished=", &call].concat()),
            "the event loop no longer hands each event to the shutdown step"
        );
    }
}

#[cfg(test)]
mod startup_tests {
    /// `run` needs a live event loop, so its first step is pinned in the code above the tests:
    /// the open-file limit rises before any file or FSEvents stream opens. `open_file_limit`'s
    /// own test proves what the raise does.
    #[test]
    fn the_app_raises_the_open_file_limit_before_anything_else() {
        let file = include_str!("lib.rs");
        let (code, _) = file
            .split_once("mod log_tests {")
            .expect("the tests follow the code they pin");
        let code: String = code.split_whitespace().collect();
        let first = [
            "pubfnrun(){",
            "#[cfg(target_os=\"macos\")]",
            "raise_open_file_limit();",
        ];
        assert!(
            code.contains(&first.concat()),
            "`run` no longer raises the open-file limit first"
        );
    }
}
