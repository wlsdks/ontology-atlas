use super::run::{Effects, Progress, run_plan};
use super::*;
use crate::acp::install::adapter::{FetchPlan, fetch_command};
use crate::acp::install::child_run::ChildFailure;
use crate::acp::install::disk::Volume;
use crate::acp::install::failure::{Disk, InstallError, Program, Reason, Server};
use std::cell::RefCell;
use std::process::Command;
use std::sync::atomic::AtomicBool;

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

    fn with_probe<T>(&self, ask: impl FnOnce(&FsProbe<'_>, &OsStr) -> T) -> T {
        let root = self.root.clone();
        let is_executable = move |path: &Path| path.starts_with(&root) && path.is_file();
        let list_dir = |path: &Path| {
            std::fs::read_dir(path).map_or_default(|entries| {
                entries
                    .flatten()
                    .map(|entry| entry.file_name().to_string_lossy().into_owned())
                    .collect()
            })
        };
        let read_text = |path: &Path| std::fs::read_to_string(path).ok();
        let login = |_: &str, _: &Path, _: &[&str], _: &str| None;
        let probe = FsProbe {
            is_executable: &is_executable,
            list_dir: &list_dir,
            read_text: &read_text,
            login_ok: &login,
        };
        let path_env = std::env::join_paths([&self.system_bin]).unwrap();
        ask(&probe, &path_env)
    }

    fn plan(
        &self,
        runtime_id: &str,
        artifact: Option<node::ManagedNodeArtifact>,
        signed_in: bool,
    ) -> Result<Plan, InstallError> {
        let answer = move |_: &Path, _: &str| {
            if signed_in {
                CurrentLogin::Terminal
            } else {
                CurrentLogin::SignedOut
            }
        };
        self.with_probe(|probe, path_env| {
            plan(&Inputs {
                runtime_id,
                home: Some(&self.home),
                path_env: Some(path_env),
                app_data: &self.app_data,
                probe,
                sign_in: &answer,
                node_artifact: artifact,
            })
        })
    }

    fn remove(&self) -> Result<(), remove::RemoveError> {
        self.with_probe(|probe, path_env| {
            remove::remove_setup(
                "claude-acp",
                Some(&self.home),
                Some(path_env),
                &self.app_data,
                probe,
            )
        })
    }

    /// A computer with a Node.js of the person's own, so only npm's steps are left.
    fn with_node() -> Self {
        let computer = Self::new();
        for name in ["node", "npm", "npx"] {
            computer.put_program(&computer.system_bin, name);
        }
        computer
    }

    fn claude_plan(&self) -> Plan {
        self.plan("claude-acp", node::MANAGED_NODE, false).unwrap()
    }

    fn atlas_installed(&self) -> bool {
        self.plan("claude-acp", node::MANAGED_NODE, false)
            .unwrap()
            .facts
            .atlas_installed
    }

    /// Atlas's own Node.js and Claude Code, as Install leaves them.
    fn install(&self) {
        std::fs::create_dir_all(node::managed_node_root(&self.app_data).join("v1/x/bin")).unwrap();
        self.put_package("@anthropic-ai/claude-code");
        self.put_program(&cli::managed_cli_bin_dir(&self.app_data), "claude");
    }

    fn put_package(&self, name: &str) {
        let modules = cli::managed_cli_prefix(&self.app_data).join("lib/node_modules");
        std::fs::create_dir_all(modules.join(name)).unwrap();
    }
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

fn kinds(plan: &Plan) -> Vec<StepKind> {
    plan.steps.iter().map(|step| step.kind).collect()
}

/// A pinned-looking artifact for this platform; its hash is the test archive's. The tests that
/// unpack a real archive run where `tar` does, so Windows has no caller.
#[cfg(unix)]
fn artifact_for(sha256: &str) -> node::ManagedNodeArtifact {
    node::ManagedNodeArtifact {
        platform: "test-platform",
        filename: "node-test.tar.gz",
        sha256: Box::leak(sha256.to_string().into_boxed_str()),
        bytes: 1_000,
    }
}

/// What a real Install would do to the folders, with every command and download recorded.
struct Recorder {
    archive: RefCell<Vec<u8>>,
    /// Room on the disk of the app's folder, and on another disk that holds npm's cache.
    free: Option<u64>,
    cache_disk_free: Option<u64>,
    /// Fails the npm step with this line, as npm prints it.
    npm_fails: Option<&'static str>,
    /// Another agent, installed from its own row while npm runs.
    neighbour: bool,
    /// What npm wrote does not start.
    does_not_start: bool,
    /// The download stops after a few bytes, as a dropped connection does.
    drops: bool,
    ran: RefCell<Vec<String>>,
}

impl Recorder {
    fn new(archive: Vec<u8>) -> Self {
        Self {
            archive: RefCell::new(archive),
            free: None,
            cache_disk_free: None,
            npm_fails: None,
            neighbour: false,
            does_not_start: false,
            drops: false,
            ran: RefCell::new(Vec::new()),
        }
    }
}

impl Effects for Recorder {
    fn volume(&self, at: &Path) -> Option<Volume> {
        let of = |id: &str, free| Volume {
            id: id.into(),
            free,
        };
        if at.components().any(|part| part.as_os_str() == "_npx")
            && let Some(free) = self.cache_disk_free
        {
            return Some(of("cache", free));
        }
        self.free.map(|free| of("app", free))
    }

    fn starts(&self, _: &Path) -> bool {
        !self.does_not_start
    }

    fn download(
        &self,
        url: &str,
        to: &Path,
        _: u64,
        _: &AtomicBool,
        received: &dyn Fn(u64),
    ) -> Result<(), InstallError> {
        self.ran.borrow_mut().push(shown_line(&Action::Download {
            url: url.to_string(),
            to: to.to_path_buf(),
        }));
        let bytes = self.archive.borrow();
        if self.drops {
            std::fs::write(to, &bytes[..bytes.len() / 2]).unwrap();
            return Err(Reason::Dropped {
                server: Server::Nodejs,
            }
            .into());
        }
        std::fs::write(to, &*bytes).unwrap();
        received(bytes.len() as u64);
        Ok(())
    }

    fn run(
        &self,
        mut command: Command,
        _: &AtomicBool,
        line: &dyn Fn(&str),
    ) -> Result<(), ChildFailure> {
        let named: Vec<&str> = Vec::new();
        self.ran
            .borrow_mut()
            .push(rendered_command(&command, &named));
        let program = PathBuf::from(command.get_program());
        if program.file_stem().is_some_and(|stem| stem == "npm") {
            // npm's install: the package folder and its bin link under the prefix.
            let args: Vec<String> = command
                .get_args()
                .map(|arg| arg.to_string_lossy().into_owned())
                .collect();
            let prefix = PathBuf::from(&args[2]);
            let bin = cli::System::HERE.bin_dir(&prefix);
            let modules = cli::System::HERE.modules_dir(&prefix);
            line("npm notice");
            std::fs::create_dir_all(modules.join("@anthropic-ai/claude-code")).unwrap();
            if self.neighbour {
                std::fs::create_dir_all(modules.join("@openai/codex")).unwrap();
                std::fs::write(bin.join(exe_name("codex")), b"").unwrap();
            }
            if let Some(line) = self.npm_fails {
                return Err(ChildFailure::Exited(vec![line.to_string()]));
            }
            std::fs::write(bin.join(exe_name("claude")), b"").unwrap();
            return Ok(());
        }
        // The extract is real: the test archive is a real tarball.
        let status = command
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .map_err(|err| ChildFailure::NotStarted(err.to_string()))?;
        status
            .success()
            .then_some(())
            .ok_or_else(|| ChildFailure::Exited(Vec::new()))
    }

    fn fetch_connector(&self, plan: FetchPlan, _: &AtomicBool) -> Result<(), InstallError> {
        let command = fetch_command(&plan)?;
        self.ran.borrow_mut().push(rendered_command(&command, &[]));
        fill_entry(&plan.entry);
        Ok(())
    }
}

/// npx's cache entry as a finished fetch leaves it.
fn fill_entry(entry: &Path) {
    let bin = entry.join("node_modules/.bin");
    std::fs::create_dir_all(&bin).unwrap();
    std::fs::write(bin.join("claude-agent-acp"), b"").unwrap();
    std::fs::write(entry.join("package.json"), b"{}").unwrap();
}

/// A real `.tar.gz` holding `node-<pinned>-test-platform/bin/{node,npm,npx}`, and its sha256.
#[cfg(unix)]
fn node_archive(dir: &Path) -> (Vec<u8>, String) {
    let top = dir.join(format!("node-{}-test-platform", node::MANAGED_NODE_VERSION));
    for name in ["node", "npm", "npx"] {
        std::fs::create_dir_all(top.join("bin")).unwrap();
        std::fs::write(top.join("bin").join(name), b"#!/bin/sh\n").unwrap();
    }
    let archive = dir.join("node.tar.gz");
    let status = std::process::Command::new("/usr/bin/tar")
        .arg("-czf")
        .arg(&archive)
        .arg("-C")
        .arg(dir)
        .arg(top.file_name().unwrap())
        .status()
        .unwrap();
    assert!(status.success());
    let bytes = std::fs::read(&archive).unwrap();
    let sha = crate::library::file_hashing::hash_path(&archive).unwrap();
    (bytes, sha)
}

fn quiet(_: Progress) {}

fn nothing_installed(computer: &Computer) -> bool {
    !node::managed_node_root(&computer.app_data).exists()
        && !cli::managed_cli_prefix(&computer.app_data).exists()
}

/// Acceptance 3: every command Install starts, read back from the built command, is the line the
/// sheet showed, character for character; so is the sign-in the card runs next.
#[cfg(unix)]
#[test]
fn the_sheet_shows_what_install_runs_character_for_character() {
    let computer = Computer::new();
    let (archive, sha) = node_archive(&computer.root.join("archive"));
    let artifact = artifact_for(&sha);
    let plan = computer.plan("claude-acp", Some(artifact), false).unwrap();
    assert_eq!(
        kinds(&plan),
        vec![
            StepKind::Node,
            StepKind::Cli,
            StepKind::Connector,
            StepKind::SignIn
        ]
    );

    let recorder = Recorder::new(archive);
    run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet).expect("the install runs");

    let shown_runs: Vec<String> = plan
        .install_steps()
        .flat_map(|step| step.actions.iter())
        .filter(|action| !matches!(action, Action::CheckSha256 { .. }))
        .map(shown_line)
        .collect();
    assert_eq!(*recorder.ran.borrow(), shown_runs);

    let sign_in = plan.steps.last().unwrap();
    let Action::Run { program, env, .. } = &sign_in.actions[0] else {
        panic!("the sign-in is a command");
    };
    let built = crate::acp::isolation::sign_in_command(program, &env[0].1, &plan.path_env);
    assert_eq!(
        rendered_command(&built, &[crate::acp::isolation::SIGN_IN_FOLDER_ENV]),
        sign_in.lines()[0]
    );
    // Every program the sheet names lies in the app's own folders.
    for line in plan.install_steps().flat_map(Step::lines) {
        assert!(
            !line.contains("/usr/local") && !line.contains("homebrew"),
            "{line}"
        );
    }
}

