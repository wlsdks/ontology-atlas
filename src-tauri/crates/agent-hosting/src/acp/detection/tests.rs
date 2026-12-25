use super::*;
use crate::acp::detection::login_probe::LOGIN_PROBE;
#[cfg(not(windows))]
use crate::acp::test_support::npx_package;
use crate::acp::test_support::{empty_dirs, probe_with, test_bin, test_path_env};
use std::collections::HashSet;

#[cfg(not(windows))]
#[test]
fn detects_a_runtime_that_lives_only_under_nvm() {
    // codex and npx under nvm, claude in ~/.local/bin: both outside a GUI app's PATH.
    let files: HashSet<PathBuf> = [
        "/home/me/.nvm/versions/node/v24.16.0/bin/npx",
        "/home/me/.nvm/versions/node/v24.16.0/bin/codex",
        "/home/me/.local/bin/claude",
    ]
    .iter()
    .map(PathBuf::from)
    .collect();
    let mut dirs = empty_dirs();
    dirs.insert(
        PathBuf::from("/home/me/.nvm/versions/node"),
        vec!["v24.16.0".into()],
    );
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, _| Some(true),
    };

    let path = std::env::join_paths([PathBuf::from("/usr/bin"), PathBuf::from("/bin")]).unwrap();
    let out = detect_runtimes(Some(Path::new("/home/me")), Some(&path), &probe, None, None);

    let claude = out.iter().find(|r| r.id == "claude-acp").unwrap();
    assert_eq!(claude.state, "login-unknown", "must be found outside PATH");
    assert_eq!(
        claude.cli_path.as_deref(),
        Some("/home/me/.local/bin/claude")
    );
    assert_eq!(
        claude.adapter_path.as_deref(),
        Some("/home/me/.nvm/versions/node/v24.16.0/bin/npx"),
        "without an installed adapter, launch through npx"
    );
    assert_eq!(
        claude.adapter_package.as_deref(),
        Some(npx_package("claude-acp")),
        "detection must return the package pinned in the registry"
    );

    let codex = out.iter().find(|r| r.id == "codex-acp").unwrap();
    assert_eq!(codex.state, "ready");
}

#[test]
fn missing_cli_and_missing_node_are_different_answers() {
    let mut files: HashSet<PathBuf> = HashSet::new();
    let dirs = empty_dirs();

    {
        let (is_exec, list, read) = probe_with(&files, &dirs);
        let probe = FsProbe {
            is_executable: &is_exec,
            list_dir: &list,
            read_text: &read,
            login_ok: &|_, _, _, _| None,
        };
        let out = detect_runtimes(None, None, &probe, None, None);
        let claude = out.iter().find(|r| r.id == "claude-acp").unwrap();
        assert_eq!(
            claude.state, "cli-missing",
            "a missing CLI wins because its next step is clearer"
        );
    }

    files.insert(test_bin("claude"));
    let path_env = test_path_env();
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, _| None,
    };
    let out = detect_runtimes(None, Some(path_env.as_os_str()), &probe, None, None);
    let claude = out.iter().find(|r| r.id == "claude-acp").unwrap();
    assert_eq!(claude.state, "node-missing");
    assert_eq!(
        claude.cli_path,
        Some(test_bin("claude").to_string_lossy().to_string())
    );
}

/// Installed is not signed in; `ready` must wait for the login probe.
#[test]
fn installed_but_not_logged_in_is_not_ready() {
    let mut files: HashSet<PathBuf> = HashSet::new();
    files.insert(test_bin("codex"));
    files.insert(test_bin("npx"));
    let path_env = test_path_env();
    let dirs = empty_dirs();
    let (is_exec, list, read) = probe_with(&files, &dirs);

    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, _| Some(true),
    };
    let out = detect_runtimes(None, Some(path_env.as_os_str()), &probe, None, None);
    let codex = out.iter().find(|r| r.id == "codex-acp").unwrap();
    assert_eq!(codex.state, "ready");

    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, _| Some(false),
    };
    let out = detect_runtimes(None, Some(path_env.as_os_str()), &probe, None, None);
    let codex = out.iter().find(|r| r.id == "codex-acp").unwrap();
    assert_eq!(
        codex.state, "login-needed",
        "an installed but signed-out CLI must not report ready",
    );

    // Unknown is neither signed out nor ready.
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, _| None,
    };
    let out = detect_runtimes(None, Some(path_env.as_os_str()), &probe, None, None);
    let codex = out.iter().find(|r| r.id == "codex-acp").unwrap();
    assert_eq!(
        codex.state, "login-unknown",
        "an unanswered probe is neither signed out nor ready",
    );
}

