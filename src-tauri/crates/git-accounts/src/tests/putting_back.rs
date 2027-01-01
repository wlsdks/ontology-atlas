use git_calls::accepted_keys::accepted_in;

use super::*;

#[test]
fn only_the_latest_choice_of_a_repository_is_put_back() {
    let world = World::new("accounts-undo-older");
    world.origin("git@github.com:acme/app.git");
    let (one, two) = (world.key("one"), world.key("two"));
    let first = world.add("First", "kim@first.example", &with_key(&one));
    let second = world.add("Second", "kim@second.example", &with_key(&two));
    let beside = world.repo.top.join("beside");
    let spelled = beside.display().to_string();
    world.repo.committed_by(&world.repo.work);
    world.repo.git(&["worktree", "add", "-q", &spelled]);

    let older = world.choose(&first).unwrap();
    let listed = json!({ "kind": "listed", "id": second });
    let newer = world.choose_in(&beside, &listed, None).unwrap();
    assert_eq!(world.put_back(older), Err("git-account-undo-gone".into()));
    assert_eq!(world.own("core.sshCommand"), Some(command_of(&two)));
    assert_eq!(accepted_in(&world.repo.work), Some(command_of(&two)));

    world.put_back(newer).unwrap();
    assert_eq!(accepted_in(&world.repo.work), Some(command_of(&one)));
    world.put_back(older).unwrap();
    assert_eq!(accepted_in(&world.repo.work), None);
}

#[test]
fn a_key_line_changed_since_stays_and_what_stayed_is_told() {
    let world = World::new("accounts-undo-part");
    world.origin("git@github.com:acme/app.git");
    let (one, two) = (world.key("one"), world.key("two"));
    let first = world.add("First", "kim@first.example", &with_key(&one));
    let second = world.add("Second", "kim@second.example", &with_key(&two));
    world.choose(&first).unwrap();
    let undo = world.choose(&second).unwrap();
    let third = command_of(&world.key("third"));
    world.repo.git(&["config", "core.sshCommand", &third]);

    let did = world.put_back(undo).unwrap();
    assert_eq!(
        did,
        json!({ "left": ["core.sshCommand"], "staysListed": null })
    );
    assert_eq!(world.own("core.sshCommand"), Some(third));
    assert_eq!(
        world.own("user.email").as_deref(),
        Some("kim@first.example")
    );
    assert_eq!(accepted_in(&world.repo.work), Some(command_of(&two)));
    let chosen = json!({ "kind": "account", "id": first, "matches": false });
    assert_eq!(world.here()["chosen"], chosen);
}

#[test]
fn a_whole_way_back_leaves_nothing() {
    let world = World::new("accounts-undo-whole");
    let work = world.add("Work", "kim@work.example", &as_computer());
    let undo = world.choose(&work).unwrap();
    assert_eq!(
        world.put_back(undo),
        Ok(json!({ "left": [], "staysListed": null }))
    );
}