/// A line the person saw cannot be swapped for another at run time.
#[test]
fn a_command_that_differs_from_its_line_is_refused() {
    let action = Action::Run {
        program: PathBuf::from("/app/npm"),
        args: vec!["install".to_string()],
        env: Vec::new(),
    };
    let mut command = Command::new("/app/npm");
    command.arg("install");
    assert_eq!(matches_shown(&command, &action), Ok(()));
    command.arg("--ignore-scripts=false");
    assert_eq!(
        matches_shown(&command, &action),
        Err(InstallError::failed("plan-mismatch"))
    );
}

#[test]
fn a_line_quotes_only_what_a_shell_would_split() {
    let line = shown_line(&Action::Run {
        program: PathBuf::from("/Users/a/Library/Application Support/x/npm"),
        args: vec![
            "--global".to_string(),
            "@scope/pkg@1.2.3".to_string(),
            "it's".to_string(),
        ],
        env: vec![("CLAUDE_CONFIG_DIR".to_string(), PathBuf::from("/tmp/plain"))],
    });
    assert_eq!(
        line,
        r"CLAUDE_CONFIG_DIR=/tmp/plain '/Users/a/Library/Application Support/x/npm' --global @scope/pkg@1.2.3 'it'\''s'"
    );
}

#[test]
fn node_already_here_leaves_the_program_its_connector_and_the_sign_in() {
    let computer = Computer::with_node();
    let plan = computer
        .plan("claude-acp", node::MANAGED_NODE, false)
        .unwrap();
    assert_eq!(
        kinds(&plan),
        vec![StepKind::Cli, StepKind::Connector, StepKind::SignIn]
    );
    assert!(
        !plan.facts.program
            && plan.facts.runtime == RuntimeFact::Found
            && plan.facts.sign_in == CurrentLogin::SignedOut
    );
}

