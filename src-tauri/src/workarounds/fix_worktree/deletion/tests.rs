//! The act as the page asks for it, on real repositories.

use std::sync::Mutex;

use act_door::{Catalogue, CatalogueBuilder, Dispatched, Door, Turns};
use serde_json::{Value, json};
use tokio::runtime::{Builder, Runtime};
use workaround_count::{FixStarted, FixState};

use super::super::tests::{FOLDER, SHAPE, Scene};
use super::*;
use crate::test_folder::TestFolder;
use crate::transports::page::tests::MINT;

const ACT: &str = "fix_worktree_delete";

type AsItEnds = Box<dyn FnMut() -> Result<(), String> + Send>;

struct App {
    starts: Arc<FixStarts>,
    fixes: PathBuf,
    /// What an agent does until its conversation is over.
    as_it_ends: Mutex<AsItEnds>,
}

impl FixesOfTheApp for App {
    fn starts(&self) -> &FixStarts {
        &self.starts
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

impl Fix {
    fn started() -> Self {
        let scene = Scene::new();
        // Before the start, so the fix ignores them too.
        fs::write(
            scene.repo.join(".gitignore"),
            "/target/\n/notes/\n.env.local\n",
        )
        .unwrap();
        scene.git(&["add", ".gitignore"]);
        scene.git(&["commit", "-qm", "ignore"]);
        let started = scene.start(FOLDER, SHAPE).unwrap();
        let app = Arc::new(App {
            starts: Arc::clone(&scene.starts),
            fixes: scene.fixes.clone(),
            as_it_ends: Mutex::new(Box::new(|| Ok(()))),
        });
        let data = TestFolder::canonical("fix-acts");
        let door = Door::with_log_in(data.to_path_buf(), Turns::shared_with_nobody());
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
            "worktree": fix.started.worktree,
            "commits": [], "moreCommits": 0,
            "uncommitted": nothing, "leftOut": nothing, "ignored": nothing,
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
        log.contains(&fix.started.branch) && log.contains("done"),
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
    let offer = fix.offer();
    let shown = &offer["shown"];
    assert_eq!(shown["commits"][0]["subject"], "change b.ts");
    assert_eq!(shown["commits"].as_array().unwrap().len(), 1);
    assert_eq!(shown["uncommitted"]["paths"], json!(["a.ts", "new.ts"]));
    assert_eq!(shown["leftOut"]["paths"], json!([".claude/settings.json"]));
    assert_eq!(shown["ignored"]["paths"], json!([".env.local", "notes/"]));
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
    let changes: [(&str, Change); 7] = [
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
    let cases: [(&str, &str, Holds); 10] = [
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
fn a_worktree_moved_or_deleted_by_hand_is_gone_and_its_branch_stays() {
    type Moves = fn(&Fix);
    let cases: [(&str, Moves); 3] = [
        ("deleted", |fix| {
            fs::remove_dir_all(&fix.worktree).unwrap();
        }),
        ("moved by Git", |fix| {
            let moved = fix.scene.elsewhere.join("moved");
            let moved = moved.to_string_lossy();
            fix.scene
                .git(&["worktree", "move", &fix.started.worktree, &moved]);
        }),
        ("renamed", |fix| {
            fs::rename(&fix.worktree, fix.scene.elsewhere.join("renamed")).unwrap();
        }),
    ];
    for (what, moves) in cases {
        let fix = Fix::started();
        moves(&fix);
        assert_eq!(fix.refusal(), "fix-worktree-gone", "{what}");
        assert_eq!(
            fix.scene.state_of(&fix.started.fix_id),
            FixState::WorktreeGone
        );
        assert!(fix.scene.has_branch(&fix.started.branch), "{what}");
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
    assert_eq!(fix.refusal(), "fix-worktree-gone");
    assert!(renamed.join(".git").is_file());
}

#[test]
fn the_worktree_of_its_check_goes_with_it_and_another_fixs_stays() {
    let fix = Fix::started();
    let other = fix.scene.start("folder:src/widgets", SHAPE).unwrap();
    let check_of = |worktree: &str| {
        let place = super::super::new_check_place(Path::new(worktree)).unwrap();
        let path = place.to_string_lossy();
        fix.scene.git(&["worktree", "add", "-q", "--detach", &path]);
        fs::write(place.join("copied.test.ts"), "check\n").unwrap();
        place
    };
    let [own, others] = [&fix.started.worktree, &other.worktree].map(|path| check_of(path));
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
    assert!(fix.stands_whole() && shut.join("held.md").is_file());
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
    use crate::workarounds::fix_worktree::tests::turn_in;

    let fix = Fix::started();
    let place = FixPlace {
        group: group_of(&fix.scene.fixes, &fix.scene.repo),
        repo_root: fix.scene.repo.clone(),
        branch: fix.started.branch.clone(),
    };
    let turn = turn_in(&fix.scene.repo);
    let tip = fix.scene.git(&["rev-parse", &place.branch]);
    let deleted_with = |never_ends: &str| {
        let stand_ins = fix.data.join(never_ends);
        fs::create_dir_all(&stand_ins).unwrap();
        stand_in::git_that_never_finishes(&stand_ins, never_ends);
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
