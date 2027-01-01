//! The acts as the page asks for them.

use std::fs;
use std::sync::LazyLock;

use act_door::{CatalogueBuilder, Door, PageMint, Turns};
use serde_json::{Value, json};
use shown_changes::second_names::SecondNames;
use test_acts::Acts;
use tokio::runtime::Builder;

use crate::BranchActs;
use crate::test_support::Planted;

static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("only this module asks for it"));

fn atlas(repo: &Planted) -> Acts {
    let door = Door::with_log_in(repo.dir.join("atlas"), Turns::shared_with_nobody());
    let mut catalogue = CatalogueBuilder::with_door(door);
    super::register(&mut catalogue, &BranchActs);
    Acts::of(catalogue, Builder::new_multi_thread(), || MINT.caller())
}

#[test]
fn a_change_since_the_offer_stops_the_press_and_the_next_offer_names_it() {
    let repo = Planted::new("door-changed", &[("a 가.md", "a\n")]);
    repo.branch_with("기능", &[("a 가.md", "theirs\n")]);
    let atlas = atlas(&repo);
    let here = repo.here();
    let asked = json!({
        "vaultPath": repo.work,
        "to": { "kind": "local", "branch": "기능" },
        "changes": "bring",
        "seen": { "branch": here.branch, "head": here.head },
    });
    let offer = atlas.offer("branch_switch", &asked).unwrap();
    assert_eq!(offer["shown"], json!({ "kind": "ready" }));

    repo.write("a 가.md", "mine\n");
    let before = repo.everything();
    let ended = atlas.pressed(&offer).unwrap();
    assert_eq!(ended[0]["failure"]["code"], "target-changed", "{ended}");
    assert_eq!(repo.everything(), before);

    let offer = atlas.offer("branch_switch", &asked).unwrap();
    let why = json!({ "kind": "in-way", "changed": ["a 가.md"], "new": [], "ignored": [] });
    assert_eq!(offer["shown"], json!({ "kind": "refused", "why": why }));
    assert_eq!(atlas.pressed(&offer), Ok(json!([])));
    assert_eq!(repo.everything(), before);
}

/// What was typed can be private, and the log is kept.
#[test]
fn the_log_holds_the_hash_of_a_stash_and_not_its_name() {
    let repo = Planted::new("door-log", &[("a 가.md", "a\n")]);
    repo.write("a 가.md", "mine\n");
    let atlas = atlas(&repo);
    let asked = json!({ "vaultPath": repo.work, "message": "비밀 이름" });
    let offer = atlas.offer("stash_make", &asked).unwrap();
    let ended: Value = atlas.pressed(&offer).unwrap();
    let stash = ended[0]["did"]["stash"].as_str().unwrap();
    assert_eq!(repo.stashes(), [stash]);
    let log = fs::read_to_string(repo.dir.join("atlas/acts.log")).unwrap();
    assert!(log.contains(stash) && !log.contains("비밀"), "{log}");
}

/// Edits that a press which was cut off left in a commit alone are offered first, beside a file in the way.
#[test]
fn a_press_of_merge_lists_the_edits_that_an_earlier_one_left_before_anything_stands_against_it() {
    let repo = Planted::new("door-edits-aside", &[("a 가.md", "a\n"), ("b.md", "b\n")]);
    repo.branch_with("기능", &[("c.md", "theirs\n")]);
    repo.write("a 가.md", "mine\n");
    let edits = repo.git(&["stash", "create"]);
    let mut note = SecondNames::of(&repo.work, Vec::new(), false)
        .unwrap()
        .unwrap();
    note.note_edits(&edits).unwrap();
    drop(note);
    repo.git(&["checkout", "-q", "--", "a 가.md"]);
    repo.write("c.md", "in the way\n");
    let atlas = atlas(&repo);
    let here = repo.here();
    let asked = json!({
        "vaultPath": repo.work,
        "from": { "kind": "local", "branch": "기능" },
        "commit": repo.git(&["rev-parse", "기능"]),
        "seen": { "branch": here.branch, "head": here.head },
        "atConflict": "refuse",
    });
    let offer = atlas.offer("branch_merge", &asked).unwrap();
    assert_eq!(offer["shown"], json!({ "kind": "ready" }));
    let ended = atlas.pressed(&offer).unwrap();
    let did = &ended[0]["did"];
    assert_eq!(did["why"]["kind"], "found-aside", "{ended}");
    assert_eq!(did["why"]["found"]["stashes"], json!([edits]), "{ended}");
    assert_eq!(repo.stashes(), [edits]);
    let offer = atlas.offer("branch_merge", &asked).unwrap();
    let why = json!({ "kind": "in-way", "changed": [], "new": ["c.md"], "ignored": [] });
    assert_eq!(offer["shown"], json!({ "kind": "refused", "why": why }));
}

#[test]
fn the_log_holds_each_deleted_branch_with_its_commit() {
    let repo = Planted::new("door-branches", &[("a 가.md", "a\n")]);
    let hash = repo.head();
    for name in ["기능/하나", "two"] {
        repo.git(&["branch", "--no-track", name]);
    }
    let atlas = atlas(&repo);
    let branches = json!([{ "name": "기능/하나", "hash": hash }, { "name": "two", "hash": hash }]);
    let asked = json!({ "vaultPath": repo.work, "branches": branches });
    let offer = atlas.offer("branches_delete", &asked).unwrap();
    assert_eq!(offer["shown"], json!({ "kind": "ready" }));
    let ended = atlas.pressed(&offer).unwrap();
    assert_eq!(
        ended[0]["did"],
        json!({ "kind": "deleted", "deleted": branches, "left": [] })
    );
    let log = fs::read_to_string(repo.dir.join("atlas/acts.log")).unwrap();
    for name in ["기능/하나", "two"] {
        assert!(log.contains(&format!("{hash} {name}")), "{log}");
    }
    let offer = atlas.offer("branches_restore", &asked).unwrap();
    let ended = atlas.pressed(&offer).unwrap();
    assert_eq!(
        ended[0]["did"]["restored"],
        json!(["기능/하나", "two"]),
        "{ended}"
    );
}
