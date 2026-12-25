//! The act as the page asks for it, on real repositories.

use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use act_door::{Catalogue, CatalogueBuilder, Dispatched, Door, Turn, Turns};
use serde_json::{Value, json};
use tokio::runtime::{Builder, Runtime};
use workaround_count::{FixStarted, FixState};

use super::super::make_in;
use super::super::repository::recorded_admin;
use super::super::tests::{FOLDER, SHAPE, Scene, turn_in};
use super::*;
#[cfg(unix)]
use crate::act_crash_tests::Scene as CrashScene;
use crate::test_folder::TestFolder;
use crate::transports::page::tests::MINT;

const ACT: &str = "fix_worktree_delete";

type AsItEnds = Box<dyn FnMut() -> Result<(), String> + Send>;

struct App {
    starts: Arc<FixStarts>,
    fixes: PathBuf,
    counted: CountCache,
    /// What an agent does until its conversation is over.
    as_it_ends: Mutex<AsItEnds>,
}

impl FixesOfTheApp for App {
    fn starts(&self) -> &FixStarts {
        &self.starts
    }

    fn counted(&self) -> &CountCache {
        &self.counted
    }

    fn root(&self) -> Result<PathBuf, String> {
        Ok(self.fixes.clone())
    }

    fn end_conversations(&self, _: &str) -> Result<(), String> {
        (self.as_it_ends.lock().unwrap())()
    }
}

struct Fix {
    scene: Scene,
    started: FixStarted,
    worktree: PathBuf,
    app: Arc<App>,
    catalogue: Catalogue,
    pool: Runtime,
    data: TestFolder,
}

/// A fix that has begun.
#[cfg(unix)]
pub(crate) fn deletion_scene(door: Door) -> CrashScene {
    let fix = Fix::started();
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<FixWorktreeDelete>(Fixes(fix.app.clone()));
    CrashScene {
        catalogue,
        input: json!({ "branch": fix.started.branch }),
        flips: fix.worktree.clone(),
        keeps: Box::new(fix),
    }
}

impl Fix {
    fn started() -> Self {
        Self::started_with(Turns::shared_with_nobody())
    }

    fn started_with(turns: Turns) -> Self {
        let scene = Scene::new();
        // Before the start, so the fix ignores them too.
        fs::write(
            scene.repo.join(".gitignore"),
            "/target/\n/notes/\n.env.local\n*.log\n",
        )
        .unwrap();
        scene.git(&["add", ".gitignore"]);
        scene.git(&["commit", "-qm", "ignore"]);
        let started = scene.start(FOLDER, SHAPE).unwrap();
        let app = Arc::new(App {
            counted: CountCache::default(),
            starts: Arc::clone(&scene.starts),
            fixes: scene.fixes.clone(),
            as_it_ends: Mutex::new(Box::new(|| Ok(()))),
        });
        let data = TestFolder::canonical("fix-acts");
        let door = Door::with_log_in(data.to_path_buf(), turns);
        let mut catalogue = CatalogueBuilder::with_door(door);
        catalogue.act::<FixWorktreeDelete>(Fixes(app.clone()));
        Self {
            worktree: PathBuf::from(&started.worktree),
            scene,
            started,
            app,
            catalogue: catalogue.build().unwrap(),
            pool: Builder::new_multi_thread().enable_time().build().unwrap(),
            data,
        }
    }

    fn ask(&self, asked: &Value) -> Dispatched {
        self.catalogue.dispatch(&MINT.caller(), ACT, asked).unwrap()
    }

    fn offer_of(&self, branch: &str) -> Result<Value, &'static str> {
        let asked = json!({ "ask": "offer", "input": { "branch": branch } });
        let Dispatched::Pending(offer) = self.ask(&asked) else {
            panic!("an offer is read off the thread that asks")
        };
        let answer = self.pool.block_on(offer.run());
        let answer = answer.map_err(|failure| failure.code())?;
        Ok(serde_json::from_str(&answer.into_string()).unwrap())
    }

    fn offer(&self) -> Value {
        self.offer_of(&self.started.branch).unwrap()
    }

    fn refusal(&self) -> &'static str {
        self.offer_of(&self.started.branch).unwrap_err()
    }

    /// What it did, or the code of why it did not.
    fn pressed(&self, offer: &Value) -> String {
        let Dispatched::Acting(press) = self.ask(&json!({ "ask": "press", "id": offer["id"] }))
        else {
            panic!("a press waits for its transport")
        };
        let answer = self.pool.block_on(press.telling(Box::new(|_| {})).run());
        let told: Value = serde_json::from_str(&answer.unwrap().into_string()).unwrap();
        let ended = &told[0];
        [&ended["did"], &ended["failure"]["code"], &ended["kind"]]
            .into_iter()
            .find_map(Value::as_str)
            .unwrap()
            .to_string()
    }

    fn until_it_ends(&self, does: impl FnMut() -> Result<(), String> + Send + 'static) {
        *self.app.as_it_ends.lock().unwrap() = Box::new(does);
    }

    fn write(&self, name: &str, text: &str) {
        let path = self.worktree.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn git(&self, args: &[&str]) -> String {
        self.scene.git_in(&self.worktree, args)
    }

    fn commit(&self, name: &str, text: &str) {
        self.write(name, text);
        self.git(&["add", name]);
        self.git(&["commit", "-qm", &format!("change {name}")]);
    }

    /// A worktree as its check has one.
    fn check(&self) -> PathBuf {
        let place = super::super::new_check_place(&self.worktree).unwrap();
        let path = place.to_string_lossy();
        self.scene
            .git(&["worktree", "add", "-q", "--detach", &path]);
        place
    }

    /// So many that they are still being deleted while a test does something.
    fn holds_many_files(&self) {
        for n in 0..4_000 {
            self.write(&format!("target/{n}"), "");
        }
    }

    /// Where the worktree is while it is being deleted.
    fn aside(&self) -> PathBuf {
        let name = self.worktree.file_name().unwrap().to_str().unwrap();
        self.worktree.with_file_name(format!("deleting-{name}"))
    }

    fn place(&self) -> FixPlace {
        FixPlace {
            group: group_of(&self.scene.fixes, &self.scene.repo),
            repo_root: self.scene.repo.clone(),
            branch: self.started.branch.clone(),
        }
    }

    fn stands_whole(&self) -> bool {
        self.worktree.join(".git").is_file() && self.scene.has_branch(&self.started.branch)
    }
}

