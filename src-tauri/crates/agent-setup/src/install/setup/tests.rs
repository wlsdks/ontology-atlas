use super::*;
use crate::install::{cli, node};
use std::path::PathBuf;

/// A computer made of folders: a home, a system bin on PATH, and the app's data folder. Only
/// files under its root count as programs, so the test machine's own Node never answers.
struct Computer {
    _root: tempfile::TempDir,
    root: PathBuf,
    home: PathBuf,
    system_bin: PathBuf,
    app_data: PathBuf,
}

impl Computer {
    fn new() -> Self {
        let root_dir = tempfile::tempdir().expect("a temporary folder");
        let root = root_dir.path().to_path_buf();
        let home = root.join("home");
        let system_bin = root.join("system-bin");
        let app_data = root.join("app-data");
        for dir in [&home, &system_bin] {
            std::fs::create_dir_all(dir).unwrap();
        }
        Self {
            _root: root_dir,
            root,
            home,
            system_bin,
            app_data,
        }
    }

    #[expect(
        clippy::unused_self,
        reason = "a step of the fixture, called on it like the others"
    )]
    fn put_program(&self, dir: &Path, name: &str) {
        std::fs::create_dir_all(dir).unwrap();
        std::fs::write(dir.join(exe_name(name)), b"").unwrap();
    }

    fn with_search<T>(&self, ask: impl FnOnce(&ProgramSearch<'_>) -> T) -> T {
        let is_executable = |path: &Path| path.starts_with(&self.root) && path.is_file();
        let list_dir = |path: &Path| {
            if !path.starts_with(&self.root) {
                return Vec::new();
            }
            std::fs::read_dir(path).map_or_default(|entries| {
                entries
                    .flatten()
                    .map(|entry| entry.file_name().to_string_lossy().into_owned())
                    .collect()
            })
        };
        let read_text = |path: &Path| std::fs::read_to_string(path).ok();
        let path_env = std::env::join_paths([&self.system_bin]).unwrap();
        ask(&ProgramSearch {
            home: Some(&self.home),
            path_env: Some(&path_env),
            app_data: &self.app_data,
            disk: &Disk {
                is_executable: &is_executable,
                list_dir: &list_dir,
                read_text: &read_text,
            },
        })
    }

    fn remove_for(
        &self,
        runtime_id: &str,
    ) -> Result<Option<remove::NodeKept>, crate::not_cleared::Why> {
        let wait = std::time::Duration::from_secs(3);
        self.with_search(|search| remove::remove_setup(runtime_id, search, wait))
    }

    fn remove(&self) -> Result<Option<remove::NodeKept>, crate::not_cleared::Why> {
        self.remove_for("claude-acp")
    }

    fn facts(&self) -> Facts {
        self.with_search(|search| facts("claude-acp", search))
            .unwrap()
    }

    fn atlas_installed(&self) -> bool {
        self.facts().atlas_installed
    }

    /// Atlas's own Node.js and Claude Code, as Install leaves them.
    fn install(&self) {
        std::fs::create_dir_all(
            node::managed_node_root(&self.app_data)
                .join(node::MANAGED_NODE_VERSION)
                .join("x/bin"),
        )
        .unwrap();
        self.put_package("@anthropic-ai/claude-code");
        self.put_program(&cli::managed_cli_bin_dir(&self.app_data), "claude");
    }

    fn put_package(&self, name: &str) {
        let modules = npm_modules(&self.app_data);
        std::fs::create_dir_all(modules.join(name)).unwrap();
    }
}

fn npm_modules(app_data: &Path) -> PathBuf {
    cli::System::HERE.modules_dir(&cli::managed_cli_prefix(app_data))
}

fn exe_name(name: &str) -> String {
    if cfg!(windows) && name != "node" {
        format!("{name}.cmd")
    } else if cfg!(windows) {
        "node.exe".to_string()
    } else {
        name.to_string()
    }
}

