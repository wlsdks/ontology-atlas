//! The switch holds for the branch and the address a person pressed it on, and for nothing else.

use super::*;

#[track_caller]
fn stands_until_pressed_again(world: &World, because: &Value) {
    let before = world.git(&["for-each-ref"]);
    world.after_minutes(0);
    world.after_minutes(10);
    assert_eq!(world.state()["because"], *because);
    assert_eq!(world.need_kinds(), ["stopped"]);
    assert_eq!(world.git(&["for-each-ref"]), before, "asked or moved");
}

#[test]
fn an_origin_of_another_address_is_neither_asked_nor_followed() {
    let world = World::switched_on("auto-pull-other-address");
    world.after_minutes(0);
    let other = world.dir.join("other.git");
    let made = git_in(
        &world.dir,
        &["clone", "-q", "--bare", "others", "other.git"],
    );
    assert_eq!(made, "");
    let later = world.dir.join("later");
    git_in(&world.dir, &["clone", "-q", "other.git", "later"]);
    test_git_settings::set(&later, &test_git_settings::TESTER);
    let after = commit_in(&later, &[("a.md", "elsewhere\n")], "elsewhere");
    git_in(&later, &["push", "-q", "origin", "main"]);
    world.git(&["config", "remote.origin.url", other.to_str().unwrap()]);
    stands_until_pressed_again(&world, &json!({ "kind": "other-address" }));
    world.switch(true);
    world.after_minutes(0);
    assert_eq!(world.main(), after);
}

/// The first fetch of a repository can learn which branch is origin's default one.
#[test]
fn a_default_branch_of_another_name_is_not_moved() {
    let world = World::switched_on("auto-pull-other-branch");
    git_in(&world.others, &["switch", "-q", "-c", "develop"]);
    commit_in(&world.others, &[("a.md", "changed\n")], "of develop");
    git_in(&world.others, &["push", "-q", "origin", "develop"]);
    world.git(&["fetch", "-q", "origin"]);
    world.git(&["branch", "-q", "--track", "develop", "origin/develop"]);
    world.git(&["branch", "-q", "-f", "develop", "origin/develop~1"]);
    world.git(&["remote", "set-head", "origin", "develop"]);
    let because = json!({ "kind": "other-branch", "branch": "develop" });
    stands_until_pressed_again(&world, &because);
    assert_eq!(world.read().branch.as_deref(), Some("main"));
}

#[test]
fn a_branch_that_origin_renamed_is_told_instead_of_up_to_date() {
    let world = World::switched_on("auto-pull-renamed");
    world.after_minutes(0);
    assert_eq!(world.state()["kind"], "current");
    let origin = world.dir.join("origin.git");
    git_in(&origin, &["branch", "-m", "main", "trunk"]);
    world.after_minutes(10);
    let gone = json!({ "kind": "stopped", "because": { "kind": "branch-gone" }, "commits": 0 });
    assert_eq!(world.state(), gone);
    assert_eq!(world.need_kinds(), ["stopped"]);
    world.git(&["update-ref", "-d", "refs/remotes/origin/main"]);
    world.after_minutes(1);
    assert_eq!(world.state(), gone, "somebody pruned it");
    git_in(&origin, &["branch", "-m", "trunk", "main"]);
    world.after_minutes(10);
    assert_eq!(world.state()["kind"], "current");
}

/// A person's fetch pruned it, and nobody switched anything on.
#[test]
fn a_branch_that_origin_lacks_is_no_fault_while_the_switch_is_off() {
    let world = World::new("auto-pull-off-renamed");
    git_in(
        &world.dir.join("origin.git"),
        &["branch", "-m", "main", "trunk"],
    );
    world.git(&["fetch", "-q", "--prune", "origin"]);
    world.after_minutes(0);
    assert_eq!(world.state(), json!({ "kind": "no-origin-branch" }));
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
    assert_eq!(world.read().branch.as_deref(), Some("main"));
    // As the panel says: `git remote set-head origin -a`, and then the branch itself.
    world.git(&["remote", "set-head", "origin", "-a"]);
    assert_eq!(world.state(), json!({ "kind": "no-branch" }));
    assert_eq!(world.read().branch.as_deref(), Some("trunk"));
    world.git(&["switch", "-q", "trunk"]);
    assert_eq!(world.state(), json!({ "kind": "off" }));
}