#[test]
fn everything_here_and_signed_in_plans_nothing_to_install() {
    let computer = Computer::new();
    for name in ["node", "npm", "npx", "claude"] {
        computer.put_program(&computer.system_bin, name);
    }
    // The connector already in npx's cache.
    let plan = computer
        .plan("claude-acp", node::MANAGED_NODE, true)
        .unwrap();
    let (_, entry) = plan.connector.expect("an npx launch");
    fill_entry(&entry);
    let plan = computer
        .plan("claude-acp", node::MANAGED_NODE, true)
        .unwrap();
    assert!(plan.steps.is_empty(), "{:?}", kinds(&plan));
    assert!(
        plan.facts.program
            && plan.facts.runtime == RuntimeFact::Found
            && plan.facts.sign_in == CurrentLogin::Terminal
    );
}

#[test]
fn an_agent_whose_sign_in_stays_in_the_terminal_gets_no_setup() {
    let computer = Computer::new();
    assert_eq!(
        computer
            .plan("codex-acp", node::MANAGED_NODE, false)
            .unwrap_err(),
        Reason::Unsupported.into()
    );
    // A computer with no pinned Node cannot be given one.
    assert_eq!(
        computer.plan("claude-acp", None, false).unwrap_err(),
        Reason::Unsupported.into()
    );
}