/// Older copies of Atlas's Node.js are Atlas's to remove, also where the new one stays for
/// another agent.
#[test]
fn remove_takes_older_node_copies_and_leaves_the_one_another_agent_runs_on() {
    let computer = Computer::new();
    computer.install();
    computer.put_package("@openai/codex");
    computer.remove().unwrap();
    assert!(!computer.atlas_installed());
    let root = node::managed_node_root(&computer.app_data);
    std::fs::create_dir_all(root.join("v24.1.0/x/bin")).unwrap();
    assert!(computer.atlas_installed() && computer.facts().removes.node);
    computer.remove().unwrap();
    assert!(!root.join("v24.1.0").exists() && root.join(node::MANAGED_NODE_VERSION).exists());
    assert!(!computer.atlas_installed());
}

/// Its files stay under the running program, everything else goes, and the page says the true
/// reason. The next Remove takes it once the program ended.
#[cfg(unix)]
#[test]
fn remove_says_that_a_node_copy_in_use_stayed() {
    let computer = Computer::new();
    computer.install();
    let root = node::managed_node_root(&computer.app_data);
    let old = root.join("v24.1.0");
    let bin = old.join("x/bin");
    std::fs::create_dir_all(&bin).unwrap();
    test_git_settings::place_program(&bin.join("node"));
    let mut command = std::process::Command::new(bin.join("node"));
    machine_calls::no_console::hide_console(&mut command);
    command.stdout(std::process::Stdio::null());
    let mut running = command.stdin(std::process::Stdio::piped()).spawn().unwrap();
    let kept = computer.remove();
    let still_offered = computer.facts().removes.node;
    running.kill().unwrap();
    running.wait().unwrap();
    assert_eq!(kept, Ok(Some(remove::NodeKept::InUse)));
    assert!(bin.join("node").exists() && still_offered);
    assert!(!root.join(node::MANAGED_NODE_VERSION).exists());
    assert!(!cli::managed_cli_prefix(&computer.app_data).exists());
    assert_eq!(computer.remove(), Ok(None));
    assert!(!root.exists());
}

/// Atlas ended while npm wrote. What that run left is Atlas's to remove, also beside another agent.
#[test]
fn remove_takes_what_an_unfinished_install_left() {
    let computer = Computer::new();
    computer.put_package("@openai/codex");
    let cut_off = cli::AgentPackage::of("claude-acp", &computer.app_data)
        .unwrap()
        .begin()
        .unwrap();
    let program = cut_off.program_path();
    std::mem::forget(cut_off);
    computer.put_package("@anthropic-ai/claude-code");
    assert!(
        computer.facts().removes.program,
        "npm had not placed the program yet"
    );
    std::fs::write(&program, b"").unwrap();
    let retired = npm_modules(&computer.app_data).join("@anthropic-ai/.claude-code-a1B2c3");
    std::fs::create_dir_all(&retired).unwrap();
    assert!(computer.atlas_installed() && cli::is_unfinished(&program));
    computer.remove().unwrap();
    assert!(!program.exists() && !cli::is_unfinished(&program));
    assert!(!retired.exists(), "npm's old copy of the package stayed");
    assert!(!computer.atlas_installed());
}

/// Nor is it told as one that Atlas installed, on which a conversation would have to end.
#[test]
fn no_program_of_the_person_s_is_deleted_by_remove() {
    for (runtime, command, package) in [
        ("claude-acp", "claude", "@anthropic-ai/claude-code"),
        ("codex-acp", "codex", "@openai/codex"),
    ] {
        let computer = Computer::new();
        let app = &computer.app_data;
        let theirs = [
            computer.home.join(".local/bin").join(command),
            computer
                .home
                .join(".local/lib/node_modules")
                .join(package)
                .join("cli.js"),
            computer.home.join(format!(".{command}/sign-in")),
        ];
        for file in &theirs {
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, b"theirs").unwrap();
        }
        assert_eq!(remove::InstalledByAtlas::find(runtime, app), None);
        let installed = npm_modules(app).join(package);
        std::fs::create_dir_all(&installed).unwrap();
        let found = remove::InstalledByAtlas::find(runtime, app).unwrap();
        assert_eq!(found.command, command);
        assert_eq!(
            found.folders,
            [confined_files::real_path(&installed).unwrap()]
        );
        // Remove is refused whole for an agent whose sign-in is only the person's.
        let is_removed = runtime == "claude-acp";
        assert_eq!(computer.remove_for(runtime).is_ok(), is_removed);
        assert_eq!(installed.exists(), !is_removed);
        for file in &theirs {
            assert_eq!(
                std::fs::read(file).unwrap(),
                b"theirs",
                "{}",
                file.display()
            );
        }
    }
}