/// The terminal's Claude is another sign-in than the chats', so its answer is never asked for, and
/// Claude is not called ready on it.
#[test]
fn the_terminals_claude_is_not_asked() {
    let files: HashSet<PathBuf> = [test_bin("claude"), test_bin("npx")].into();
    let path_env = test_path_env();
    let dirs = empty_dirs();
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|runtime_id, _, _, _| panic!("{runtime_id} was asked as the terminal has it"),
    };
    let out = detect_runtimes(None, Some(path_env.as_os_str()), &probe, None, None);
    let claude = out.iter().find(|r| r.id == "claude-acp").unwrap();
    assert_eq!(claude.state, "login-unknown");
}

/// `login-unknown` still carries CLI and adapter paths.
#[test]
fn an_unknown_login_still_leaves_the_tool_launchable() {
    let mut files: HashSet<PathBuf> = HashSet::new();
    files.insert(test_bin("npx"));
    files.insert(test_bin("claude"));
    let path_env = test_path_env();
    let dirs = empty_dirs();
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, _| None,
    };
    let out = detect_runtimes(None, Some(path_env.as_os_str()), &probe, None, None);
    let claude = out.iter().find(|r| r.id == "claude-acp").unwrap();
    assert_eq!(claude.state, "login-unknown");
    assert!(
        claude.cli_path.is_some(),
        "the detected CLI path must be kept"
    );
    assert!(
        claude.adapter_path.is_some(),
        "the adapter path must be kept"
    );
}

/// Never-measured runtimes stay `cli-unknown`; only asked ones can be `login-unknown`.
#[test]
fn we_never_asked_is_not_we_could_not_tell() {
    let mut files: HashSet<PathBuf> = HashSet::new();
    files.insert(test_bin("npx"));
    let path_env = test_path_env();
    let dirs = empty_dirs();
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, _| None,
    };
    let out = detect_runtimes(None, Some(path_env.as_os_str()), &probe, None, None);
    assert!(
        out.iter().all(|s| s.state != "login-unknown"),
        "marked sign-in unknown on a runner that was never probed",
    );
}

#[test]
fn we_only_ask_about_runtimes_we_measured() {
    use std::cell::RefCell;
    let asked: RefCell<Vec<String>> = RefCell::new(Vec::new());
    let mut files: HashSet<PathBuf> = HashSet::new();
    files.insert(test_bin("npx"));
    for (id, _) in LOGIN_PROBE {
        let cli = registry()
            .iter()
            .find(|a| &a.id == id)
            .and_then(|a| a.cli.clone())
            .unwrap();
        files.insert(test_bin(&cli));
    }
    files.insert(test_bin("gemini"));
    let path_env = test_path_env();

    let dirs = empty_dirs();
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, path: &Path, _, _| {
            asked.borrow_mut().push(path.to_string_lossy().to_string());
            Some(true)
        },
    };
    detect_runtimes(None, Some(path_env.as_os_str()), &probe, None, None);

    let asked = asked.borrow();
    assert_eq!(
        asked.len(),
        LOGIN_PROBE.len(),
        "probe count differs from the table: {asked:?}"
    );
    assert!(
        !asked.iter().any(|p| Path::new(p)
            .file_name()
            .is_some_and(|name| name == "gemini")),
        "probed a tool whose status argument was never measured",
    );
}