#[test]
fn a_fix_that_holds_nothing_names_no_loss_and_goes_whole() {
    let fix = Fix::started();
    let before = fix.scene.git(&["status", "--porcelain"]);
    let offer = fix.offer();
    let nothing = json!({ "paths": [], "more": 0 });
    assert_eq!(
        offer["shown"],
        json!({
            "stands": "whole", "worktree": fix.started.worktree,
            "commits": [], "moreCommits": 0, "unnamedCommits": 0,
            "uncommitted": nothing, "leftOut": nothing, "ignored": nothing, "checked": nothing,
            "deleted": 0,
        })
    );
    assert_eq!(fix.pressed(&offer), "whole");

    let folder = fix.worktree.parent().unwrap();
    assert!(!folder.exists() && !folder.parent().unwrap().exists());
    assert!(!fix.scene.has_branch(&fix.started.branch));
    let settings = fix.scene.git(&["config", "--local", "--list"]);
    assert!(!settings.contains("atlas-fix"), "{settings}");
    let listed = fix.scene.git(&["worktree", "list", "--porcelain"]);
    assert_eq!(listed.matches("worktree ").count(), 1);
    assert_eq!(fix.scene.git(&["status", "--porcelain"]), before);
    let log = fs::read_to_string(fix.data.join("acts.log")).unwrap();
    assert!(
        [&fix.started.branch, "\"repository\"", "done"]
            .iter()
            .all(|said| log.contains(*said)),
        "{log}"
    );
    assert_eq!(fix.offer_of(&fix.started.branch), Err("fix-unknown"));
}

#[test]
fn the_question_names_all_that_stands_nowhere_else() {
    let fix = Fix::started();
    fix.commit("b.ts", "fixed\n");
    fix.write("a.ts", "changed\n");
    fix.write("new.ts", "new\n");
    fix.write(".claude/settings.json", "{}");
    fix.write(".env.local", "KEY=1\n");
    fix.write("notes/today.md", "mine\n");
    fix.write("target/z", "");
    fix.write("run.log", "");
    let offer = fix.offer();
    let shown = &offer["shown"];
    assert_eq!(shown["commits"][0]["subject"], "change b.ts");
    assert_eq!(shown["commits"].as_array().unwrap().len(), 1);
    assert_eq!(shown["uncommitted"]["paths"], json!(["new.ts", "a.ts"]));
    assert_eq!(shown["leftOut"]["paths"], json!([".claude/settings.json"]));
    assert_eq!(
        shown["ignored"]["paths"],
        json!([".env.local", "run.log", "notes/", "target/"])
    );
    assert_eq!(fix.pressed(&offer), "whole");
    assert!(!fix.worktree.exists() && !fix.scene.has_branch(&fix.started.branch));
}

#[test]
fn a_merged_fix_and_one_another_branch_holds_lose_no_commit() {
    for keeps in [["merge", "-q", "--ff-only"], ["branch", "-q", "kept"]] {
        let fix = Fix::started();
        fix.commit("a.ts", "fixed\n");
        let args = [&keeps[..], &[fix.started.branch.as_str()]].concat();
        fix.scene.git(&args);
        let offer = fix.offer();
        assert_eq!(offer["shown"]["commits"], json!([]), "{keeps:?}");
        assert_eq!(fix.pressed(&offer), "whole");
    }
}

