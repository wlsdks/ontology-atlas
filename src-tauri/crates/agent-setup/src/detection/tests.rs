use super::*;
use crate::test_support::{empty_dirs, probe_with, test_bin, test_path_env};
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
    let disk = Disk {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
    };

    let path = std::env::join_paths([PathBuf::from("/usr/bin"), PathBuf::from("/bin")]).unwrap();
    let out = detect_runtimes(Some(Path::new("/home/me")), Some(&path), &disk, None, None);

    let claude = out.iter().find(|r| r.id == "claude-acp").unwrap();
    assert_eq!(claude.state, "login-unknown", "must be found outside PATH");
    assert_eq!(
        claude.cli_path.as_deref(),
        Some("/home/me/.local/bin/claude")
    );
    let codex = out.iter().find(|r| r.id == "codex-acp").unwrap();
    assert_eq!(codex.state, "login-unknown");
}

#[test]
fn missing_cli_and_missing_node_are_different_answers() {
    let of_gemini = |files: &[PathBuf]| {
        let files: HashSet<PathBuf> = files.iter().cloned().collect();
        let dirs = empty_dirs();
        let (is_exec, list, read) = probe_with(&files, &dirs);
        let disk = Disk {
            is_executable: &is_exec,
            list_dir: &list,
            read_text: &read,
        };
        let path_env = test_path_env();
        let out = detect_runtimes(None, Some(path_env.as_os_str()), &disk, None, None);
        let gemini = out.into_iter().find(|r| r.id == "gemini").unwrap();
        (gemini.state, gemini.cli_path)
    };
    // A missing CLI wins because its next step is clearer.
    assert_eq!(of_gemini(&[]), ("cli-missing".to_string(), None));
    let gemini = test_bin("gemini");
    let found = Some(gemini.to_string_lossy().to_string());
    assert_eq!(
        of_gemini(std::slice::from_ref(&gemini)),
        ("node-missing".to_string(), found.clone())
    );
    assert_eq!(
        of_gemini(&[gemini, test_bin("npx")]),
        ("ready".to_string(), found)
    );
}

/// Without a known CLI name, never "ready". No count is pinned; the list grows.
#[test]
fn we_do_not_call_a_runtime_ready_when_we_never_checked_for_it() {
    let mut files: HashSet<PathBuf> = HashSet::new();
    files.insert(test_bin("npx"));
    let path_env = test_path_env();
    let dirs = empty_dirs();
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let disk = Disk {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
    };
    let out = detect_runtimes(None, Some(path_env.as_os_str()), &disk, None, None);

    for status in &out {
        let agent = listed_agents().iter().find(|a| a.id == status.id).unwrap();
        if agent.command().is_none() {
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

/// The screen tells a person to start such a copy by its path, so the person's own program must never read as one.
#[test]
fn a_program_in_the_apps_own_folder_is_told_from_the_persons_own() {
    let managed = test_bin("app-data").join("managed-node").join("bin");
    let files: HashSet<PathBuf> = [managed.join("grok"), test_bin("muse")].into();
    let path_env = test_path_env();
    let dirs = empty_dirs();
    let (is_exec, list, read) = probe_with(&files, &dirs);
    let disk = Disk {
        is_executable: &is_exec,
        list_dir: &list,
        read_text: &read,
    };
    let out = detect_runtimes(
        None,
        Some(path_env.as_os_str()),
        &disk,
        Some(&managed),
        None,
    );
    let of = |id: &str| out.iter().find(|r| r.id == id).unwrap();
    assert!(of("grok-build").cli_path.is_some() && of("grok-build").cli_in_app);
    assert!(of("muse-code").cli_path.is_some() && !of("muse-code").cli_in_app);
}
