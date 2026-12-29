//! When a wait needs a person, and where that is said.

use super::*;

const DAY: i64 = 24 * 60;

fn edits(world: &World) {
    fs::write(world.work.join("a.md"), "mine\n").unwrap();
}

#[test]
fn a_wait_needs_a_person_once_it_held_an_hour_and_the_commits_are_a_day_old() {
    let mut world = World::switched_on("auto-pull-long-wait");
    world.others_push(&[("a.md", "changed\n")]);
    edits(&world);
    world.after_minutes(0);
    let since = Some(world.time());
    world.after_minutes(2 * 60);
    assert_eq!(world.read().waits_since_at, since);
    assert_eq!(world.need_kinds(), Vec::<Value>::new(), "commits of today");
    world.after_minutes(DAY);
    assert_eq!(world.need_kinds(), ["files"]);
    let at = serde_json::to_value(since).unwrap();
    assert_eq!(world.needs()[0]["waitsSinceAt"], at);

    // A start forgets since when it waits, but the commits are old all the same.
    world.starts_again();
    world.after_minutes(0);
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
    world.after_minutes(60);
    assert_eq!(world.need_kinds(), ["files"]);
    world.git(&["restore", "a.md"]);
    world.after_minutes(1);
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
    assert_eq!(world.read().waits_since_at, None);
}

#[test]
fn an_agent_needs_a_person_only_while_it_waits_for_one() {
    let mut world = World::switched_on("auto-pull-agent-waits");
    world.others_push(&[("a.md", "changed\n")]);
    for (there, is_waiting) in [
        (AgentThere::Works, false),
        (AgentThere::WaitsForAnswer, true),
    ] {
        world.agent_in(Box::new(move |_| Some(there)));
        world.after_minutes(2 * DAY);
        let told = json!({ "kind": "agent", "isWaiting": is_waiting, "commits": 1 });
        assert_eq!(world.state(), told);
        world.after_minutes(60);
        assert_eq!(world.need_kinds().len(), usize::from(is_waiting));
    }
}

/// Switched on in one folder, looked at in another.
#[test]
fn a_need_names_every_folder_a_page_opened_of_the_repository() {
    let mut world = World::switched_on("auto-pull-two-folders");
    let (work, feat) = (world.work.clone(), world.dir.join("feat"));
    world.git(&[
        "worktree",
        "add",
        "-q",
        "-b",
        "feat/x",
        feat.to_str().unwrap(),
    ]);
    world.git(&["worktree", "add", "-q", "-f", "../second", "main"]);
    world.others_push(&[("a.md", "changed\n")]);
    world.read();
    world.after_minutes(0);
    assert_eq!(world.needs()[0]["folders"], json!([work]));
    world.opens(feat.clone());
    world.read();
    assert_eq!(
        world.needs()[0]["folders"],
        json!([feat, work]),
        "told at once"
    );
    world.after_minutes(1);
    assert_eq!(world.needs()[0]["folders"], json!([feat, work]));
}

#[test]
fn a_look_after_an_act_of_the_page_is_wanted_for_its_repository_alone() {
    let world = World::switched_on("auto-pull-look");
    let repository = repository_folder(&world.work);
    let begins = || world.pull.standings().begins(&repository, false);
    assert!(begins(), "the switch");
    world.pull.standings().ends(&repository);
    assert!(!begins());
    world.read();
    world.pull.looks_now(world.open.to_str().unwrap());
    assert!(begins());
    world.pull.looks_now(world.open.to_str().unwrap());
    assert!(!begins(), "one at a time");
    assert!(world.pull.standings().ends(&repository), "and then again");
    assert!(begins());
}

#[test]
fn after_a_start_a_need_names_every_folder_on_the_list_before_a_page_opens_one() {
    let mut world = World::switched_on("auto-pull-need-after-start");
    let (work, feat) = (world.work.clone(), world.dir.join("feat"));
    let path = feat.to_str().unwrap();
    world.git(&["worktree", "add", "-q", "-b", "feat/x", path]);
    world.git(&["worktree", "add", "-q", "-f", "../second", "main"]);
    world.scope = None;
    let on_the_list = [work.clone(), feat.clone(), world.others.clone()];
    world.scope = Some(EnforcedScope::granting(&on_the_list));
    world.others_push(&[("a.md", "changed\n")]);
    world.starts_again();
    world.after_minutes(0);
    assert_eq!(world.needs()[0]["folders"], json!([feat, work]));
    let repository = repository_folder(&work);
    world.pull.asks_now(path);
    assert!(world.pull.standings().of(&repository).is_ask_due);
}
