//! Which acts of the Work screen wait for one another, however many crates they stand in: all are
//! registered behind one door, and a press waits there for the claims it shares with another.
//!
//! Two acts that share no claim run beside each other, as they did in one crate: each looks at what it
//! changes again right before it does.

use std::sync::mpsc;
use std::time::Duration;

use serde_json::{Value, json};
#[cfg(target_os = "macos")]
use tauri::Manager;

use super::app;
use super::scenes::{Atlas, Merged, REMOVAL, dev_server, merged_worktree};
use crate::work_status::Owners;
#[cfg(target_os = "macos")]
use crate::work_status::build_output::BuildOutput;
#[cfg(target_os = "macos")]
use crate::work_status::build_output::stand_in::{built, on_a_made_up_disk};

const PUT_BACK: &str = "work_status_cleanup_put_back";
const STOP: &str = "server_stop";
#[cfg(target_os = "macos")]
const CLEAR: &str = "build_output_clear";
#[cfg(target_os = "macos")]
const RULE: &str = "build_output_rule_set";

/// One repository with something for each act: a worktree already removed, a merged one, a dev server
/// and a build.
struct Desk {
    atlas: Atlas,
    repo: Merged,
    removed: Value,
    server: Value,
    /// The name of a reading that counted the build.
    #[cfg(target_os = "macos")]
    reading: String,
}

impl Desk {
    fn new(name: &str) -> Self {
        let repo = Merged::new(name);
        let app = app();
        #[cfg(target_os = "macos")]
        app.manage(on_a_made_up_disk(&repo.dir, Duration::from_millis(300)).1);
        let (stops, server) = dev_server(&repo.main, repo.dir.join("ended"));
        #[cfg(target_os = "macos")]
        let build_output = BuildOutput::of(app.handle());
        let owners = Owners::of(app.handle()).stopping_on(stops);
        let atlas = Atlas::of(&repo.data(), app, owners);

        let removal = atlas
            .acts
            .offer(REMOVAL, &json!({ "repositoryPath": repo.main }))
            .unwrap();
        atlas.acts.pressed(&removal).unwrap();
        assert!(!repo.worktree.exists());
        merged_worktree(&repo.main, "two");
        #[cfg(target_os = "macos")]
        {
            std::fs::write(repo.main.join("Cargo.toml"), "[workspace]\n").unwrap();
            std::fs::write(repo.main.join("Cargo.lock"), "version = 4\n").unwrap();
            std::fs::create_dir_all(repo.main.join(".git/info")).unwrap();
            std::fs::write(repo.main.join(".git/info/exclude"), "target/\n").unwrap();
            super::git(&repo.main, &["add", "Cargo.toml", "Cargo.lock"]);
            super::git(&repo.main, &["commit", "-qm", "a crate"]);
            built(&repo.main.join("target/debug"), 5 * Duration::from_hours(1));
        }
        Self {
            atlas,
            removed: removal["id"].clone(),
            server,
            #[cfg(target_os = "macos")]
            reading: build_output.read_whole(&repo.main),
            repo,
        }
    }

    fn offer(&self, act: &str) -> Value {
        let root = &self.repo.main;
        let input = match act {
            REMOVAL => json!({ "repositoryPath": root }),
            PUT_BACK => json!({ "removal": self.removed }),
            STOP => self.server.clone(),
            #[cfg(target_os = "macos")]
            CLEAR => {
                json!({ "repositoryPath": root, "readingId": self.reading, "step": "incremental" })
            }
            #[cfg(target_os = "macos")]
            RULE => json!({ "repositoryPath": root, "amount": "gb200" }),
            unknown => panic!("{unknown} is no act of these"),
        };
        let offer = self.atlas.acts.offer(act, &input);
        offer.unwrap_or_else(|refused| panic!("{act}: {refused}"))
    }
}

/// Presses `second` while the change of `first` is under way, and tells whether it began beside it within
/// `wait`. Both come to their end after that.
fn runs_beside(first: &str, second: &str, wait: Duration) -> bool {
    let desk = Desk::new(&format!("exclusion-{first}-{second}"));
    let offers = [desk.offer(first), desk.offer(second)];
    let (began, first_began) = mpsc::channel();
    let (go_on, may_go_on) = mpsc::channel::<()>();
    let acts = &desk.atlas.acts;
    let first_press = acts.press_telling(
        &offers[0],
        Box::new(move |_| {
            let _ = began.send(());
            let _ = may_go_on.recv();
        }),
    );
    first_began.recv().unwrap();
    let (began, second_began) = mpsc::channel();
    let second_press = acts.press_telling(
        &offers[1],
        Box::new(move |_| {
            let _ = began.send(());
        }),
    );
    let is_beside = second_began.recv_timeout(wait).is_ok();
    drop(go_on);
    for (act, press) in [(first, first_press), (second, second_press)] {
        let told = acts.pool.block_on(press).unwrap();
        assert!(told.is_ok(), "{act}, of {first} and {second}: {told:?}");
    }
    is_beside
}

#[test]
fn acts_that_change_one_thing_wait_for_each_other_when_both_are_pressed_at_once() {
    let mut pairs = vec![
        (REMOVAL, REMOVAL),
        (REMOVAL, PUT_BACK),
        (PUT_BACK, REMOVAL),
        (PUT_BACK, PUT_BACK),
        (STOP, STOP),
    ];
    #[cfg(target_os = "macos")]
    pairs.extend([(CLEAR, CLEAR), (RULE, RULE)]);
    for (first, second) in pairs.drain(..) {
        assert!(
            !runs_beside(first, second, Duration::from_millis(500)),
            "{second} began while {first} was under way"
        );
    }
}

/// No shared turn holds these apart, before the area was cut or after. A new one would be a change of
/// what the person sees, so it is made on purpose or not at all.
#[test]
fn acts_that_change_different_things_run_beside_each_other() {
    let mut pairs = vec![(REMOVAL, STOP), (PUT_BACK, STOP)];
    #[cfg(target_os = "macos")]
    pairs.extend([
        (REMOVAL, CLEAR),
        (REMOVAL, RULE),
        (PUT_BACK, CLEAR),
        (PUT_BACK, RULE),
        (STOP, CLEAR),
        (STOP, RULE),
        (CLEAR, RULE),
    ]);
    for (first, second) in pairs.drain(..) {
        assert!(
            runs_beside(first, second, Duration::from_secs(20)),
            "{second} waited for {first}"
        );
    }
}