#[test]
fn what_was_written_after_the_question_opened_keeps_all() {
    type Change = fn(&Fix);
    let changes: [(&str, Change); 8] = [
        ("one more line in a changed file", |fix| {
            fix.write("a.ts", "changed\nand more\n");
        }),
        ("the same length", |fix| fix.write("a.ts", "Changed\n")),
        ("an ignored secret", |fix| {
            fix.write(".env.local", "KEY=1\n");
        }),
        ("a note in an ignored folder that was there", |fix| {
            fix.write("notes/deep/later.md", "mine\n");
        }),
        ("a commit", |fix| fix.commit("b.ts", "fixed\n")),
        ("a file of the check", |fix| {
            fs::write(check_of(fix).join("late.ts"), "mine\n").unwrap();
        }),
        ("a settings file", |fix| fix.write(".mcp.json", "{}")),
        ("another branch no longer holds its commit", |fix| {
            fix.scene.git(&["branch", "-qD", "kept"]);
        }),
    ];
    for (what, change) in changes {
        let fix = Fix::started();
        fix.commit("c.ts", "held by another branch\n");
        fix.scene.git(&["branch", "kept", &fix.started.branch]);
        fix.write("a.ts", "changed\n");
        fix.write("notes/deep/first.md", "mine\n");
        fix.check();
        let offer = fix.offer();
        change(&fix);
        assert_eq!(fix.pressed(&offer), "target-changed", "{what}");
        assert!(fix.stands_whole(), "{what}");
    }
}

#[test]
fn what_an_agent_writes_until_its_conversation_ends_keeps_all() {
    let fix = Fix::started();
    let last_words = fix.worktree.join("last.ts");
    fix.until_it_ends(move || fs::write(&last_words, "late\n").map_err(|error| error.to_string()));
    let offer = fix.offer();
    assert_eq!(fix.pressed(&offer), "fix-changed-since");
    assert!(fix.stands_whole() && fix.worktree.join("last.ts").is_file());

    fix.until_it_ends(|| Err("still there".to_string()));
    assert_eq!(fix.pressed(&fix.offer()), "fix-agent-still-running");
    assert!(fix.stands_whole());
}

#[test]
fn a_fix_that_holds_more_than_its_own_files_is_kept_with_the_reason() {
    type Holds = fn(&Fix);
    let cases: [(&str, &str, Holds); 13] = [
        ("another worktree", "fix-holds-repository", |fix| {
            let inner = fix.worktree.join("notes/inner");
            fix.git(&[
                "worktree",
                "add",
                "-q",
                "--detach",
                &inner.to_string_lossy(),
            ]);
            // Found by Git's list even where its `.git` is gone.
            fs::remove_file(inner.join(".git")).unwrap();
        }),
        (
            "a repository deep in what is ignored",
            "fix-holds-repository",
            |fix| {
                fs::create_dir_all(fix.worktree.join("target/deps/x/.git")).unwrap();
            },
        ),
        ("a `.git` file there", "fix-holds-repository", |fix| {
            fix.write("target/deps/x/.git", "gitdir: /elsewhere");
        }),
        ("a repository in its check", "fix-holds-repository", |fix| {
            fs::create_dir_all(fix.check().join("deps/x/.git")).unwrap();
        }),
        ("a lock", "fix-worktree-locked", |fix| {
            fix.scene.git(&["worktree", "lock", &fix.started.worktree]);
        }),
        ("a move by Git", "fix-branch-in-use", |fix| {
            let moved = fix.scene.elsewhere.join("moved");
            let moved = moved.to_string_lossy();
            fix.scene
                .git(&["worktree", "move", &fix.started.worktree, &moved]);
        }),
        ("a rebase", "fix-operation-open", |fix| {
            conflict(fix);
            fix.write("b.ts", "unsaved\n");
            git_stops(&fix.worktree, &["rebase", "--autostash", "side"]);
            fix.git(&["checkout", "-q", "--force", "HEAD"]);
        }),
        ("a merge", "fix-operation-open", |fix| {
            conflict(fix);
            git_stops(&fix.worktree, &["merge", "side"]);
        }),
        ("a pick", "fix-operation-open", |fix| {
            conflict(fix);
            git_stops(&fix.worktree, &["cherry-pick", "side"]);
        }),
        ("a bisect", "fix-operation-open", |fix| {
            fix.git(&["bisect", "start"]);
        }),
        ("a commit on no branch", "fix-head-elsewhere", |fix| {
            fix.git(&["checkout", "-q", "--detach"]);
            fix.commit("b.ts", "on no branch\n");
        }),
        (
            "its branch in a second worktree",
            "fix-branch-in-use",
            |fix| {
                let second = fix.scene.elsewhere.join("second");
                let second = second.to_string_lossy();
                let branch = &fix.started.branch;
                fix.scene
                    .git(&["worktree", "add", "-q", "--force", &second, branch]);
            },
        ),
        (
            "its branch in a rebase elsewhere",
            "fix-branch-in-use",
            |fix| {
                conflict(fix);
                let second = fix.scene.elsewhere.join("second");
                let path = second.to_string_lossy();
                let branch = &fix.started.branch;
                fix.scene
                    .git(&["worktree", "add", "-q", "--force", &path, branch]);
                git_stops(&second, &["rebase", "side"]);
            },
        ),
    ];
    for (what, code, holds) in cases {
        let fix = Fix::started();
        holds(&fix);
        assert_eq!(fix.refusal(), code, "{what}");
    }
}

fn check_of(fix: &Fix) -> PathBuf {
    let places = super::super::repository::places(fix.worktree.parent().unwrap(), "check-");
    places.unwrap().remove(0)
}