/// Acceptance 5: Remove deletes the app's folders and its sign-in, and leaves the terminal's
/// Claude Code and its login as they were.
#[test]
fn remove_deletes_the_app_folders_and_leaves_a_terminal_claude() {
    let computer = Computer::new();
    let terminal_claude = computer.home.join(".local/bin/claude");
    let terminal_login = computer.home.join(".claude/.credentials.json");
    for file in [&terminal_claude, &terminal_login] {
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, b"theirs").unwrap();
    }
    let app = &computer.app_data;
    let node_bin = node::managed_node_root(app).join("v1/x/bin");
    let package = npm_modules(app).join("@anthropic-ai/claude-code");
    let sign_in = app.join("agent-config/claude-acp");
    for dir in [&node_bin, &package, &sign_in] {
        std::fs::create_dir_all(dir).unwrap();
    }
    std::fs::create_dir_all(cli::managed_cli_bin_dir(app)).unwrap();
    std::fs::write(cli::managed_cli_bin_dir(app).join("claude"), b"").unwrap();
    let undo_copy = app.join("agent-undo/turn/note.md");
    std::fs::create_dir_all(undo_copy.parent().unwrap()).unwrap();
    std::fs::write(&undo_copy, b"as it was").unwrap();

    computer.remove().unwrap();

    assert_eq!(std::fs::read(&undo_copy).unwrap(), b"as it was");
    assert!(!node::managed_node_root(app).exists());
    assert!(!cli::managed_cli_prefix(app).exists());
    assert!(!sign_in.exists());
    assert_eq!(std::fs::read(&terminal_claude).unwrap(), b"theirs");
    assert_eq!(std::fs::read(&terminal_login).unwrap(), b"theirs");
    // Removing twice is not an error.
    computer.remove().unwrap();
}

#[test]
fn remove_keeps_another_agent_installed_in_the_same_prefix() {
    let computer = Computer::new();
    let modules = npm_modules(&computer.app_data);
    std::fs::create_dir_all(modules.join("@anthropic-ai/claude-code")).unwrap();
    std::fs::create_dir_all(modules.join("@openai/codex")).unwrap();
    computer.remove().unwrap();
    assert!(modules.join("@openai/codex").exists());
    assert!(!modules.join("@anthropic-ai/claude-code").exists());
}

/// Atlas's Node.js is not Claude's alone: another agent installed beside it runs on it, and so does
/// one the person installed that starts through npx on a computer with no other Node.js. A Node.js
/// that stays for them is not a reason to go on offering Remove.
#[test]
fn remove_keeps_node_while_another_agent_runs_on_it() {
    let beside = Computer::new();
    beside.put_package("@openai/codex");
    let on_npx = Computer::new();
    on_npx.put_program(&on_npx.system_bin, "gemini");
    for (computer, agent) in [(beside, "codex-acp"), (on_npx, "gemini")] {
        computer.install();
        assert!(computer.atlas_installed());
        assert!(
            !computer.facts().removes.node,
            "a Node.js that stays is named"
        );
        assert_eq!(
            computer.remove().unwrap(),
            Some(remove::NodeKept::AnotherAgent {
                runtime_id: agent.to_string()
            })
        );
        assert!(node::managed_node_root(&computer.app_data).exists());
        assert!(
            !cli::managed_cli_bin_dir(&computer.app_data)
                .join(exe_name("claude"))
                .exists()
        );
        assert!(!computer.atlas_installed(), "Remove is offered for nothing");
    }
}

/// An agent that has another Node.js, or does not start through npx, does not need Atlas's.
#[test]
fn remove_deletes_node_when_no_other_agent_runs_on_it() {
    let own_node = Computer::new();
    for program in ["gemini", "node", "npx"] {
        own_node.put_program(&own_node.system_bin, program);
    }
    let no_npx = Computer::new();
    no_npx.put_program(&no_npx.system_bin, "goose");
    for computer in [own_node, no_npx] {
        computer.install();
        computer.remove().unwrap();
        assert!(!node::managed_node_root(&computer.app_data).exists());
    }
}

