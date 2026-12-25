//! What each act of Work status can change in a test, for the crash at each step.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
#[cfg(target_os = "macos")]
use std::time::Duration;

use act_door::{CatalogueBuilder, Door, Turns};
use machine_calls::process_key::ProcessKey;
use machine_calls::scripted::{ScriptedProcesses, ScriptedUse};
use serde_json::{Value, json};
#[cfg(target_os = "macos")]
use tauri::Manager;
use tauri::test::MockRuntime;
use tokio::runtime::Builder;

use super::{PERSON, app, process, repository_in};
use crate::act_crash_tests::Scene;
use crate::test_folder::TestFolder;
use crate::transports::page::tests::pressed::Acts;
#[cfg(target_os = "macos")]
use crate::work_status::build_output::stand_in::{built, on_a_made_up_disk};
use crate::work_status::operations;
use crate::work_status::process_signal::{SignalSender, Stops};
use crate::work_status::running::Running;

pub(super) const REMOVAL: &str = "work_status_cleanup";
#[cfg(target_os = "macos")]
const HOUR: Duration = Duration::from_hours(1);

pub(super) fn git(folder: &Path, args: &[&str]) {
    let ran = Command::new("git").args(args).current_dir(folder).output();
    let ran = ran.unwrap();
    let said = String::from_utf8_lossy(&ran.stderr);
    assert!(ran.status.success(), "git {args:?}: {said}");
}

/// A repository whose branch `feat/one` is merged and pushed, and still stands in a worktree.
pub(super) struct Merged {
    pub(super) dir: TestFolder,
    pub(super) main: PathBuf,
    pub(super) worktree: PathBuf,
}

impl Merged {
    pub(super) fn new(name: &str) -> Self {
        let dir = TestFolder::canonical(name);
        let main = repository_in_new(&dir, "main");
        git(&dir, &["init", "-q", "--bare", "-b", "main", "origin.git"]);
        let origin = dir.join("origin.git");
        git(
            &main,
            &["remote", "add", "origin", origin.to_str().unwrap()],
        );
        let worktree = main.join(".claude/worktrees/feat-one");
        git(
            &main,
            &[
                "worktree",
                "add",
                "-q",
                "-b",
                "feat/one",
                worktree.to_str().unwrap(),
            ],
        );
        std::fs::write(worktree.join("feat-one.md"), "one").unwrap();
        git(&worktree, &["add", "feat-one.md"]);
        git(&worktree, &["commit", "-qm", "one"]);
        git(
            &main,
            &["merge", "-q", "--no-ff", "-m", "merge feat/one", "feat/one"],
        );
        git(&main, &["push", "-q", "origin", "main"]);
        git(&main, &["fetch", "-q", "origin"]);
        Self {
            dir,
            main,
            worktree,
        }
    }

    pub(super) fn data(&self) -> PathBuf {
        self.dir.join("atlas")
    }
}

fn repository_in_new(dir: &Path, name: &str) -> PathBuf {
    let folder = dir.join(name);
    std::fs::create_dir(&folder).unwrap();
    repository_in(&folder)
}

/// Every act of Work status, through `door`.
fn acts_behind(door: Door, running: &Running) -> CatalogueBuilder {
    let mut catalogue = CatalogueBuilder::with_door(door);
    operations::register(&mut catalogue, running);
    catalogue
}

pub(super) struct Atlas {
    pub(super) acts: Acts,
    pub(super) door: Door,
    running: Running,
    _app: tauri::App<MockRuntime>,
}

impl Atlas {
    pub(super) fn over(data: &Path) -> Self {
        let app = app();
        let running = Running::of(app.handle());
        let door = Door::with_log_in(data.to_path_buf(), Turns::shared_with_nobody());
        let catalogue = acts_behind(door.clone(), &running);
        Self {
            acts: Acts::of(catalogue, Builder::new_multi_thread()),
            door,
            running,
            _app: app,
        }
    }
}

/// A merged worktree.
pub(crate) fn removal_scene(door: Door) -> Scene {
    let repo = Merged::new("crash-removal");
    let app = app();
    Scene {
        catalogue: acts_behind(door, &Running::of(app.handle())),
        input: json!({ "repositoryPath": repo.main }),
        flips: repo.worktree.clone(),
        keeps: Box::new((repo, app)),
    }
}