/// Runs Git where it is meant to stop on the way.
fn git_stops(cwd: &Path, args: &[&str]) {
    let mut git = std::process::Command::new("git");
    let ran = git.args(args).current_dir(cwd).output().unwrap();
    assert!(!ran.status.success(), "git {args:?} did not stop");
}

/// A commit on the fix and one beside it on `side` that cannot go together.
fn conflict(fix: &Fix) {
    let side = fix.scene.elsewhere.join("side");
    fix.scene.git(&[
        "worktree",
        "add",
        "-q",
        "-b",
        "side",
        &side.to_string_lossy(),
    ]);
    fs::write(side.join("a.ts"), "theirs\n").unwrap();
    fix.scene.git_in(&side, &["commit", "-qam", "theirs"]);
    fix.commit("a.ts", "mine\n");
}

#[test]
fn only_a_fix_atlas_made_is_looked_at() {
    let fix = Fix::started();
    let names = ["main", "feature", "atlas/fix-mine", "atlas/fix-../main"];
    fix.scene.git(&["branch", "feature"]);
    fix.scene.git(&["branch", "atlas/fix-mine"]);
    for name in names {
        fix.scene.starts.remember(name, &fix.scene.repo);
        assert_eq!(fix.offer_of(name), Err("fix-unknown"), "{name}");
    }
    assert_eq!(fix.offer_of("atlas/fix-never-started"), Err("fix-unknown"));
}

#[test]
fn a_fix_whose_worktree_is_gone_leaves_a_branch_that_can_go_too() {
    type Goes = fn(&Fix);
    let cases: [(&str, Goes); 2] = [
        ("deleted", |fix| {
            fs::remove_dir_all(&fix.worktree).unwrap();
        }),
        ("renamed", |fix| {
            fs::rename(&fix.worktree, fix.scene.elsewhere.join("renamed")).unwrap();
        }),
    ];
    for (what, goes) in cases {
        let fix = Fix::started();
        fix.commit("a.ts", "fixed\n");
        goes(&fix);
        let gone = fix.scene.state_of(&fix.started.fix_id);
        assert_eq!(gone, FixState::WorktreeGone);
        let offer = fix.offer();
        assert_eq!(offer["shown"]["stands"], "branch-only", "{what}");
        assert_eq!(offer["shown"]["commits"][0]["subject"], "change a.ts");
        assert_eq!(fix.pressed(&offer), "whole", "{what}");
        assert!(!fix.scene.has_branch(&fix.started.branch), "{what}");
    }
}

#[test]
fn what_no_status_of_git_names_is_named() {
    let fix = Fix::started();
    fix.commit("b.ts", "stashed\n");
    let tip = fix.git(&["rev-parse", "HEAD"]);
    fix.scene.git(&["update-ref", "refs/stash", tip.trim()]);
    fix.git(&["checkout", "-q", "--detach"]);
    fix.commit("c.ts", "on no branch\n");
    fix.git(&["checkout", "-q", &fix.started.branch]);
    fix.write("a.ts", "unseen\n");
    fix.write("b.ts", "stashed\n");
    fix.git(&["update-index", "--assume-unchanged", "a.ts"]);
    fix.git(&["update-index", "--skip-worktree", "b.ts"]);
    let check = fix.check();
    fs::write(check.join("a.ts"), "by the check\n").unwrap();
    fs::write(check.join("copied.test.ts"), "of the fix\n").unwrap();
    fix.commit("copied.test.ts", "of the fix\n");
    fix.scene.git_in(&check, &["add", "copied.test.ts"]);

    let shown = &fix.offer()["shown"];
    let subjects: Vec<_> = shown["commits"].as_array().unwrap().iter().collect();
    assert_eq!(subjects.len(), 2, "a stash holds none: {subjects:?}");
    assert_eq!(shown["unnamedCommits"], 1);
    assert_eq!(shown["uncommitted"]["paths"], json!(["a.ts"]));
    assert_eq!(shown["checked"]["paths"], json!(["a.ts"]));
}

/// Git holds the text of a file that was staged and then deleted in no commit.
#[test]
fn a_file_that_only_the_index_holds_is_named_and_one_a_commit_holds_is_counted() {
    let fix = Fix::started();
    let check = fix.check();
    for place in [&fix.worktree, &check] {
        for name in ["a.ts", "only-staged.ts"] {
            fs::write(place.join(name), "mine\n").unwrap();
            fix.scene.git_in(place, &["add", name]);
            fs::remove_file(place.join(name)).unwrap();
        }
        fs::remove_file(place.join("b.ts")).unwrap();
    }
    fix.git(&["rm", "-q", "--cached", ".gitignore"]);
    fs::remove_file(fix.worktree.join(".gitignore")).unwrap();
    let shown = &fix.offer()["shown"];
    let staged = json!(["a.ts", "only-staged.ts"]);
    assert_eq!(shown["uncommitted"]["paths"], staged);
    assert_eq!(shown["checked"]["paths"], staged);
    assert_eq!(shown["deleted"], 2);
}