/// The person installed Claude Code themselves; Atlas only keeps a sign-in for it. That is what
/// Remove deletes, so it is offered, whether they signed in here or a chat copied the terminal's.
#[test]
fn a_sign_in_alone_is_something_to_remove() {
    let computer = Computer::new();
    computer.put_program(&computer.system_bin, "claude");
    assert!(!computer.atlas_installed());
    let folder = computer.app_data.join("agent-config/claude-acp");
    std::fs::create_dir_all(folder.join("projects")).unwrap();
    assert!(!computer.atlas_installed(), "kept chats are not removable");
    for login in [".credentials.json", ".atlas-signed-in-here"] {
        std::fs::write(folder.join(login), b"{}").unwrap();
        assert!(computer.atlas_installed(), "{login}");
        computer.remove().unwrap();
        assert!(!computer.atlas_installed(), "{login}");
        assert!(folder.join("projects").exists());
    }
}

/// The page names only what goes, and an agent whose sign-in was never Atlas's has nothing to go.
#[test]
fn the_facts_say_what_remove_would_take() {
    #[cfg(target_os = "macos")]
    let _keychain = crate::isolation::test_keychain::KeychainStandIn::install(&[]);
    let computer = Computer::new();
    let nothing = Facts {
        program: false,
        atlas_installed: false,
        removes: Removes {
            program: false,
            node: false,
            sign_in: KeptSignIn::None,
        },
    };
    assert_eq!(computer.facts(), nothing);
    assert_eq!(
        computer.with_search(|search| facts("codex-acp", search)),
        None
    );

    computer.install();
    let folder = computer.app_data.join("agent-config/claude-acp");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join(".credentials.json"), b"{}").unwrap();
    let all = Facts {
        program: true,
        atlas_installed: true,
        removes: Removes {
            program: true,
            node: true,
            sign_in: KeptSignIn::App,
        },
    };
    assert_eq!(computer.facts(), all);

    computer.remove().unwrap();
    assert_eq!(computer.facts(), nothing);
}

/// A file one press could not delete is offered to the next, though program and sign-in are gone.
#[test]
fn what_a_press_left_behind_can_be_removed_again() {
    let computer = Computer::new();
    let folder = computer.app_data.join("agent-config/claude-acp");
    std::fs::create_dir_all(folder.join("cache")).unwrap();
    assert!(computer.atlas_installed());
    computer.remove().unwrap();
    assert!(!computer.atlas_installed());
}

/// A locked keychain says nothing. On a computer where Atlas never put anything, that is no reason
/// to offer Remove.
#[cfg(target_os = "macos")]
#[test]
fn a_silent_keychain_alone_offers_nothing_to_remove() {
    let computer = Computer::new();
    let _keychain = crate::isolation::test_keychain::KeychainStandIn::locked();
    assert_eq!(computer.facts().removes.sign_in, KeptSignIn::Unknown);
    assert!(!computer.atlas_installed());
    let folder = computer.app_data.join("agent-config/claude-acp");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("settings.json"), b"{}").unwrap();
    assert!(computer.atlas_installed());
}

/// The sign-in is deleted first. While it may still be stored, the programs stay too, the press
/// fails, and Remove stays on offer.
#[cfg(target_os = "macos")]
#[test]
fn a_sign_in_the_keychain_keeps_fails_remove_and_keeps_the_programs() {
    let computer = Computer::new();
    computer.install();
    let _keychain = crate::isolation::test_keychain::KeychainStandIn::locked();
    let kept = computer.remove().unwrap_err();
    let kept = serde_json::to_value(kept).unwrap();
    assert_eq!(kept["code"], "signInKept");
    assert_eq!(kept["by"], "keychain");
    assert!(node::managed_node_root(&computer.app_data).exists());
    assert!(
        cli::managed_cli_bin_dir(&computer.app_data)
            .join("claude")
            .exists()
    );
    assert!(computer.atlas_installed());
}
