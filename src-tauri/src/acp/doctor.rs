//! Agent connection diagnosis in dependency order. Returns check ids and measured
//! facts, never sentences (the screen localizes); unverifiable is `unknown`, and `fixable`
//! requires a `repair()` arm, which contract tests bind.

use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::acp;
use crate::acp::clearing::Why;

/// A fact, not a sentence.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AcpCheck {
    /// The i18n key, 1:1.
    pub id: &'static str,
    /// `ok` · `problem` · `unknown`
    pub state: &'static str,
    /// Meaningful only for `problem`.
    pub fixable: bool,
    /// A failed prerequisite makes this step futile, so no fix button is offered.
    pub blocked: bool,
    /// `None` when absent; never fabricated.
    pub detail: Option<String>,
}

impl AcpCheck {
    fn ok(id: &'static str, detail: Option<String>) -> Self {
        Self {
            id,
            state: "ok",
            fixable: false,
            blocked: false,
            detail,
        }
    }
    fn problem(id: &'static str, fixable: bool, detail: Option<String>) -> Self {
        Self {
            id,
            state: "problem",
            fixable,
            blocked: false,
            detail,
        }
    }
    fn unknown(id: &'static str, detail: Option<String>) -> Self {
        Self {
            id,
            state: "unknown",
            fixable: false,
            blocked: false,
            detail,
        }
    }
}

/// When these fail, every later check is futile.
const PREREQUISITE_IDS: &[&str] = &["cli", "launcher"];

/// Dependency order: the screen reads from the top.
pub(crate) const CHECK_IDS: &[&str] = &[
    "cli",
    "launcher",
    "gate",
    "npx-cache",
    "config-dir",
    "credentials-link",
    "shadow-keychain",
    "login",
];

/// Only these may be `fixable: true`.
pub(crate) const REPAIRABLE_IDS: &[&str] = &[
    "npx-cache",
    "config-dir",
    "credentials-link",
    "shadow-keychain",
    "login",
];

/// Only Claude Code signs in for a folder (`auth login` under `CLAUDE_CONFIG_DIR`); Codex links
/// the terminal's login file, so its sign-in stays in the terminal.
const SIGNS_IN_FOR_A_FOLDER: &[&str] = &["claude-acp"];

/// Copy of `GATED_SESSION_MODE` in `src/features/acp-session/model/runtime-wiring/runtime-gate.ts`, held
/// by `tests/contract/agent-chat/agent-doctor-checks.contract.test.ts` against drift. Codex's `read-only`
/// is a vault-scoped write sandbox, so Git history is the undo.
pub(crate) const SESSION_MODE_GATE: &[(&str, &str)] = &[("codex-acp", "read-only")];

/// Values so tests can swap them.
pub(crate) struct DoctorContext<'a> {
    pub runtime_id: &'a str,
    pub home: Option<&'a Path>,
    pub app_data_dir: &'a Path,
    pub cli: Option<&'a Path>,
    pub launcher: Option<&'a Path>,
    pub path_env: &'a str,
    /// `None` if it could not be queried.
    pub isolated_logged_out: Option<bool>,
    /// The terminal's own login, asked of the CLI without the app's folder; `None` if it could not be queried.
    pub terminal_logged_in: Option<bool>,
    /// `None` if the OS cannot verify it.
    pub shadow_present: Option<bool>,
    /// A half-written entry is a download in progress, not a broken one.
    pub adapter_fetching: bool,
}