/// What a stop of Atlas left, at each of the steps of a deletion.
#[test]
fn a_deletion_that_stopped_on_the_way_says_what_is_left_and_goes_on() {
    type Stops = fn(&Fix, &Path);
    let steps: [(&str, Stops, u32); 4] = [
        (
            "before the record was written",
            |fix, aside| {
                fs::rename(&fix.worktree, aside).unwrap();
            },
            0,
        ),
        ("before the first file", |_, _| {}, 0),
        (
            "on the way",
            |_, aside| fs::remove_file(aside.join("a.ts")).unwrap(),
            1,
        ),
        (
            "after Git forgot the worktree",
            |fix, aside| {
                fs::remove_file(aside.join(".git")).unwrap();
                fix.scene.git(&["worktree", "prune", "--expire=now"]);
            },
            0,
        ),
    ];
    for (what, stops, deleted) in steps {
        let fix = Fix::started();
        fix.write("unsaved.ts", "mine\n");
        let aside = fix.aside();
        if !what.starts_with("before the record") {
            let record = recorded_admin(&fix.scene.repo.join(".git"), &fix.worktree);
            let turn = turn_in(&fix.scene.repo);
            let moved = set_aside(&turn, &fix.worktree, record.as_deref()).unwrap();
            assert_eq!(moved, aside);
        }
        stops(&fix, &aside);
        // The page offers "Delete what is left" for this one.
        let state = fix.scene.state_of(&fix.started.branch);
        assert_eq!(state, FixState::WorktreeGone, "{what}");
        let offer = fix.offer();
        let shown = &offer["shown"];
        assert_eq!(shown["stands"], "half-deleted", "{what}");
        assert_eq!(shown["worktree"], json!(aside), "{what}");
        assert_eq!(shown["deleted"], deleted, "{what}");
        assert!(
            shown["uncommitted"]["paths"]
                .as_array()
                .unwrap()
                .contains(&json!("unsaved.ts")),
            "{what}"
        );
        assert_eq!(fix.pressed(&offer), "whole", "{what}");
        assert!(!aside.exists() && !fix.scene.has_branch(&fix.started.branch));
        let listed = fix.scene.git(&["worktree", "list", "--porcelain"]);
        assert_eq!(listed.matches("worktree ").count(), 1, "{what}");
    }
}

#[test]
fn what_is_saved_as_the_folder_gets_its_new_name_brings_all_of_it_back() {
    let fix = Fix::started();
    let holdings = fix.place().read().unwrap();
    let offer = fix.offer();
    let press = OfferId::parse(offer["id"].as_str().unwrap()).unwrap();
    let aside = Aside::of(&turn_in(&fix.scene.repo), press, &holdings.folders[0]).unwrap();
    assert!(!fix.worktree.exists());
    fs::write(aside.path.join("late.ts"), "mine\n").unwrap();
    assert_eq!(delete(&[aside]), Err(FixDeleteFailure::ChangedSince));
    assert!(fix.stands_whole() && fix.worktree.join("late.ts").is_file());
    assert_eq!(fix.offer()["shown"]["stands"], "whole");
}

#[test]
fn what_is_saved_while_the_folder_is_deleted_stays_and_is_told() {
    let fix = Fix::started();
    fix.holds_many_files();
    let offer = fix.offer();
    let aside = fix.aside();
    let told = std::thread::scope(|scope| {
        scope.spawn(|| {
            let count = || fs::read_dir(aside.join("target")).map_or(4_000, Iterator::count);
            while count() == 4_000 {
                std::thread::yield_now();
            }
            fs::write(aside.join("late.ts"), "mine\n").unwrap();
        });
        fix.pressed(&offer)
    });
    assert_eq!(told, "fix-new-files-kept");
    assert!(fix.scene.has_branch(&fix.started.branch));
    let offer = fix.offer();
    let shown = &offer["shown"];
    assert_eq!(shown["stands"], "half-deleted");
    assert_eq!(shown["uncommitted"]["paths"], json!(["late.ts"]));
    assert_eq!(fix.pressed(&offer), "whole");
}

/// Presses while `saved` writes a file in `place`, the name a folder had until the press.
fn pressed_while_saved_at(fix: &Fix, place: &Path) -> String {
    let offer = fix.offer();
    let aside = fix.aside();
    std::thread::scope(|scope| {
        scope.spawn(|| {
            let count = || fs::read_dir(aside.join("target")).map_or(4_000, Iterator::count);
            while count() == 4_000 {
                std::thread::yield_now();
            }
            fs::create_dir_all(place.join("src")).unwrap();
            fs::write(place.join("src/unsaved.ts"), "mine\n").unwrap();
        });
        fix.pressed(&offer)
    })
}