/// The probe gets the launch PATH, or the `claude` wrapper misses node and reads as signed out.
#[test]
fn login_probe_gets_the_same_path_we_launch_with() {
    use std::cell::RefCell;

    let seen: RefCell<Vec<String>> = RefCell::new(Vec::new());
    let mut files: HashSet<PathBuf> = HashSet::new();
    for (id, _) in LOGIN_PROBE {
        let cli = registry()
            .iter()
            .find(|a| &a.id == id)
            .and_then(|a| a.cli.clone())
            .unwrap();
        files.insert(PathBuf::from(format!("/nvm/bin/{cli}")));
    }

    let dirs = empty_dirs();
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let path_env = std::env::join_paths([PathBuf::from("/nvm/bin")]).unwrap();
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, child_path: &str| {
            seen.borrow_mut().push(child_path.to_string());
            Some(true)
        },
    };
    detect_runtimes(None, Some(path_env.as_os_str()), &probe, None, None);

    let seen = seen.borrow();
    assert!(!seen.is_empty(), "no tool was probed");
    assert!(
        seen.iter().all(|p| p.contains("/nvm/bin")),
        "the detected location was not passed to the child: {seen:?}",
    );
}

/// Without a known CLI name, never "ready". No count is pinned; the registry grows.
#[test]
fn we_do_not_call_a_runtime_ready_when_we_never_checked_for_it() {
    let mut files: HashSet<PathBuf> = HashSet::new();
    files.insert(test_bin("npx"));
    let path_env = test_path_env();
    let dirs = empty_dirs();
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, _| None,
    };
    let out = detect_runtimes(None, Some(path_env.as_os_str()), &probe, None, None);

    for status in &out {
        let agent = registry().iter().find(|a| a.id == status.id).unwrap();
        if agent.cli.is_none() {
            // A launch reason such as `binary-missing` is fine; only "ready" is wrong.
            assert_ne!(
                status.state, "ready",
                "{}: reports ready without knowing its wrapped CLI",
                status.id,
            );
        } else {
            assert_eq!(status.state, "cli-missing", "{}", status.id);
        }
    }

    assert_eq!(
        out.iter().filter(|s| s.state == "ready").count(),
        0,
        "a machine with no known CLI reports ready",
    );
    // Guards against running over an empty set.
    assert!(
        out.iter().filter(|s| s.state == "cli-unknown").count() > 0,
        "cli-unknown must be non-zero for this check to guard anything",
    );
}

#[test]
fn an_installed_adapter_wins_over_npx() {
    let files: HashSet<PathBuf> = ["claude", "claude-agent-acp", "npx"]
        .iter()
        .map(|name| test_bin(name))
        .collect();
    let path_env = test_path_env();
    let dirs = empty_dirs();
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, _| Some(true),
    };
    let out = detect_runtimes(None, Some(path_env.as_os_str()), &probe, None, None);
    let claude = out.iter().find(|r| r.id == "claude-acp").unwrap();
    assert_eq!(claude.state, "login-unknown");
    assert_eq!(
        claude.adapter_path,
        Some(test_bin("claude-agent-acp").to_string_lossy().to_string()),
        "the installed adapter must be found"
    );
}

/// The screen tells a person to start such a copy by its path, so the person's own program must never read as one.
#[test]
fn a_program_in_the_apps_own_folder_is_told_from_the_persons_own() {
    let managed = test_bin("app-data").join("managed-node").join("bin");
    let files: HashSet<PathBuf> = [managed.join("grok"), test_bin("muse")].into();
    let path_env = test_path_env();
    let dirs = empty_dirs();
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let probe = FsProbe {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
        login_ok: &|_, _, _, _| None,
    };
    let out = detect_runtimes(
        None,
        Some(path_env.as_os_str()),
        &probe,
        Some(&managed),
        None,
    );
    let of = |id: &str| out.iter().find(|r| r.id == id).unwrap();
    assert!(of("grok-build").cli_path.is_some() && of("grok-build").cli_in_app);
    assert!(of("muse-code").cli_path.is_some() && !of("muse-code").cli_in_app);
}
