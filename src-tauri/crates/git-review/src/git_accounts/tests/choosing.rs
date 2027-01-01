use super::*;

fn chosen(id: &str, matches: bool) -> Value {
    json!({ "kind": "account", "id": id, "matches": matches })
}

#[test]
fn a_key_writes_its_lines_and_the_way_back_restores_every_byte() {
    let world = World::new("accounts-key");
    world.origin("https://github.com/acme/app.git");
    let before = world.config();
    let key = world.key("work key");
    let work = world.add("Work", "kim@work.example", &with_key(&key));

    let here = world.here();
    assert_eq!(here["chosen"], json!({ "kind": "this-computers" }));
    assert_eq!(here["remoteHost"], "github.com");
    let comes_to = &here["accounts"][0]["comesTo"];
    assert_eq!(comes_to["address"], "git@github.com:acme/app.git");
    let lines = json!([
        { "key": "user.name", "value": "Kim" },
        { "key": "user.email", "value": "kim@work.example" },
        { "key": "core.sshCommand", "value": command_of(&key) },
        { "key": "remote.origin.url", "value": "git@github.com:acme/app.git" },
    ]);
    assert_eq!(comes_to["lines"], lines);

    let undo = world.choose(&work).unwrap();
    for line in lines.as_array().unwrap() {
        let key = line["key"].as_str().unwrap();
        assert_eq!(world.own(key).as_deref(), line["value"].as_str(), "{key}");
    }
    assert_eq!(world.here()["chosen"], chosen(&work, true));
    assert_eq!(
        world.repo.committed_by(&world.repo.work),
        "Kim <kim@work.example> Kim <kim@work.example>"
    );
    world.put_back(undo).unwrap();
    assert_eq!(world.config(), before);
    assert_eq!(world.here()["chosen"], json!({ "kind": "this-computers" }));
    assert_eq!(world.put_back(undo), Err("git-account-undo-gone".into()));
}

#[test]
fn this_computers_default_takes_out_what_atlas_wrote_and_gives_the_address_back() {
    let world = World::new("accounts-default");
    world.origin("https://github.com/acme/app.git");
    world.repo.git(&["config", "core.editor", "vim"]);
    let before = world.config();
    let key = world.key("key");
    let work = world.add("Work", "kim@work.example", &with_key(&key));
    let token = world.add(
        "Token",
        "kim@else.example",
        &saved("kim-work", "github.com"),
    );

    world.choose(&work).unwrap();
    world.choose(&token).unwrap();
    let named = "credential.https://github.com.username";
    assert_eq!(world.own(named).as_deref(), Some("kim-work"));
    assert_eq!(world.own("core.sshCommand"), None);
    let address = world.own("remote.origin.url");
    assert_eq!(address.as_deref(), Some("https://github.com/acme/app.git"));

    world.choose(&work).unwrap();
    assert_eq!(world.own(named), None);
    world.choose_default().unwrap();
    let lines = |text: &str| {
        let lines = text.lines().map(str::to_string);
        lines
            .filter(|line| !line.starts_with("[user]") && !line.starts_with("[credential"))
            .collect::<Vec<_>>()
    };
    assert_eq!(lines(&world.config()), lines(&before));
    assert_eq!(world.here()["chosen"], json!({ "kind": "this-computers" }));
}

#[test]
fn a_host_atlas_does_not_know_asks_for_its_ssh_address() {
    let world = World::new("accounts-address");
    world.origin("https://git.acme.example/app.git");
    let before = world.config();
    let work = world.add("Work", "kim@work.example", &with_key(&world.key("key")));
    assert_eq!(world.here()["accounts"][0]["comesTo"]["needsAddress"], true);
    let listed = json!({ "kind": "listed", "id": work });
    for (typed, code) in [
        (None, "git-account-address-needed"),
        (
            Some("https://git.acme.example/app.git"),
            "git-account-address",
        ),
        (
            Some("-oProxyCommand=touch x@host:app"),
            "git-account-address",
        ),
    ] {
        assert_eq!(world.choose_with(&listed, typed), Err(code.into()));
        assert_eq!(world.config(), before);
    }
    let typed = "git@git.acme.example:app.git";
    world.choose_with(&listed, Some(typed)).unwrap();
    assert_eq!(world.own("remote.origin.url").as_deref(), Some(typed));
}