/// Acceptance 5: a tampered archive shows the hash error and leaves nothing; Try again with the
/// published archive installs.
#[cfg(unix)]
#[test]
fn a_tampered_node_archive_leaves_nothing_and_try_again_succeeds() {
    let computer = Computer::new();
    let (archive, sha) = node_archive(&computer.root.join("archive"));
    let artifact = artifact_for(&sha);
    let plan = computer.plan("claude-acp", Some(artifact), false).unwrap();

    let mut tampered = archive.clone();
    tampered[20] ^= 0xff;
    let recorder = Recorder::new(tampered);
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Err(Reason::HashMismatch {
            server: Server::Nodejs
        }
        .into())
    );
    assert!(nothing_installed(&computer));

    *recorder.archive.borrow_mut() = archive;
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Ok(())
    );
    assert!(node::managed_node_present_for(
        &computer.app_data,
        &artifact
    ));
}

/// Acceptance 5: a connection that drops, during the Node download or during npm's, shows the
/// network error and removes everything the run added, Node included.
#[cfg(unix)]
#[test]
fn a_dropped_connection_leaves_nothing() {
    let computer = Computer::new();
    let (archive, sha) = node_archive(&computer.root.join("archive"));
    let plan = computer
        .plan("claude-acp", Some(artifact_for(&sha)), false)
        .unwrap();

    let mut recorder = Recorder::new(archive);
    recorder.drops = true;
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Err(Reason::Dropped {
            server: Server::Nodejs
        }
        .into())
    );
    assert!(nothing_installed(&computer));

    recorder.drops = false;
    recorder.npm_fails = Some("npm error code ECONNRESET");
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Err(InstallError::new(
            Reason::Dropped {
                server: Server::Npm
            },
            "npm error code ECONNRESET"
        ))
    );
    assert!(nothing_installed(&computer));

    recorder.npm_fails = Some("npm error code EACCES");
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Err(InstallError::new(
            Reason::NoPermission,
            "npm error code EACCES"
        ))
    );
    assert!(nothing_installed(&computer));
}

#[test]
fn a_disk_too_small_is_said_before_the_first_byte() {
    let computer = Computer::new();
    let plan = computer.claude_plan();
    let mut recorder = Recorder::new(Vec::new());
    recorder.free = Some(1_000);
    assert_eq!(
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet),
        Err(Reason::NoRoom {
            need: plan.disk_bytes().unwrap(),
            free: 1_000,
            disk: Disk::App
        }
        .into())
    );
    assert!(recorder.ran.borrow().is_empty());
    assert!(nothing_installed(&computer));
}

