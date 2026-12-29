use act_door::Performs;
use atlas_contract::{Act, Budget};

use super::*;
use crate::operations::{AutoPullSet, MainForward, MainForwardInput};

/// The press of the page, its offer and its line in the log included.
fn press(world: &World, is_on: bool) {
    let input = json!({ "vaultPath": world.open, "isOn": is_on });
    let input = serde_json::from_value(input).unwrap();
    let pull = Arc::new(world.pull.clone());
    let budget = Budget::of(AutoPullSet::DEADLINE);
    let pressed = world
        .door
        .by_person::<AutoPullSet, _>(&pull, input, &budget);
    pressed.unwrap();
}

#[test]
fn a_press_switches_it_on_for_the_repository_and_the_next_start_checks_it() {
    let mut world = World::new("auto-pull-switch");
    let now = world.read();
    assert!(!now.is_on);
    assert_eq!(now.branch.as_deref(), Some("main"));
    assert_eq!(world.state(), json!({ "kind": "off" }));

    press(&world, true);
    let log = fs::read_to_string(world.dir.join("app/acts.log")).unwrap();
    assert!(
        log.contains("auto_pull_set") && !log.contains("\"by\""),
        "{log}"
    );
    let kept = fs::read_to_string(world.dir.join("app/git-auto-pull.json")).unwrap();
    let kept: Value = serde_json::from_str(&kept).unwrap();
    let repository = world.work.join(".git");
    assert_eq!(
        kept["repositories"][repository.to_str().unwrap()]["folder"],
        json!(world.work)
    );
    assert_eq!(world.state(), json!({ "kind": "checking", "before": null }));

    let after = world.others_push(&[("a.md", "changed\n")]);
    world.starts_again();
    world.after_minutes(0);
    assert_eq!(world.main(), after, "another start found it on");

    press(&world, false);
    world.others_push(&[("a.md", "again\n")]);
    world.after_minutes(10);
    assert_eq!(world.main(), after);
    assert_eq!(world.state(), json!({ "kind": "off" }));
    assert_eq!(
        world.read().moves.len(),
        1,
        "the move it made is still told"
    );
}

#[test]
fn a_folder_taken_off_the_list_is_not_checked() {
    let mut world = World::switched_on("auto-pull-off-list");
    let before = world.main();
    world.others_push(&[("a.md", "changed\n")]);
    let work = world.work.clone();
    world.opens(world.dir.join("others"));
    world.after_minutes(0);
    assert_eq!(world.main(), before);
    world.opens(work);
    world.after_minutes(1);
    assert_ne!(world.main(), before);
}

/// Nobody can move `main` through the page while the switch is off.
#[test]
fn the_move_is_refused_where_it_is_off() {
    let world = World::new("auto-pull-refuses-off");
    world.others_push(&[("a.md", "changed\n")]);
    world.git(&["fetch", "-q", "origin"]);
    let input = MainForwardInput::of(&world.work).unwrap();
    let budget = Budget::of(MainForward::DEADLINE);
    let offered = Performs::<MainForward>::offer(&world.pull, input, &budget);
    assert!(offered.is_err());
}

/// The work in the folder where it was pressed is done, and its worktree gone.
#[test]
fn a_start_finds_the_repository_by_another_of_its_folders() {
    let mut world = World::new("auto-pull-kept-gone");
    let (work, feat) = (world.work.clone(), world.dir.join("feat"));
    let path = feat.to_str().unwrap();
    world.git(&["worktree", "add", "-q", "-b", "feat/x", path]);
    world.opens(feat.clone());
    press(&world, true);
    world.git(&["worktree", "remove", path]);
    world.opens(work);
    world.starts_again();
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    assert_eq!(world.main(), after);
}