/// Does not fix anything.
pub(crate) fn diagnose(ctx: &DoctorContext<'_>) -> Vec<AcpCheck> {
    let mut out = Vec::new();

    out.push(match ctx.cli {
        Some(path) => AcpCheck::ok("cli", Some(path.display().to_string())),
        None => AcpCheck::problem("cli", false, None),
    });

    out.push(match ctx.launcher {
        Some(path) => AcpCheck::ok("launcher", Some(path.display().to_string())),
        None => AcpCheck::problem("launcher", false, None),
    });

    // With neither mechanism the gate is a `problem`, ours to fix rather than the user's, so no fix button.
    // Controlling codex's config directory is not holding its write gate (decision
    // (111)); report the compound boundary instead.
    out.push(
        if acp::registry::chat_eligible(ctx.runtime_id)
            && acp::isolation::config_env_for(ctx.runtime_id).is_some()
        {
            let detail = SESSION_MODE_GATE
                .iter()
                .find(|(id, _)| *id == ctx.runtime_id)
                .map_or_else(
                    || "isolation".into(),
                    |(_, mode)| format!("isolation+session-mode:{mode}+server-checkpoint"),
                );
            AcpCheck::ok("gate", Some(detail))
        } else if let Some((_, mode)) = SESSION_MODE_GATE
            .iter()
            .find(|(id, _)| *id == ctx.runtime_id)
        {
            AcpCheck::ok("gate", Some(format!("session-mode:{mode}")))
        } else {
            AcpCheck::problem("gate", false, None)
        },
    );

    // No cache outside npx is not applicable, so it is left off rather than shown green.
    if let Some(entry) = npx_entry_path(ctx) {
        out.push(if ctx.adapter_fetching {
            AcpCheck::ok("npx-cache", Some("downloading".into()))
        } else {
            match acp::launch::npx_cache::npx_entry_health(
                &entry,
                npx_package(ctx).as_deref().unwrap_or(""),
            ) {
                acp::launch::npx_cache::NpxEntryHealth::Usable => AcpCheck::ok("npx-cache", None),
                // Not yet downloaded is fine: it downloads on first launch.
                acp::launch::npx_cache::NpxEntryHealth::Missing => {
                    AcpCheck::ok("npx-cache", Some("not-downloaded".into()))
                }
                acp::launch::npx_cache::NpxEntryHealth::Broken(reason) => {
                    AcpCheck::problem("npx-cache", true, Some(reason.into()))
                }
            }
        });
    }

    // The four isolation checks are emitted only for isolating executors; `unknown`
    // for something that does not apply would read as a half-broken tool.
    let Some(spec) = acp::isolation::isolation_for(ctx.runtime_id) else {
        return finish(out);
    };
    folder_checks(ctx, spec, &mut out);

    // Only Claude Code keeps a login in a keychain item named after the folder. The item is
    // the app's own mirror of the terminal login; it blocks only when it no longer signs in
    // while the terminal does, and then removing it lets the next preparation mirror again.
    if spec.id == "claude-acp" {
        out.push(
            match (
                ctx.shadow_present,
                ctx.isolated_logged_out,
                ctx.terminal_logged_in,
            ) {
                (Some(true), Some(true), Some(true)) => {
                    AcpCheck::problem("shadow-keychain", true, None)
                }
                (None, _, _) | (Some(true), Some(true), None) => {
                    AcpCheck::unknown("shadow-keychain", None)
                }
                _ => AcpCheck::ok("shadow-keychain", None),
            },
        );
    }

    let can_sign_in = SIGNS_IN_FOR_A_FOLDER.contains(&ctx.runtime_id) && ctx.cli.is_some();
    out.push(match ctx.isolated_logged_out {
        Some(true) => {
            // A Reconnect brings the terminal's sign-in back; a person without one must read that.
            let nobody = ctx.terminal_logged_in == Some(false);
            let detail = nobody.then(|| "terminal-none".to_string());
            AcpCheck::problem("login", can_sign_in, detail)
        }
        Some(false) => {
            let made_in_atlas = acp::isolation::isolation_for(ctx.runtime_id)
                .is_some_and(|spec| acp::isolation::signed_in_here(&spec.dir(ctx.app_data_dir)));
            AcpCheck::ok("login", made_in_atlas.then(|| "app".to_string()))
        }
        None => AcpCheck::unknown("login", None),
    });

    finish(out)
}

/// The settings and the login link of the app's own folder.
fn folder_checks(
    ctx: &DoctorContext<'_>,
    spec: &acp::isolation::IsolationSpec,
    out: &mut Vec<AcpCheck>,
) {
    let dir = spec.dir(ctx.app_data_dir);
    let link = dir.join(spec.credentials_file);
    let has_settings = dir.join(spec.settings_file).is_file();
    // Every conversation starts by preparing the folder, so one never prepared is not broken.
    let unprepared = !has_settings && !link.exists() && !acp::isolation::signed_in_here(&dir);
    out.push(if has_settings {
        AcpCheck::ok("config-dir", Some(dir.display().to_string()))
    } else if unprepared {
        AcpCheck::ok("config-dir", Some("not-prepared".into()))
    } else {
        AcpCheck::problem("config-dir", true, Some(dir.display().to_string()))
    });

    let Some(home) = ctx.home else {
        return;
    };
    // Claude Code on macOS reads the app's keychain item first, so once the app mirrors the
    // terminal login there, the link is taken down on purpose (`prepare_isolated_config`).
    let mirrored = spec.id == "claude-acp" && ctx.shadow_present == Some(true);
    let source = home.join(spec.user_config_dir).join(spec.credentials_file);
    out.push(if mirrored {
        AcpCheck::ok("credentials-link", Some("keychain".into()))
    } else if !source.exists() {
        // Never logged in from the terminal: nothing to link, not a broken link.
        AcpCheck::unknown("credentials-link", None)
    } else if std::fs::read_link(&link).ok().as_deref() == Some(source.as_path()) {
        AcpCheck::ok("credentials-link", Some(link.display().to_string()))
    } else if unprepared {
        AcpCheck::ok("credentials-link", Some("not-prepared".into()))
    } else {
        AcpCheck::problem("credentials-link", true, Some(link.display().to_string()))
    });
}