#[test]
fn a_folder_that_came_back_under_its_old_name_stays_and_can_be_asked_about() {
    for (is_of_the_check, names) in [(false, "uncommitted"), (true, "checked")] {
        let fix = Fix::started();
        fix.commit("a.ts", "fixed\n");
        fix.holds_many_files();
        let check = fix.check();
        let place = if is_of_the_check {
            check
        } else {
            fix.worktree.clone()
        };
        assert_eq!(
            pressed_while_saved_at(&fix, &place),
            "branch-kept",
            "{names}"
        );
        assert!(place.join("src/unsaved.ts").is_file(), "{names}");
        assert!(fix.scene.has_branch(&fix.started.branch), "{names}");
        assert!(!fix.aside().exists(), "{names}");
        let offer = fix.offer();
        let shown = &offer["shown"];
        let stands = if is_of_the_check {
            "branch-only"
        } else {
            "left-over"
        };
        assert_eq!(shown["stands"], stands);
        assert_eq!(shown[names]["paths"], json!(["src/unsaved.ts"]));
        assert_eq!(fix.pressed(&offer), "whole", "{names}");
        assert!(!place.exists() && !fix.scene.has_branch(&fix.started.branch));
    }
}

#[test]
fn a_fix_with_a_folder_of_each_name_names_what_is_in_both() {
    for with_a_git_file in [false, true] {
        let fix = Fix::started();
        fix.write("unsaved.ts", "mine\n");
        let record = recorded_admin(&fix.scene.repo.join(".git"), &fix.worktree).unwrap();
        let turn = turn_in(&fix.scene.repo);
        let aside = set_aside(&turn, &fix.worktree, Some(&record)).unwrap();
        fix.write("src/late.ts", "mine\n");
        if with_a_git_file {
            fix.write(".git", &format!("gitdir: {}\n", record.display()));
        }
        let offer = fix.offer();
        let shown = &offer["shown"];
        assert_eq!(shown["stands"], "half-deleted");
        assert_eq!(shown["worktree"], json!(aside));
        let in_folder = |folder: &Path, name: &str| {
            json!(format!(
                "{}/{name}",
                folder.file_name().unwrap().to_str().unwrap()
            ))
        };
        assert_eq!(
            shown["uncommitted"]["paths"],
            json!([
                in_folder(&aside, "unsaved.ts"),
                in_folder(&fix.worktree, "src/late.ts")
            ])
        );
        assert_eq!(fix.pressed(&offer), "whole");
        assert!(!aside.parent().unwrap().exists());
        assert!(!fix.scene.has_branch(&fix.started.branch));
    }
}

/// Git's own folder where the fix's was: somebody made a repository there.
#[test]
fn a_repository_under_the_old_name_is_kept() {
    let fix = Fix::started();
    fs::remove_dir_all(&fix.worktree).unwrap();
    fs::create_dir_all(fix.worktree.join(".git")).unwrap();
    assert_eq!(fix.refusal(), "fix-holds-repository");
}

/// A start that Atlas and Git both left on the way, once `writes` made what there is of its files.
fn cut_start(scene: &Scene, writes: impl FnOnce(&Path)) -> (String, PathBuf) {
    let turn = turn_in(&scene.repo);
    let place = "folder:src/widgets";
    let made = make_in(
        &turn,
        &scene.starts,
        &scene.fixes,
        &scene.repo,
        place,
        SHAPE,
    )
    .unwrap();
    let started = made.started(String::new());
    let worktree = PathBuf::from(started.worktree);
    writes(&worktree);
    (started.branch, worktree)
}

#[test]
fn a_start_that_stopped_on_the_way_is_said_so_and_its_own_files_are_no_loss() {
    let mut fix = Fix::started();
    let (branch, worktree) = cut_start(&fix.scene, |worktree| {
        fs::copy(fix.scene.repo.join("a.ts"), worktree.join("a.ts")).unwrap();
        fs::write(worktree.join("b.ts"), "tw").unwrap();
        fs::write(worktree.join("unsaved.ts"), "mine\n").unwrap();
    });
    assert_eq!(fix.scene.state_of(&branch), FixState::StartStopped);
    let offer = fix.offer_of(&branch).unwrap();
    let shown = &offer["shown"];
    assert_eq!(shown["stands"], "half-started");
    assert_eq!(shown["worktree"], json!(worktree));
    assert_eq!(shown["uncommitted"]["paths"], json!(["unsaved.ts"]));
    assert_eq!(
        (&shown["deleted"], &shown["commits"]),
        (&json!(0), &json!([]))
    );
    fix.started.branch.clone_from(&branch);
    assert_eq!(fix.pressed(&offer), "whole");
    assert!(!worktree.exists() && !fix.scene.has_branch(&branch));
}

#[test]
fn a_start_under_way_is_not_deleted() {
    let fix = Fix::started();
    let turn = turn_in(&fix.scene.repo);
    let place = "folder:src/widgets";
    let made = make_in(
        &turn,
        &fix.scene.starts,
        &fix.scene.fixes,
        &fix.scene.repo,
        place,
        SHAPE,
    );
    let made = made.unwrap();
    let branch = made.started(String::new()).branch;
    assert_eq!(fix.scene.state_of(&branch), FixState::Starting);
    assert_eq!(fix.offer_of(&branch), Err("fix-still-changing"));
    made.fill(&turn).unwrap();
    made.finish(&turn).unwrap();
    drop(made);
    assert_eq!(fix.scene.state_of(&branch), FixState::Open);
    assert_eq!(fix.offer_of(&branch).unwrap()["shown"]["stands"], "whole");
}