/// npm's cache may be on another disk: each disk is asked for what lands on it, and one disk that
/// holds both is asked for the sum.
#[test]
fn each_disk_is_asked_for_what_lands_on_it() {
    let computer = Computer::with_node();
    let plan = computer.claude_plan();
    let connector = plan
        .disk_bytes_of(|kind| kind == StepKind::Connector)
        .unwrap();
    let rest = plan.disk_bytes().unwrap() - connector;
    let run = |free, cache_disk_free| {
        let mut recorder = Recorder::new(Vec::new());
        recorder.free = Some(free);
        recorder.cache_disk_free = cache_disk_free;
        run_plan(&plan, &recorder, &AtomicBool::new(false), &quiet).map_err(|error| error.reason)
    };
    assert_eq!(
        run(rest, Some(connector - 1)),
        Err(Reason::NoRoom {
            need: connector,
            free: connector - 1,
            disk: Disk::NpmCache
        })
    );
    assert_eq!(
        run(rest - 1, Some(connector)),
        Err(Reason::NoRoom {
            need: rest,
            free: rest - 1,
            disk: Disk::App
        })
    );
    assert_eq!(
        run(rest, None),
        Err(Reason::NoRoom {
            need: rest + connector,
            free: rest,
            disk: Disk::App
        })
    );
    assert_eq!(run(rest, Some(connector)), Ok(()));
}

/// Installs share one npm folder. Another agent that arrived in it while this run went on stays,
/// whether this run fails or is stopped.
#[test]
fn a_failed_run_leaves_another_agent_s_files() {
    let computer = Computer::with_node();
    let prefix = cli::managed_cli_prefix(&computer.app_data);
    let modules = cli::System::HERE.modules_dir(&prefix);
    let plan = computer.claude_plan();
    let mut recorder = Recorder::new(Vec::new());
    recorder.neighbour = true;
    for (fails, stopped) in [(Some("npm error code ECONNRESET"), false), (None, true)] {
        recorder.npm_fails = fails;
        run_plan(&plan, &recorder, &AtomicBool::new(stopped), &quiet).unwrap_err();
        assert!(modules.join("@openai/codex").exists());
        assert!(
            cli::managed_cli_bin_dir(&computer.app_data)
                .join(exe_name("codex"))
                .exists()
        );
        assert!(!modules.join("@anthropic-ai").exists());
        assert!(
            !cli::managed_cli_bin_dir(&computer.app_data)
                .join(exe_name("claude"))
                .exists()
        );
    }
}

/// Claude Code's step and the connector's measure no bytes, so they send none and the card draws
/// its moving bar instead of a number that stands still.
#[test]
fn only_a_step_that_counts_its_bytes_sends_them() {
    let computer = Computer::with_node();
    let seen = RefCell::new(Vec::new());
    run_plan(
        &computer.claude_plan(),
        &Recorder::new(Vec::new()),
        &AtomicBool::new(false),
        &|progress| seen.borrow_mut().push((progress.kind, progress.done)),
    )
    .unwrap();
    for kind in [StepKind::Cli, StepKind::Connector] {
        assert!(seen.borrow().iter().any(|(step, _)| *step == kind));
    }
    assert!(
        seen.borrow().iter().all(|(_, done)| done.is_none()),
        "{:?}",
        seen.borrow()
    );
}

/// npm ended well and the program still does not start, as when npm is set to skip the package's
/// own install script: the run says so, and leaves nothing that would be missing on the next look.
#[test]
fn a_program_that_does_not_start_is_a_failed_install() {
    let computer = Computer::with_node();
    let mut recorder = Recorder::new(Vec::new());
    recorder.does_not_start = true;
    let failed = run_plan(
        &computer.claude_plan(),
        &recorder,
        &AtomicBool::new(false),
        &quiet,
    )
    .unwrap_err();
    assert_eq!(
        failed.reason,
        Reason::DoesNotStart {
            program: Program::Cli
        }
    );
    assert!(nothing_installed(&computer));
}