/// An unlisted id would leave the screen with no wording, so output is bound to the list.
fn finish(mut out: Vec<AcpCheck>) -> Vec<AcpCheck> {
    debug_assert!(
        out.iter().all(|check| CHECK_IDS.contains(&check.id)),
        "returned a check id that is not on the list"
    );

    // Behind a blocked prerequisite, later checks keep their measured state but are
    // not claimed fixable.
    let blocked_upstream = out
        .iter()
        .any(|check| PREREQUISITE_IDS.contains(&check.id) && check.state == "problem");
    if blocked_upstream {
        for check in &mut out {
            if PREREQUISITE_IDS.contains(&check.id) {
                continue;
            }
            check.blocked = true;
            check.fixable = false;
        }
    }
    out
}

fn npx_package(ctx: &DoctorContext<'_>) -> Option<String> {
    match &acp::registry::registry_agent(ctx.runtime_id)?.launch {
        acp::registry::RegistryLaunch::Npx { package, .. } => Some(package.clone()),
        _ => None,
    }
}

fn npx_entry_path(ctx: &DoctorContext<'_>) -> Option<PathBuf> {
    let package = npx_package(ctx)?;
    let root = acp::launch::npx_cache::npx_cache_root(ctx.home)?;
    Some(acp::launch::npx_cache::npx_cache_entry_dir(&root, &package))
}

/// `press` is the person's press of a sign-in, which every other repair is without.
pub(crate) fn repair(
    ctx: &DoctorContext<'_>,
    check_id: &str,
    press: Option<acp::isolation::SignInPress>,
) -> Result<(), String> {
    if !REPAIRABLE_IDS.contains(&check_id) {
        return Err(format!("not-repairable:{check_id}"));
    }
    match check_id {
        // One preparation path fixes all three, so a separate fix cannot drift from it; a stale
        // mirror is removed first, or the preparation finds it already matching and keeps it.
        "config-dir" | "credentials-link" | "shadow-keychain" => {
            let _login = acp::isolation::hold_login(ctx.runtime_id);
            if check_id == "shadow-keychain"
                && let Some(spec) = acp::isolation::isolation_for(ctx.runtime_id)
            {
                acp::isolation::remove_app_login(
                    spec.id,
                    &spec.dir(ctx.app_data_dir),
                    acp::isolation::PASSWORD_DIALOG_TIME,
                )
                .map_err(|kept| format!("repair-failed:{kept}"))?;
            }
            acp::isolation::prepare_isolated_config(
                ctx.runtime_id,
                ctx.app_data_dir,
                ctx.home,
                ctx.cli,
                ctx.path_env,
            )
            .map(|_| ())
            .map_err(|reason| format!("repair-failed:{reason}"))
        }
        "login" => {
            let (cli, press) = ctx
                .cli
                .filter(|_| SIGNS_IN_FOR_A_FOLDER.contains(&ctx.runtime_id))
                .zip(press)
                .ok_or_else(|| "repair-failed:no-sign-in".to_string())?;
            let login = acp::isolation::hold_login(ctx.runtime_id);
            press.take_the_place()?;
            // The folder must exist and carry its gate before the login lands in it.
            acp::isolation::prepare_for_sign_in(ctx.runtime_id, ctx.app_data_dir)
                .map_err(|reason| format!("repair-failed:{reason}"))?;
            let attempt = press.begin(cli, ctx.path_env)?;
            // The browser may stay open for minutes; Remove must be able to end it meanwhile.
            drop(login);
            attempt.wait()
        }
        "npx-cache" => {
            let entry =
                npx_entry_path(ctx).ok_or_else(|| "repair-failed:no-npx-entry".to_string())?;
            std::fs::remove_dir_all(&entry).map_err(|err| format!("repair-failed:{err}"))
        }
        other => Err(format!("not-repairable:{other}")),
    }
}

