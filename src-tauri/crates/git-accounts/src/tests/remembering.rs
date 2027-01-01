use super::*;

#[test]
fn the_list_changes_no_repository() {
    let mut world = World::new("accounts-list");
    world.origin("git@github.com:acme/app.git");
    let key = world.key("key");
    let work = world.add("Work", "kim@work.example", &with_key(&key));
    world.choose(&work).unwrap();
    let config = world.config();

    let mut edited = typed("Acme", "kim@acme.example", &with_key(&key));
    edited["id"] = json!(work);
    world.save(&edited).unwrap();
    assert_eq!(world.config(), config);
    let here = world.here();
    assert_eq!(here["accounts"][0]["account"]["label"], "Acme");
    let is_chosen = json!({ "kind": "account", "id": work, "matches": false });
    assert_eq!(here["chosen"], is_chosen);

    world.starts_again();
    world
        .act("git_account_remove", &json!({ "id": work }))
        .unwrap();
    assert_eq!(world.config(), config);
    let here = world.here();
    assert_eq!(here["accounts"], json!([]));
    assert_eq!(here["chosen"], json!({ "kind": "own" }));
    assert_eq!(
        here["program"],
        json!(null),
        "the key chosen here still signs in"
    );

    let kept = world.fetched("git_accounts_kept", &json!({}));
    assert_eq!(kept["defaultAccount"]["email"], "kim@home.example");
    assert_eq!(world.save(&edited), Err("git-account-gone".into()));
}

#[test]
fn what_git_or_ssh_would_read_otherwise_is_no_account() {
    let world = World::new("accounts-typed");
    let email = "kim@work.example";
    let relative = json!({ "kind": "key", "path": "keys/work" });
    for (account, code) in [
        (typed(" ", email, &as_computer()), "git-account-label"),
        (typed("Work", "kim", &as_computer()), "git-identity-invalid"),
        (typed("Work", "", &as_computer()), "git-identity-invalid"),
        (
            typed("Work", "kim@work.example\n[core]", &as_computer()),
            "git-identity-invalid",
        ),
        (
            typed("Work", email, &with_key(&world.key("%h"))),
            "git-key-path",
        ),
        (
            typed("Work", email, &with_key(&world.key("it's"))),
            "git-key-path",
        ),
        (typed("Work", email, &relative), "git-key-path"),
        (
            typed("Work", email, &saved("kim", "a.example/b")),
            "git-account-saved-sign-in",
        ),
        (
            typed("Work", email, &saved("kim", "-host")),
            "git-account-saved-sign-in",
        ),
        (
            typed("Work", email, &saved("", "a.example")),
            "git-account-saved-sign-in",
        ),
    ] {
        assert_eq!(world.save(&account), Err(code.into()), "{account}");
    }
    assert_eq!(world.here()["accounts"], json!([]));
}

#[test]
fn a_newer_list_of_accounts_is_kept_as_it_is() {
    let world = World::new("accounts-newer");
    let file = data_folder().join("git-accounts.json");
    let account = typed("Work", "kim@work.example", &as_computer());
    let newer = json!({ "format": 2, "accounts": [] }).to_string();
    fs::write(&file, &newer).unwrap();
    assert_eq!(world.save(&account), Err("git-accounts-newer".into()));
    assert_eq!(fs::read_to_string(&file).unwrap(), newer);
}

#[test]
fn a_damaged_list_begins_anew_with_the_next_account() {
    let world = World::new("accounts-damaged");
    let file = data_folder().join("git-accounts.json");
    let account = typed("Work", "kim@work.example", &as_computer());
    fs::write(&file, "{").unwrap();
    world.save(&account).unwrap();
    assert_eq!(world.here()["accounts"].as_array().unwrap().len(), 1);
}

#[test]
fn what_a_newer_atlas_added_survives_a_change() {
    let world = World::new("accounts-later");
    let work = world.add("Work", "kim@work.example", &as_computer());
    let file = data_folder().join("git-accounts.json");
    let mut kept: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    kept["accounts"][0]["colour"] = json!("blue");
    kept["order"] = json!(["Work"]);
    fs::write(&file, kept.to_string()).unwrap();
    let mut edited = typed("Acme", "kim@acme.example", &as_computer());
    edited["id"] = json!(work);
    world.save(&edited).unwrap();
    let after: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    assert_eq!(after["accounts"][0]["colour"], "blue");
    assert_eq!(after["accounts"][0]["label"], "Acme");
    assert_eq!(after["order"], json!(["Work"]));
}