/// A worktree that this Atlas removed, by a door of its own.
pub(crate) fn put_back_scene(door: Door) -> Scene {
    let repo = Merged::new("crash-put-back");
    let atlas = Atlas::over(&repo.data());
    let input = json!({ "repositoryPath": repo.main });
    let removal = atlas.acts.offer(REMOVAL, &input).unwrap();
    let ended = atlas.acts.pressed(&removal).unwrap();
    assert_eq!(ended[0]["did"]["left"], "nothing", "{ended}");
    assert!(!repo.worktree.exists());
    let catalogue = acts_behind(door, &atlas.running);
    let removed: &Value = &removal["id"];
    Scene {
        catalogue,
        input: json!({ "removal": removed }),
        flips: repo.worktree.clone(),
        keeps: Box::new((repo, atlas)),
    }
}

/// One dev server, whose end is a file, since the machine is a scripted one.
pub(crate) fn stop_scene(door: Door) -> Scene {
    const SESSION: u32 = 20;
    const SHELL: u32 = 21;
    const SERVER: u32 = 22;
    const PORT: u16 = 5173;

    struct Marks(PathBuf);

    impl SignalSender for Marks {
        fn terminate(&self, _: ProcessKey) -> bool {
            std::fs::write(&self.0, "").is_ok()
        }

        fn pause(&self) {}
    }

    let folder = TestFolder::canonical("crash-stop");
    let root = repository_in_new(&folder, "repo");
    let ended = folder.join("ended");
    let key = |pid: u32| ProcessKey::fixture_started(pid, u64::from(pid));
    let server = key(SERVER);
    let computer = ScriptedProcesses::running(
        PERSON,
        vec![
            process(key(SESSION), 1, "claude", &root),
            process(key(SHELL), SESSION, "zsh", &root),
            process(server, SHELL, "node", &root),
        ],
    );
    for pid in [SESSION, SHELL, SERVER] {
        let ports = (pid == SERVER).then_some(PORT).into_iter().collect();
        computer.uses(
            pid,
            ScriptedUse {
                ports: Some(ports),
                ..ScriptedUse::default()
            },
        );
    }
    let mark = ended.clone();
    computer.before_each_listing(move |computer, _| {
        if mark.exists() {
            computer.end(server);
        }
    });
    let stops = Stops {
        computer: Arc::new(computer),
        sender: Arc::new(Marks(ended.clone())),
    };
    let app = app();
    let running = Running::of(app.handle()).stopping_on(stops);
    Scene {
        catalogue: acts_behind(door, &running),
        input: json!({
            "repositoryPath": root,
            "pid": SERVER,
            "startSecond": server.started().unix_seconds(),
            "ports": [PORT],
            "sessionPid": SESSION,
        }),
        flips: ended,
        keeps: Box::new((folder, app)),
    }
}

/// A repository on a made-up disk of a Mac, and the app over it.
#[cfg(target_os = "macos")]
struct Desk {
    main: PathBuf,
    rule_file: PathBuf,
    app: tauri::App<MockRuntime>,
    _folder: TestFolder,
}

#[cfg(target_os = "macos")]
impl Desk {
    fn new(name: &str) -> Self {
        let folder = TestFolder::canonical(name);
        let main = repository_in_new(&folder, "main");
        for (file, text) in [
            ("Cargo.toml", "[workspace]\n"),
            ("Cargo.lock", "version = 4\n"),
            (".gitignore", "target/\n"),
        ] {
            std::fs::write(main.join(file), text).unwrap();
        }
        git(&main, &["add", "."]);
        git(&main, &["commit", "-qm", "one"]);
        let (_, build_output) = on_a_made_up_disk(&folder, Duration::from_millis(300));
        let rule_file = build_output.rule_file();
        let app = app();
        app.manage(build_output);
        Self {
            main,
            rule_file,
            app,
            _folder: folder,
        }
    }

    fn behind(self, door: Door, input: Value, flips: PathBuf) -> Scene {
        Scene {
            catalogue: acts_behind(door, &Running::of(self.app.handle())),
            input,
            flips,
            keeps: Box::new(self),
        }
    }
}

/// One profile with an `incremental` folder long unused.
#[cfg(target_os = "macos")]
pub(crate) fn clearing_scene(door: Door) -> Scene {
    let desk = Desk::new("crash-clearing");
    let profile = built(&desk.main.join("target/debug"), 5 * HOUR);
    let input = json!({ "repositoryPath": desk.main, "step": "incremental" });
    desk.behind(door, input, profile.join("incremental"))
}

/// No rule yet, on a disk that takes one.
#[cfg(target_os = "macos")]
pub(crate) fn rule_scene(door: Door) -> Scene {
    let desk = Desk::new("crash-rule");
    let input = json!({ "repositoryPath": desk.main, "amount": "gb200" });
    let flips = desk.rule_file.clone();
    desk.behind(door, input, flips)
}