#[test]
fn an_address_with_a_password_stays_and_its_token_is_told_nowhere() {
    let world = World::new("accounts-token");
    let url = "https://kim:s3cr3t-token@github.com/acme/app.git";
    world.origin(url);
    let work = world.add("Work", "kim@work.example", &with_key(&world.key("key")));
    let other = world.add("Token", "kim@else.example", &saved("kim", "github.com"));
    let mut told = world.here().to_string();
    assert_eq!(world.here()["signInKept"], "in-address");
    for id in [&work, &other] {
        world.choose(id).unwrap();
        assert_eq!(world.own("remote.origin.url").as_deref(), Some(url));
        assert_eq!(world.own("core.sshCommand"), None);
        assert_eq!(world.here()["chosen"], chosen(id, true));
        told += &world.here().to_string();
    }
    world.choose_default().unwrap();
    let mut files = 0;
    for entry in fs::read_dir(data_folder()).unwrap() {
        let file = entry.unwrap().path();
        if file.is_file() {
            files += 1;
            told += &String::from_utf8_lossy(&fs::read(file).unwrap());
        }
    }
    assert!(files >= 2, "the list and the log of presses");
    assert!(!told.contains("s3cr3t"), "{told}");
}

#[test]
fn another_push_address_keeps_the_sign_in() {
    let world = World::new("accounts-pushurl");
    world.origin("https://github.com/acme/app.git");
    let push = [
        "remote",
        "set-url",
        "--push",
        "origin",
        "git@host.example:app",
    ];
    world.repo.git(&push);
    let work = world.add("Work", "kim@work.example", &with_key(&world.key("key")));
    assert_eq!(world.here()["signInKept"], "other-push-address");
    world.choose(&work).unwrap();
    assert_eq!(world.own("core.sshCommand"), None);
    assert_eq!(world.own("user.email").as_deref(), Some("kim@work.example"));
}

#[test]
fn a_change_by_another_program_shows_and_using_the_account_again_sets_it() {
    let world = World::new("accounts-mismatch");
    world.origin("git@github.com:acme/app.git");
    let key = world.key("key");
    let work = world.add("Work", "kim@work.example", &with_key(&key));
    world.choose(&work).unwrap();
    for args in [
        &["config", "user.email", "agent@else.example"][..],
        &["config", "--unset", "core.sshCommand"],
    ] {
        world.repo.git(args);
        world.repo.git(&["config", "pull.rebase", "true"]);
        assert_eq!(world.here()["chosen"], chosen(&work, false), "{args:?}");
        world.choose(&work).unwrap();
        assert_eq!(world.here()["chosen"], chosen(&work, true));
        assert_eq!(world.own("user.email").as_deref(), Some("kim@work.example"));
        assert_eq!(world.own("core.sshCommand"), Some(command_of(&key)));
        assert_eq!(world.own("pull.rebase").as_deref(), Some("true"));
    }
}

#[test]
fn the_way_back_leaves_what_another_program_wrote_since() {
    let world = World::new("accounts-undo-later");
    let work = world.add("Work", "kim@work.example", &as_computer());
    let undo = world.choose(&work).unwrap();
    world
        .repo
        .git(&["config", "user.email", "agent@else.example"]);
    world.repo.git(&["config", "pull.rebase", "true"]);
    world.put_back(undo).unwrap();
    assert_eq!(world.own("user.name"), None);
    assert_eq!(
        world.own("user.email").as_deref(),
        Some("agent@else.example")
    );
    assert_eq!(world.own("pull.rebase").as_deref(), Some("true"));
}

#[test]
fn a_choice_that_would_not_count_is_refused_and_writes_nothing() {
    let world = World::with_variables(
        "accounts-variable",
        &[("GIT_AUTHOR_EMAIL", "agent@else.example")],
    );
    let before = world.config();
    let work = world.add("Work", "kim@work.example", &as_computer());
    let refused = world.choose(&work);
    assert_eq!(refused, Err("git-account-settings-variable".into()));
    assert_eq!(world.config(), before);
}

#[test]
fn a_key_whose_file_is_gone_is_neither_saved_nor_chosen() {
    let world = World::new("accounts-key-gone");
    let key = world.key("key");
    let work = world.add("Work", "kim@work.example", &with_key(&key));
    fs::remove_file(&key).unwrap();
    let before = world.config();
    assert_eq!(world.choose(&work), Err("git-key-gone".into()));
    let again = typed("Other", "kim@else.example", &with_key(&key));
    assert_eq!(world.save(&again), Err("git-key-gone".into()));
    assert_eq!(world.config(), before);
    let row = &world.here()["accounts"][0]["account"]["signsIn"];
    assert_eq!(row["isThere"], false);
}

#[test]
fn commits_no_remote_has_are_counted() {
    let world = World::new("accounts-unpushed");
    world.repo.committed_by(&world.repo.work);
    assert_eq!(world.here()["unpushed"], 0, "there is no remote");
    world.origin("git@github.com:acme/app.git");
    world.repo.committed_by(&world.repo.work);
    assert_eq!(world.here()["unpushed"], 2);
    world
        .repo
        .git(&["update-ref", "refs/remotes/origin/main", "HEAD~1"]);
    assert_eq!(world.here()["unpushed"], 1);
}