#[test]
fn others_change_the_repository_while_the_folder_is_deleted_and_the_branch_waits_for_them() {
    let turns = Turns::waiting_at_most(Duration::from_millis(20));
    let fix = Fix::started_with(turns.clone());
    fix.commit("a.ts", "fixed\n");
    fix.holds_many_files();
    let offer = fix.offer();
    let (aside, repo_root) = (fix.aside(), &fix.scene.repo);
    let (is_over, over) = std::sync::mpsc::channel::<()>();
    let told = std::thread::scope(|scope| {
        scope.spawn(move || {
            while !aside.exists() {
                std::thread::yield_now();
            }
            let others = loop {
                if let Ok(others) = turns.now([Claim::repository(repo_root)]) {
                    break others;
                }
                std::thread::yield_now();
            };
            let _ = over.recv();
            drop(others);
        });
        let told = fix.pressed(&offer);
        drop(is_over);
        told
    });
    assert_eq!(told, "branch-kept");
    assert!(!fix.aside().exists() && fix.scene.has_branch(&fix.started.branch));
    let offer = fix.offer();
    assert_eq!(offer["shown"]["stands"], "branch-only");
    assert_eq!(fix.pressed(&offer), "whole");
    assert!(!fix.scene.has_branch(&fix.started.branch));
}

/// A fix whose commit only its branch and `held` at the remote hold.
fn held_by_the_remote(turns: Turns) -> Fix {
    let fix = Fix::started_with(turns);
    fix.commit("a.ts", "fixed\n");
    let fixed = fix.git(&["rev-parse", "HEAD"]);
    fix.scene
        .git(&["update-ref", "refs/remotes/origin/held", fixed.trim()]);
    fix
}

fn prune(turn: &Turn, repo_root: &Path) {
    let gone = ["update-ref", "-d", "refs/remotes/origin/held"];
    crate::git::run_local(repo_root, crate::git::LocalRun::Write(turn), &gone).unwrap();
}

#[test]
fn a_prune_under_way_as_the_question_is_answered_goes_first_and_keeps_the_fix() {
    let turns = Turns::shared_with_nobody();
    let fix = held_by_the_remote(turns.clone());
    let offer = fix.offer();
    assert_eq!(offer["shown"]["commits"], json!([]));
    let fetch = turns
        .wait(claims_of(&fix.scene.repo, Part::Remote))
        .unwrap();
    std::thread::scope(|scope| {
        let (tell, told) = std::sync::mpsc::channel();
        let (fix, offer) = (&fix, &offer);
        scope.spawn(move || tell.send(fix.pressed(offer)));
        let early = told.recv_timeout(Duration::from_secs(1));
        prune(&fetch, &fix.scene.repo);
        drop(fetch);
        assert!(early.is_err(), "it was deleted beside the prune: {early:?}");
        assert_eq!(told.recv().unwrap(), "target-changed");
    });
    assert!(fix.stands_whole());
    assert_eq!(fix.offer()["shown"]["commits"].as_array().unwrap().len(), 1);
}

/// It waits until the folders are set aside, and what it took away is seen after them.
#[test]
fn a_prune_that_begins_after_the_last_look_leaves_every_commit_a_name() {
    for is_on_the_branch in [true, false] {
        let turns = Turns::shared_with_nobody();
        let fix = held_by_the_remote(turns.clone());
        if !is_on_the_branch {
            fix.git(&["reset", "-q", "--hard", "HEAD~1"]);
        }
        fix.holds_many_files();
        let repo_root = fix.scene.repo.clone();
        let (line, root) = (turns.clone(), repo_root.clone());
        fix.until_it_ends(move || {
            // Whoever holds a turn is refused another, so a thread of its own asks.
            let asks = || line.now(claims_of(&root, Part::Remote)).is_err();
            let is_kept_out = std::thread::scope(|scope| scope.spawn(asks).join().unwrap());
            is_kept_out
                .then_some(())
                .ok_or_else(|| "a fetch may run".into())
        });
        let offer = fix.offer();
        assert_eq!(offer["shown"]["commits"], json!([]));
        assert_eq!(offer["shown"]["unnamedCommits"], 0);
        let aside = fix.aside();
        let until = Instant::now() + Duration::from_secs(20);
        let told = std::thread::scope(|scope| {
            scope.spawn(|| {
                while !aside.exists() {
                    assert!(Instant::now() < until, "the folder was never set aside");
                    std::thread::yield_now();
                }
                let fetch = turns.wait(claims_of(&repo_root, Part::Remote)).unwrap();
                prune(&fetch, &repo_root);
            });
            fix.pressed(&offer)
        });
        assert_eq!(told, "branch-kept");
        let shown = &fix.offer()["shown"];
        let commits = shown["commits"].as_array().unwrap().len();
        let unnamed = shown["unnamedCommits"].as_u64().unwrap();
        let expected = if is_on_the_branch { (1, 0) } else { (0, 1) };
        assert_eq!((commits, unnamed), expected);
        assert_eq!(fix.pressed(&fix.offer()), "whole");
    }
}