/// Deletes what the app keeps in the agent's folder (its sign-in, settings and links, a login made
/// in the app included) but the past chats, and builds the settings again, or the next session
/// starts without a gate. A sign-in that stays stops it before anything else is deleted.
pub(crate) fn reset_connection(
    ctx: &DoctorContext<'_>,
    keychain_limit: Duration,
) -> Result<(), Why> {
    if acp::isolation::isolation_for(ctx.runtime_id).is_none() {
        // Nothing app-created to delete, so success.
        return Ok(());
    }
    acp::isolation::clear_app_folder(ctx.runtime_id, ctx.app_data_dir, keychain_limit)?;
    acp::isolation::prepare_isolated_config(
        ctx.runtime_id,
        ctx.app_data_dir,
        ctx.home,
        ctx.cli,
        ctx.path_env,
    )
    .map(|_| ())
    .map_err(|detail| Why::Failed { detail })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn prepare_for_test(c: &DoctorContext<'_>) {
        acp::isolation::prepare_isolated_config(
            c.runtime_id,
            c.app_data_dir,
            c.home,
            c.cli,
            c.path_env,
        )
        .expect("setup must succeed for this test to hold");
    }

    fn ctx<'a>(app_data: &'a Path, home: Option<&'a Path>) -> DoctorContext<'a> {
        DoctorContext {
            runtime_id: "claude-acp",
            home,
            app_data_dir: app_data,
            cli: None,
            launcher: None,
            path_env: "",
            isolated_logged_out: None,
            terminal_logged_in: None,
            shadow_present: None,
            adapter_fetching: false,
        }
    }

    /// No fix button on a collapsed prerequisite.
    #[test]
    fn nothing_downstream_is_offered_as_fixable_when_the_tool_is_missing() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-l");
        let home = base.join("home");
        std::fs::create_dir_all(&home).unwrap();

        let app_data = base.join("appdata");
        let c = ctx(&app_data, Some(&home));
        assert!(
            c.cli.is_none() && c.launcher.is_none(),
            "the test precondition does not hold"
        );

        let checks = diagnose(&c);
        let missing_tool = checks.iter().find(|x| x.id == "cli").unwrap();
        assert_eq!(missing_tool.state, "problem");
        assert!(
            !missing_tool.blocked,
            "a prerequisite must not mark itself blocked"
        );

        for check in checks.iter().filter(|x| !PREREQUISITE_IDS.contains(&x.id)) {
            assert!(check.blocked, "{} is not marked blocked", check.id);
            assert!(!check.fixable, "{} offers a fix that cannot work", check.id);
        }
    }

    /// A folder that was prepared once and lost its settings: the login's mark is still there.
    fn folder_without_settings(app_data: &Path) {
        let dir = app_data.join("agent-config").join("claude-acp");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(".atlas-signed-in-here"), b"").unwrap();
    }

    /// A conversation start prepares the folder, so before the first one, and after Remove left only
    /// the past chats, nothing is broken.
    #[test]
    fn a_folder_no_conversation_prepared_yet_is_not_a_problem() {
        let (_base, home, app) = fresh_dirs("unprepared");
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        std::fs::write(home.join(".claude").join(".credentials.json"), "{}").unwrap();
        for left in [None, Some("projects")] {
            if let Some(left) = left {
                let dir = app.join("agent-config").join("claude-acp");
                std::fs::create_dir_all(dir.join(left)).unwrap();
            }
            let checks = diagnose(&ctx(&app, Some(&home)));
            for id in ["config-dir", "credentials-link"] {
                let check = state_of(&checks, id).unwrap();
                assert_eq!(
                    (check.state, check.detail.as_deref()),
                    ("ok", Some("not-prepared"))
                );
            }
        }
    }

    #[test]
    fn downstream_repairs_survive_when_prerequisites_are_fine() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-m");
        let home = base.join("home");
        std::fs::create_dir_all(&home).unwrap();
        let tool = base.join("fake-claude");
        std::fs::create_dir_all(&base).unwrap();
        std::fs::write(&tool, "").unwrap();

        let app_data = base.join("appdata");
        folder_without_settings(&app_data);
        let mut c = ctx(&app_data, Some(&home));
        c.cli = Some(&tool);
        c.launcher = Some(&tool);

        let cfg = diagnose(&c)
            .into_iter()
            .find(|x| x.id == "config-dir")
            .unwrap();
        assert_eq!(cfg.state, "problem");
        assert!(!cfg.blocked);
        assert!(cfg.fixable, "repair is blocked although prerequisites hold");
    }

    #[test]
    /// Codex is gated only by the measured combination the app owns: adapter pin,
    /// isolated config, forced session mode and consent in `crates/mcp-server/src/consent/mod.rs`.
    fn a_gate_is_the_measured_combination_the_app_owns() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-h");

        let claude = diagnose(&ctx(&base, None));
        let gate = claude.iter().find(|c| c.id == "gate").unwrap();
        assert_eq!(gate.state, "ok");
        assert_eq!(gate.detail.as_deref(), Some("isolation"));

        // Isolation alone would repeat decision (111).
        let mut c = ctx(&base, None);
        c.runtime_id = "codex-acp";
        let codex = diagnose(&c);
        let gate = codex.iter().find(|c| c.id == "gate").unwrap();
        assert_eq!(gate.state, "ok");
        assert_eq!(
            gate.detail.as_deref(),
            Some("isolation+session-mode:read-only+server-checkpoint"),
            "codex must report the full measured boundary, not isolation alone"
        );
        assert!(
            SESSION_MODE_GATE.contains(&("codex-acp", "read-only")),
            "the doctor must mirror the mode the screen forces before the session is usable"
        );

        let mut c = ctx(&base, None);
        c.runtime_id = "amp-acp";
        let gate = diagnose(&c).into_iter().find(|c| c.id == "gate").unwrap();
        assert_eq!(gate.state, "problem");
        assert!(!gate.fixable);
        assert_eq!(gate.detail, None);
    }

    #[test]
    fn a_runtime_with_no_gate_at_all_is_a_problem_we_cannot_fix() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-i");
        let mut c = ctx(&base, None);
        c.runtime_id = "gemini-acp";
        let gate = diagnose(&c).into_iter().find(|c| c.id == "gate").unwrap();
        assert_eq!(gate.state, "problem");
        assert!(!gate.fixable);
    }

    /// A keychain that never answers must not hold a test for the time a person gets.
    const BRIEFLY: Duration = Duration::from_secs(3);

    #[test]
    fn reset_wipes_what_the_app_made_and_builds_it_again() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-j");
        let app_data = base.join("appdata");
        let home = base.join("home");
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        std::fs::write(home.join(".claude").join(".credentials.json"), "{}").unwrap();

        let c = ctx(&app_data, Some(&home));
        prepare_for_test(&c);

        let dir = app_data.join("agent-config").join("claude-acp");
        std::fs::write(dir.join("junk.json"), "{}").unwrap();
        let chat = dir.join("projects").join("chat.jsonl");
        std::fs::create_dir_all(dir.join("projects")).unwrap();
        std::fs::write(&chat, "what was said").unwrap();

        reset_connection(&c, BRIEFLY).unwrap();

        assert!(
            !dir.join("junk.json").exists(),
            "the old file survived relinking"
        );
        assert_eq!(std::fs::read_to_string(&chat).unwrap(), "what was said");
        // Deleting alone leaves the next session without a gate.
        assert!(
            dir.join("settings.json").is_file(),
            "settings.json was not recreated"
        );
        assert!(
            dir.join(".credentials.json").exists(),
            "the link was not recreated"
        );
    }

    /// Reconnect and the old sign-in's fix fail when the keychain keeps the login, and the app's
    /// own sign-in is still known as the person's: nothing copies the terminal's over it.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_login_the_keychain_keeps_fails_the_press_and_stays_the_persons_own() {
        let (_base, home, app) = fresh_dirs("kept");
        let mut c = ctx(&app, Some(&home));
        let dir = app.join("agent-config").join("claude-acp");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(".atlas-signed-in-here"), b"").unwrap();
        std::fs::write(dir.join("junk.json"), "{}").unwrap();
        let _keychain = acp::isolation::test_keychain::KeychainStandIn::locked();

        assert!(matches!(
            reset_connection(&c, BRIEFLY).unwrap_err(),
            Why::SignInKept {
                by: acp::clearing::KeptBy::Keychain,
                ..
            }
        ));
        c.shadow_present = Some(true);
        let repair = repair(&c, "shadow-keychain", None).unwrap_err();
        assert!(
            repair.starts_with("repair-failed:sign-in-kept:"),
            "{repair}"
        );
        assert!(acp::isolation::signed_in_here(&dir) && dir.join("junk.json").exists());
        assert!(
            !dir.join("settings.json").exists(),
            "the folder was prepared"
        );
    }

    #[test]
    fn reset_is_a_no_op_for_a_runtime_the_app_did_not_configure() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-k");
        let mut c = ctx(&base, None);
        c.runtime_id = "codex-acp";
        assert!(reset_connection(&c, BRIEFLY).is_ok());
    }

    #[test]
    fn every_fixable_check_has_a_repair_that_handles_it() {
        for id in REPAIRABLE_IDS {
            assert!(
                CHECK_IDS.contains(id),
                "listed as fixable but missing from checks: {id}"
            );
        }
    }

    #[test]
    fn repair_refuses_ids_it_cannot_handle() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-a");
        let c = ctx(&base, None);
        assert!(
            repair(&c, "login", None)
                .unwrap_err()
                .starts_with("repair-failed:no-sign-in")
        );
        assert!(
            repair(&c, "cli", None)
                .unwrap_err()
                .starts_with("not-repairable")
        );
        assert!(
            repair(&c, "made-up", None)
                .unwrap_err()
                .starts_with("not-repairable")
        );
    }

    /// "Signed out" with a signed-in terminal has another way out than with none, and a terminal
    /// that gave no answer is not called signed out.
    #[test]
    fn a_signed_out_check_says_whether_the_terminal_has_a_sign_in() {
        let base = crate::test_folder::TestFolder::new("doctor-terminal");
        for (terminal, detail) in [
            (Some(false), Some("terminal-none")),
            (Some(true), None),
            (None, None),
        ] {
            let mut c = ctx(&base, None);
            c.isolated_logged_out = Some(true);
            c.terminal_logged_in = terminal;
            let checks = diagnose(&c);
            let login = state_of(&checks, "login").unwrap();
            assert_eq!(login.detail.as_deref(), detail, "{terminal:?}");
        }
    }

    #[test]
    fn a_signed_out_claude_folder_offers_its_sign_in_and_codex_does_not() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-s");
        let cli = Path::new("/usr/bin/true");
        let login = |runtime_id: &'static str| {
            let c = DoctorContext {
                runtime_id,
                cli: Some(cli),
                launcher: Some(cli),
                isolated_logged_out: Some(true),
                ..ctx(&base, None)
            };
            diagnose(&c)
                .into_iter()
                .find(|check| check.id == "login")
                .map(|check| (check.state, check.fixable))
        };
        assert_eq!(login("claude-acp"), Some(("problem", true)));
        assert_eq!(login("codex-acp").map(|(_, fixable)| fixable), Some(false));
    }

    #[test]
    fn unknown_is_never_reported_as_ok() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-b");
        let checks = diagnose(&ctx(&base, None));
        let by_id = |id: &str| checks.iter().find(|c| c.id == id).map(|c| c.state);
        assert_eq!(by_id("login"), Some("unknown"));
        assert_eq!(by_id("shadow-keychain"), Some("unknown"));
    }

    /// Eligibility is a subset of isolation: only an installed-app run showing
    /// reject-without-write and allow-with-write earns it (decisions (111), (113)).
    #[test]
    fn an_isolated_runtime_is_not_automatically_chat_eligible() {
        for id in acp::registry::CHAT_ELIGIBLE {
            assert!(
                acp::isolation::config_env_for(id).is_some(),
                "{id} may hold the chat gate but the app does not control its config"
            );
        }
        assert!(
            !acp::registry::chat_eligible("amp-acp"),
            "an unmeasured runtime must never be eligible by default"
        );
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-e");
        let mut c = ctx(&base, None);
        c.runtime_id = "amp-acp";
        let gate = diagnose(&c)
            .into_iter()
            .find(|check| check.id == "gate")
            .unwrap();
        assert_eq!(gate.state, "problem");
    }

    #[test]
    fn a_runtime_without_isolation_gets_no_isolation_checks() {
        // `amp-acp` is a runtime the app does not isolate.
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-g");
        let mut c = ctx(&base, None);
        c.runtime_id = "amp-acp";
        let ids: Vec<&str> = diagnose(&c).iter().map(|check| check.id).collect();

        for absent in ["config-dir", "credentials-link", "shadow-keychain", "login"] {
            assert!(
                !ids.contains(&absent),
                "emitted {absent} for a runner without isolation"
            );
        }
        assert!(ids.contains(&"cli"), "the shared checks disappeared");
        assert!(ids.contains(&"launcher"));
    }

    #[test]
    fn missing_cli_and_launcher_are_problems_but_not_fixable_by_us() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-c");
        let checks = diagnose(&ctx(&base, None));
        for id in ["cli", "launcher"] {
            let check = checks.iter().find(|c| c.id == id).unwrap();
            assert_eq!(check.state, "problem");
            // The app never installs someone else's tool for them.
            assert!(!check.fixable, "{id} claims the app can fix it");
        }
    }

    #[test]
    fn config_dir_problem_is_fixable_and_the_repair_actually_fixes_it() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-d");
        let app_data = base.join("appdata");
        let home = base.join("home");
        std::fs::create_dir_all(&home).unwrap();

        folder_without_settings(&app_data);
        // Prerequisites stand so the downstream repair is not blocked.
        let tool = base.join("fake-cli");
        std::fs::write(&tool, "").unwrap();
        let mut c = ctx(&app_data, Some(&home));
        c.cli = Some(&tool);
        c.launcher = Some(&tool);

        let before = diagnose(&c);
        let cfg = before.iter().find(|c| c.id == "config-dir").unwrap();
        assert_eq!(
            cfg.state, "problem",
            "missing settings are not reported as a problem"
        );
        assert!(cfg.fixable);

        repair(&c, "config-dir", None).unwrap();

        let after = diagnose(&c);
        assert_eq!(
            after.iter().find(|c| c.id == "config-dir").unwrap().state,
            "ok",
            "the fix reported success but a recheck shows no change"
        );
    }

    #[test]
    fn credentials_link_is_unknown_when_there_is_nothing_to_link() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-e");
        let home = base.join("home");
        std::fs::create_dir_all(&home).unwrap();
        let app_data = base.join("appdata");
        let checks = diagnose(&ctx(&app_data, Some(&home)));
        assert_eq!(
            checks
                .iter()
                .find(|c| c.id == "credentials-link")
                .unwrap()
                .state,
            "unknown"
        );
    }

    #[test]
    fn credentials_link_becomes_ok_after_repair() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-f");
        let home = base.join("home");
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        let app_data = base.join("appdata");
        let c = ctx(&app_data, Some(&home));
        prepare_for_test(&c);
        // The person signed in in the terminal after the folder was prepared.
        std::fs::write(home.join(".claude").join(".credentials.json"), "{}").unwrap();
        assert_eq!(
            diagnose(&c)
                .iter()
                .find(|c| c.id == "credentials-link")
                .unwrap()
                .state,
            "problem"
        );
        repair(&c, "credentials-link", None).unwrap();
        assert_eq!(
            diagnose(&c)
                .iter()
                .find(|c| c.id == "credentials-link")
                .unwrap()
                .state,
            "ok"
        );
    }

    /// A download in flight leaves `node_modules` with an empty `.bin`, the shape of a broken
    /// entry; offering "Fix" then would delete what the fetch is writing. Unix only: Windows keeps
    /// the npx cache under `%LOCALAPPDATA%`, not under the home this test plants.
    #[cfg(unix)]
    #[test]
    fn an_entry_being_downloaded_is_not_offered_as_broken() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-doctor-npx");
        let home = base.join("home");
        let package =
            npx_package(&ctx(&base, Some(&home))).expect("claude-acp launches through npx");
        let entry =
            acp::launch::npx_cache::npx_cache_entry_dir(&home.join(".npm").join("_npx"), &package);
        std::fs::create_dir_all(entry.join("node_modules").join(".bin")).unwrap();
        std::fs::write(entry.join("package.json"), "{}").unwrap();

        let app_data = base.join("appdata");
        let npx_check = |fetching: bool| {
            let c = DoctorContext {
                adapter_fetching: fetching,
                ..ctx(&app_data, Some(&home))
            };
            diagnose(&c)
                .into_iter()
                .find(|check| check.id == "npx-cache")
                .unwrap()
        };
        let idle = npx_check(false);
        // Not fixable here only because this context has no CLI (a blocked prerequisite).
        assert_eq!(idle.state, "problem");
        let fetching = npx_check(true);
        assert_eq!((fetching.state, fetching.fixable), ("ok", false));
        assert_eq!(fetching.detail.as_deref(), Some("downloading"));
    }

    fn state_of<'a>(checks: &'a [AcpCheck], id: &str) -> Option<&'a AcpCheck> {
        checks.iter().find(|c| c.id == id)
    }

    fn fresh_dirs(tag: &str) -> (crate::test_folder::TestFolder, PathBuf, PathBuf) {
        let base = crate::test_folder::TestFolder::new(&format!("doctor-{tag}"));
        let home = base.join("home");
        let app = base.join("app");
        std::fs::create_dir_all(&home).unwrap();
        std::fs::create_dir_all(&app).unwrap();
        (base, home, app)
    }

    /// The browser page was closed, or another window started the first one. Pressing Sign in again
    /// opens a new page instead of refusing until the old attempt gives up.
    #[cfg(unix)]
    #[test]
    fn a_new_sign_in_takes_the_place_of_one_that_waits() {
        let _one = acp::isolation::TEST_ATTEMPTS
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let (base, home, app) = fresh_dirs("sign-in-again");
        let (left_open, finishes) = (base.join("left-open"), base.join("finishes"));
        crate::test_program::write_stand_in(&left_open, "exec /bin/sleep 30");
        crate::test_program::write_stand_in(&finishes, "exit 0");
        let folder = app.join("agent-config").join("claude-acp");
        let press = |cli: &Path| {
            let mut c = ctx(&app, Some(&home));
            c.cli = Some(cli);
            let pressed = acp::isolation::SignInPress::now(&folder);
            repair(&c, "login", Some(pressed))
        };
        std::thread::scope(|scope| {
            let first = scope.spawn(|| press(&left_open));
            while !acp::isolation::sign_in_is_running(&folder) {
                assert!(!first.is_finished(), "the first never waited");
                std::thread::yield_now();
            }
            assert_eq!(press(&finishes), Ok(()));
            assert!(first.join().unwrap().is_err());
        });
        let mut c = ctx(&app, Some(&home));
        c.isolated_logged_out = Some(false);
        let checks = diagnose(&c);
        let login = checks.iter().find(|check| check.id == "login").unwrap();
        assert_eq!(login.detail.as_deref(), Some("app"), "made in Atlas");
    }

    /// Cancel answers at once while the checks still run, so nothing the press would have done may
    /// follow: no page, and no change to the folder a chat signs in with.
    #[cfg(unix)]
    #[test]
    fn a_cancelled_press_changes_nothing() {
        let _one = acp::isolation::TEST_ATTEMPTS
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let (base, home, app) = fresh_dirs("sign-in-cancelled");
        let (cli, opened) = (base.join("claude"), base.join("opened"));
        crate::test_program::write_stand_in(&cli, &format!("/usr/bin/touch {}", opened.display()));
        let folder = app.join("agent-config").join("claude-acp");
        let mut c = ctx(&app, Some(&home));
        c.cli = Some(&cli);
        let pressed = acp::isolation::SignInPress::now(&folder);
        assert_eq!(acp::isolation::stop_sign_in(), Ok(()));
        let answer = repair(&c, "login", Some(pressed));
        assert_eq!(answer, Err("repair-failed:sign-in".to_string()));
        assert!(!opened.exists() && !folder.exists());
    }

    #[test]
    fn a_prepared_codex_folder_reports_its_own_settings_and_login_link_as_fine() {
        let (base, home, app) = fresh_dirs("codex");
        std::fs::create_dir_all(home.join(".codex")).unwrap();
        std::fs::write(home.join(".codex").join("auth.json"), "{}").unwrap();
        // A terminal Claude login beside it must not be mistaken for Codex's.
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        std::fs::write(home.join(".claude").join(".credentials.json"), "{}").unwrap();
        let mut c = ctx(&app, Some(&home));
        c.runtime_id = "codex-acp";
        prepare_for_test(&c);
        let checks = diagnose(&c);
        assert_eq!(state_of(&checks, "config-dir").map(|x| x.state), Some("ok"));
        assert_eq!(
            state_of(&checks, "credentials-link").map(|x| x.state),
            Some("ok")
        );
        assert!(
            state_of(&checks, "shadow-keychain").is_none(),
            "Codex keeps no keychain item named after the folder"
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn claude_mirrored_into_the_keychain_reports_the_taken_down_link_as_fine() {
        let (base, home, app) = fresh_dirs("mirror");
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        std::fs::write(home.join(".claude").join(".credentials.json"), "{}").unwrap();
        let mut c = ctx(&app, Some(&home));
        prepare_for_test(&c);
        // The mirror took the link down.
        let _ = std::fs::remove_file(
            app.join("agent-config")
                .join("claude-acp")
                .join(".credentials.json"),
        );
        c.shadow_present = Some(true);
        c.isolated_logged_out = Some(false);
        c.terminal_logged_in = Some(true);
        let checks = diagnose(&c);
        assert_eq!(
            state_of(&checks, "credentials-link").map(|x| x.state),
            Some("ok")
        );
        assert_eq!(
            state_of(&checks, "shadow-keychain").map(|x| x.state),
            Some("ok")
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn the_keychain_mirror_is_a_problem_only_when_it_fails_while_the_terminal_signs_in() {
        let (base, home, app) = fresh_dirs("shadow");
        let tool = base.join("claude");
        let mut c = ctx(&app, Some(&home));
        prepare_for_test(&c);
        // The tool is found and launchable, so a fix is not withheld behind a missing prerequisite.
        c.cli = Some(&tool);
        c.launcher = Some(&tool);
        c.shadow_present = Some(true);
        c.isolated_logged_out = Some(true);
        for (terminal, expected, fixable) in [
            (Some(true), "problem", true),
            (Some(false), "ok", false),
            (None, "unknown", false),
        ] {
            c.terminal_logged_in = terminal;
            let checks = diagnose(&c);
            let shadow = state_of(&checks, "shadow-keychain").unwrap();
            assert_eq!(
                (shadow.state, shadow.fixable),
                (expected, fixable),
                "terminal signed in: {terminal:?}"
            );
            // A dead terminal login is the login row's to name.
            assert_eq!(state_of(&checks, "login").map(|x| x.state), Some("problem"));
        }
        let _ = std::fs::remove_dir_all(&base);
    }
}