/// The connector's entry holds npx's manifest and nothing else when a fetch ended early.
#[test]
fn a_connector_whose_fetch_ended_early_is_still_to_install() {
    let computer = Computer::with_node();
    computer.put_program(&computer.system_bin, "claude");
    let plan = |computer: &Computer| {
        computer
            .plan("claude-acp", node::MANAGED_NODE, true)
            .unwrap()
    };
    let (_, entry) = plan(&computer).connector.unwrap();
    std::fs::create_dir_all(&entry).unwrap();
    std::fs::write(entry.join("package.json"), b"{}").unwrap();
    assert_eq!(kinds(&plan(&computer)), vec![StepKind::Connector]);
    fill_entry(&entry);
    assert!(plan(&computer).steps.is_empty());
}

/// The Node.js pin moved: Atlas's older copy does not count, and the plan says it is an update.
/// The new copy is what every later step starts with.
#[test]
fn an_older_node_of_atlas_s_own_is_an_update_and_never_counts() {
    let computer = Computer::new();
    let artifact = node::MANAGED_NODE.unwrap();
    assert_eq!(computer.claude_plan().facts.runtime, RuntimeFact::Missing);
    let new_bin = node::managed_node_bin_dir_for(&computer.app_data, &artifact);
    let relative = new_bin
        .strip_prefix(node::managed_node_root(&computer.app_data))
        .unwrap();
    let old_bin = node::managed_node_root(&computer.app_data)
        .join("v24.1.0")
        .join(relative.iter().skip(1).collect::<PathBuf>());
    for name in ["node", "npm"] {
        computer.put_program(&old_bin, name);
    }
    assert_eq!(
        computer.claude_plan().facts.runtime,
        RuntimeFact::Missing,
        "a half copy is no older version"
    );
    computer.put_program(&old_bin, "npx");
    let plan = computer.claude_plan();
    assert_eq!(plan.facts.runtime, RuntimeFact::Update);
    assert_eq!(plan.steps[0].kind, StepKind::Node);
    let Action::Run { program, .. } = &plan.steps[1].actions[0] else {
        panic!("npm is a command");
    };
    assert!(program.starts_with(&new_bin), "{}", program.display());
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
    let package = cli::managed_cli_prefix(app).join("lib/node_modules/@anthropic-ai/claude-code");
    let sign_in = app.join("agent-config/claude-acp");
    for dir in [&node_bin, &package, &sign_in] {
        std::fs::create_dir_all(dir).unwrap();
    }
    std::fs::create_dir_all(cli::managed_cli_bin_dir(app)).unwrap();
    std::fs::write(cli::managed_cli_bin_dir(app).join("claude"), b"").unwrap();

    computer.remove().unwrap();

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
    let modules = cli::managed_cli_prefix(&computer.app_data).join("lib/node_modules");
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
    for computer in [beside, on_npx] {
        computer.install();
        assert!(computer.atlas_installed());
        computer.remove().unwrap();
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

/// The sign-in is deleted first. While it may still be stored, the programs stay too, the press
/// fails, and Remove stays on offer.
#[cfg(target_os = "macos")]
#[test]
fn a_sign_in_the_keychain_keeps_fails_remove_and_keeps_the_programs() {
    let computer = Computer::new();
    computer.install();
    let _keychain = crate::acp::isolation::test_keychain::KeychainStandIn::locked();
    let kept = computer.remove().unwrap_err();
    let kept = serde_json::to_value(kept).unwrap();
    assert_eq!(kept["code"], "failed");
    assert!(node::managed_node_root(&computer.app_data).exists());
    assert!(
        cli::managed_cli_bin_dir(&computer.app_data)
            .join("claude")
            .exists()
    );
    assert!(computer.atlas_installed());
}

/// A pin bumped without measuring its new size would show no size; each shipped platform has one.
#[test]
fn every_pinned_package_has_a_measured_size_on_each_shipped_platform() {
    let cli_package = cli::installable_package("claude-acp").unwrap();
    let crate::acp::registry::RegistryLaunch::Npx {
        package: adapter, ..
    } = &crate::acp::registry::registry_agent("claude-acp")
        .unwrap()
        .launch
    else {
        panic!("claude-acp launches through npx");
    };
    for package in [cli_package, adapter.as_str()] {
        for platform in ["darwin-arm64", "darwin-x64", "win-x64", "linux-x64"] {
            assert!(
                PACKAGE_SIZES
                    .iter()
                    .any(|(name, on, _)| *name == package && *on == platform),
                "no measured size for {package} on {platform}"
            );
        }
    }
}