/// A link a job left in the worktree, or in place of it or of a check worktree, goes as a link.
#[cfg(unix)]
#[test]
fn no_link_is_followed() {
    use std::os::unix::fs::symlink;

    let fix = Fix::started();
    let outside = fix.scene.elsewhere.join("kept");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("note.txt"), "kept\n").unwrap();
    symlink(&outside, fix.worktree.join("linked")).unwrap();
    let check = super::super::new_check_place(&fix.worktree).unwrap();
    fs::remove_dir(&check).unwrap();
    symlink(&outside, &check).unwrap();
    assert_eq!(fix.pressed(&fix.offer()), "whole");
    assert!(!fix.worktree.exists() && fs::symlink_metadata(&check).is_err());
    assert!(outside.join("note.txt").is_file());

    let fix = Fix::started();
    let renamed = fix.scene.elsewhere.join("renamed");
    fs::rename(&fix.worktree, &renamed).unwrap();
    symlink(&renamed, &fix.worktree).unwrap();
    assert_eq!(fix.refusal(), "fix-branch-in-use");
    assert!(renamed.join(".git").is_file());
}

#[test]
fn the_worktree_of_its_check_goes_with_it_and_another_fixs_stays() {
    let fix = Fix::started();
    let other = fix.scene.start("folder:src/widgets", SHAPE).unwrap();
    let made_for = |worktree: &str| {
        let place = super::super::new_check_place(Path::new(worktree)).unwrap();
        let path = place.to_string_lossy();
        fix.scene.git(&["worktree", "add", "-q", "--detach", &path]);
        fs::write(place.join("copied.test.ts"), "check\n").unwrap();
        place
    };
    let [own, others] = [&fix.started.worktree, &other.worktree].map(|path| made_for(path));
    assert_eq!(fix.pressed(&fix.offer()), "whole");
    assert!(!own.exists() && others.exists());
}

#[cfg(unix)]
#[test]
fn a_folder_that_went_half_way_says_so_keeps_its_branch_and_can_be_asked_again() {
    use std::os::unix::fs::PermissionsExt;

    let fix = Fix::started();
    fix.commit("a.ts", "fixed\n");
    // The last folder the disk names, so whatever goes in that order has gone before it.
    for n in 0..200 {
        fix.write(&format!("shut-{n}/held.md"), "mine\n");
    }
    let entries = fs::read_dir(&fix.worktree).unwrap();
    let folders = entries.map(|entry| entry.unwrap().path());
    let is_shut = |path: &PathBuf| path.to_string_lossy().contains("/shut-");
    let shut = folders.filter(is_shut).last().unwrap();
    let mode = |mode| fs::set_permissions(&shut, fs::Permissions::from_mode(mode)).unwrap();
    mode(0o500);
    assert_eq!(fix.pressed(&fix.offer()), "fix-worktree-partly-deleted");
    let aside = fix.aside();
    let held = shut.strip_prefix(&fix.worktree).unwrap().join("held.md");
    assert!(aside.join(".git").is_file() && fix.scene.has_branch(&fix.started.branch));
    assert_eq!(fix.offer()["shown"]["uncommitted"]["paths"], json!([held]));
    let mode = |mode| {
        let shut = aside.join(held.parent().unwrap());
        fs::set_permissions(shut, fs::Permissions::from_mode(mode)).unwrap();
    };
    mode(0o700);
    assert_eq!(fix.pressed(&fix.offer()), "whole");
}

#[test]
fn a_branch_git_would_not_delete_is_said_to_stand() {
    let fix = Fix::started();
    let lock = format!(".git/refs/heads/{}.lock", fix.started.branch);
    fs::write(fix.scene.repo.join(&lock), "").unwrap();
    assert_eq!(fix.pressed(&fix.offer()), "branch-kept");
    assert!(!fix.worktree.exists());
    fs::remove_file(fix.scene.repo.join(lock)).unwrap();
    assert!(fix.scene.has_branch(&fix.started.branch));
}

#[cfg(unix)]
#[test]
fn a_git_that_stopped_is_told_by_what_is_there_and_unknown_only_when_nobody_can_say() {
    use std::time::Duration;

    use crate::test_git::stand_in;

    let fix = Fix::started();
    let place = fix.place();
    let turn = turn_in(&fix.scene.repo);
    let tip = fix.scene.git(&["rev-parse", &place.branch]);
    let deleted_with = |never_ends: &str| {
        let stand_ins = fix.data.join(never_ends);
        fs::create_dir_all(&stand_ins).unwrap();
        test_git_settings::git_that_never_finishes(&stand_ins, never_ends);
        let _installed = stand_in::install(&stand_ins, Duration::from_secs(1));
        delete_branch(&turn, &place, tip.trim())
    };
    assert_eq!(deleted_with("update-ref"), Became::NotDone(()));
    assert_eq!(deleted_with("-c"), Became::Unknown);
    assert_eq!(
        delete_branch(&turn, &place, &"1".repeat(40)),
        Became::NotDone(())
    );
    assert!(fix.stands_whole());
    assert_eq!(delete_branch(&turn, &place, tip.trim()), Became::Done(()));
}
