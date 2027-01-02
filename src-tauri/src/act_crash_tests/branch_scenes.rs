//! What each act on branches and stashes can change in a test, for the crash at each step.

use std::path::Path;
use std::process::Command;

use act_door::{CatalogueBuilder, Door};
use serde_json::{Value, json};

use super::Scene;
use crate::branch_acts::{BranchActs, register};
use crate::test_folder::TestFolder;

pub(super) fn git(folder: &Path, args: &[&str]) -> String {
    let out = Command::new("git").args(args).current_dir(folder).output();
    let out = out.unwrap();
    assert!(out.status.success(), "git {args:?}");
    String::from_utf8(out.stdout).unwrap().trim().to_string()
}

/// `act` on a repository whose other branch has one file more, and where one file is new.
pub(super) fn branch_scene(act: &str, door: Door) -> Scene {
    let folder = TestFolder::canonical("branch-acts");
    let work = folder.join("내 작업");
    test_git_settings::repository(&work, &test_git_settings::TESTER);
    git(&work, &["commit", "-q", "--allow-empty", "-m", "start"]);
    git(&work, &["switch", "-q", "-c", "기능"]);
    let (theirs, new) = (work.join("그쪽 것.md"), work.join("새 것.md"));
    std::fs::write(&theirs, "theirs\n").unwrap();
    git(&work, &["add", "."]);
    git(&work, &["commit", "-q", "-m", "theirs"]);
    git(&work, &["switch", "-q", "main"]);
    std::fs::write(&new, "new\n").unwrap();
    let seen = json!({ "branch": "main", "head": git(&work, &["rev-parse", "HEAD"]) });
    let stashed = || {
        git(&work, &["stash", "push", "-q", "-u"]);
        json!({ "stash": git(&work, &["rev-parse", "refs/stash"]) })
    };
    let list = work.join(".git/refs/stash");
    let (more, flips) = match act {
        "branch_create" => (
            json!({ "name": "새것", "start": { "kind": "here" }, "seen": seen }),
            work.join(".git/refs/heads/새것"),
        ),
        "branch_rename" => (
            json!({ "branch": "기능", "name": "새이름" }),
            work.join(".git/refs/heads/새이름"),
        ),
        "branches_delete" | "branches_restore" => {
            let reference = "refs/heads/합친-것";
            let hash = git(&work, &["rev-parse", "HEAD"]);
            if act == "branches_delete" {
                git(&work, &["update-ref", reference, &hash]);
            }
            let more = json!({ "branches": [{ "name": "합친-것", "hash": hash }] });
            (more, work.join(".git").join(reference))
        }
        "branch_switch" => {
            let to = json!({ "kind": "local", "branch": "기능" });
            let more = json!({ "to": to, "changes": "bring", "seen": seen });
            (more, theirs)
        }
        "branch_merge" => {
            // Of two sides, beside an edit Git was told not to show.
            let ours = work.join("우리 것.md");
            std::fs::write(&ours, "ours\n").unwrap();
            git(&work, &["add", "우리 것.md"]);
            git(&work, &["commit", "-q", "-m", "ours"]);
            git(&work, &["update-index", "--assume-unchanged", "우리 것.md"]);
            std::fs::write(&ours, "hidden\n").unwrap();
            let seen = json!({ "branch": "main", "head": git(&work, &["rev-parse", "HEAD"]) });
            let from = json!({ "kind": "local", "branch": "기능" });
            let commit = git(&work, &["rev-parse", "기능"]);
            let more =
                json!({ "from": from, "commit": commit, "seen": seen, "atConflict": "refuse" });
            (more, theirs)
        }
        "merge_undo" => {
            let before = git(&work, &["rev-parse", "HEAD"]);
            git(&work, &["merge", "-q", "기능"]);
            let commit = git(&work, &["rev-parse", "HEAD"]);
            let more = json!({ "branch": "main", "before": before, "commit": commit });
            (more, theirs)
        }
        "stash_make" => (json!({ "message": "급한 일" }), new),
        "stash_return" => (stashed(), new),
        "stash_drop" => (stashed(), list),
        "stash_restore" => {
            let more = stashed();
            git(&work, &["stash", "drop", "-q"]);
            (more, list)
        }
        _ => panic!("{act} is no act on branches"),
    };
    let mut input = json!({ "vaultPath": work });
    let Value::Object(more) = more else {
        unreachable!("each asks for something")
    };
    input.as_object_mut().unwrap().extend(more);
    let mut catalogue = CatalogueBuilder::with_door(door);
    register(&mut catalogue, &BranchActs);
    Scene {
        catalogue,
        input,
        flips,
        keeps: Box::new(folder),
    }
}
