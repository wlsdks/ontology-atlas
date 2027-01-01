//! An account is told as in use only where the repository signs in with it.

use super::*;

fn chosen(id: &str, matches: bool) -> Value {
    json!({ "kind": "account", "id": id, "matches": matches })
}

const SSH: &str = "git@github.com:acme/app.git";
const HTTPS: &str = "https://github.com/acme/app.git";
const WITH_TOKEN: &str = "https://kim:s3cr3t-token@github.com/acme/app.git";

#[test]
fn a_key_is_in_use_only_while_origin_is_reached_over_ssh() {
    let world = World::new("in-use-origin");
    world.origin(SSH);
    let work = world.add("Work", "kim@work.example", &with_key(&world.key("key")));
    world.choose(&work).unwrap();
    for (origin, matches) in [
        (HTTPS, false),
        (WITH_TOKEN, false),
        ("http://github.com/acme/app.git", false),
        ("/srv/app.git", false),
        (SSH, true),
    ] {
        world.repo.git(&["remote", "set-url", "origin", origin]);
        assert_eq!(world.here()["chosen"], chosen(&work, matches), "{origin}");
    }
    world.repo.git(&["remote", "remove", "origin"]);
    assert_eq!(world.here()["chosen"], chosen(&work, true), "no remote");
}

#[test]
fn a_sign_in_that_was_left_as_it_was_counts_until_it_changes() {
    for origin in [WITH_TOKEN, "/srv/app.git"] {
        let world = World::new("in-use-left");
        world.origin(origin);
        let key = world.key("key");
        let work = world.add("Work", "kim@work.example", &with_key(&key));
        let before = world.here()["chosen"].clone();
        assert_eq!(before, json!({ "kind": "this-computers" }));
        world.choose(&work).unwrap();
        assert_eq!(world.here()["chosen"], chosen(&work, true), "{origin}");
        world.repo.git(&["config", "pull.rebase", "true"]);
        assert_eq!(world.here()["chosen"], chosen(&work, true), "{origin}");
        let other = "https://kim:an0ther@github.com/acme/app.git";
        world.repo.git(&["remote", "set-url", "origin", other]);
        assert_eq!(world.here()["chosen"], chosen(&work, false), "{origin}");
        world.repo.git(&["remote", "set-url", "origin", origin]);
        world
            .repo
            .git(&["config", "credential.https://github.com.username", "kim"]);
        assert_eq!(world.here()["chosen"], chosen(&work, false), "{origin}");
    }
}

#[test]
fn an_account_edited_since_its_choice_is_not_told_as_in_use() {
    let world = World::new("in-use-edited");
    world.origin(WITH_TOKEN);
    let work = world.add("Work", "kim@work.example", &as_computer());
    world.choose(&work).unwrap();
    let mut edited = typed("Work", "kim@work.example", &with_key(&world.key("key")));
    edited["id"] = json!(work);
    world.save(&edited).unwrap();
    assert_eq!(world.here()["chosen"], chosen(&work, false));
}

#[test]
fn a_rule_of_git_that_turns_the_way_of_signing_in_refuses_the_choice() {
    let to_https = "url.https://github.com/.insteadOf";
    let push_to_https = "url.https://github.com/.pushInsteadOf";
    let to_ssh = "url.git@github.com:.insteadOf";
    let push_to_ssh = "url.git@github.com:.pushInsteadOf";
    let (ssh, https) = ("git@github.com:", "https://github.com/");
    let key = "key";
    for (rule, prefix, origin, by, is_refused) in [
        (to_https, ssh, SSH, key, true),
        (push_to_https, ssh, SSH, key, true),
        (to_https, ssh, HTTPS, key, true),
        (to_ssh, https, HTTPS, key, false),
        (push_to_ssh, https, HTTPS, key, false),
        (to_ssh, https, HTTPS, "saved", true),
        (push_to_ssh, https, HTTPS, "saved", true),
        (to_ssh, "https://gitlab.com/", HTTPS, "saved", false),
        (to_ssh, https, HTTPS, "computer", false),
    ] {
        let of_case = format!("{rule} {prefix} {origin} {by}");
        let world = World::new("in-use-rule");
        world.origin(origin);
        world.repo.git(&["config", "--global", rule, prefix]);
        let signs_in = match by {
            "key" => with_key(&world.key("key")),
            "saved" => saved("kim-work", "github.com"),
            _ => as_computer(),
        };
        let work = world.add("Work", "kim@work.example", &signs_in);
        let before = world.config();
        let came = world.choose(&work);
        if is_refused {
            assert_eq!(came, Err("git-account-address-rule".into()), "{of_case}");
            assert_eq!(world.config(), before, "{of_case}");
        } else {
            came.expect(&of_case);
            assert_eq!(world.here()["chosen"], chosen(&work, true), "{of_case}");
        }
    }
}

#[test]
fn a_rule_added_after_the_choice_ends_it() {
    let world = World::new("in-use-rule-later");
    world.origin(SSH);
    let work = world.add("Work", "kim@work.example", &with_key(&world.key("key")));
    world.choose(&work).unwrap();
    let rule = "url.https://github.com/.pushInsteadOf";
    world.repo.git(&["config", rule, "git@github.com:"]);
    assert_eq!(world.here()["chosen"], chosen(&work, false));
}

#[test]
fn a_token_that_a_rule_puts_into_the_address_is_told_nowhere() {
    let world = World::new("in-use-rule-token");
    world.origin(HTTPS);
    let rule = "url.https://kim:s3cr3t-token@github.com/.insteadOf";
    world
        .repo
        .git(&["config", "--global", rule, "https://github.com/"]);
    let work = world.add("Work", "kim@work.example", &with_key(&world.key("key")));
    let here = world.here();
    assert_eq!(here["signInKept"], "in-address");
    world.choose(&work).unwrap();
    assert_eq!(world.own("remote.origin.url").as_deref(), Some(HTTPS));
    let told = here.to_string() + &world.here().to_string() + &told_on_disk();
    assert!(!told.contains("s3cr3t"), "{told}");
}

/// What Git itself answers for both ways, beside what an account is judged by.
#[test]
fn a_short_address_is_judged_by_where_git_goes() {
    let world = World::new("in-use-rule-short");
    world.origin("gh:acme/app.git");
    world.repo.git(&[
        "config",
        "--global",
        "url.https://github.com/.insteadOf",
        "gh:",
    ]);
    let here = world.here();
    assert_eq!(here["remoteHost"], "github.com");
    assert_eq!(here["keyAddress"], SSH);
    let work = world.add("Work", "kim@work.example", &with_key(&world.key("key")));
    let undo = world.choose(&work).unwrap();
    assert_eq!(world.here()["chosen"], chosen(&work, true));
    world.put_back(undo).unwrap();
    let origin = world.own("remote.origin.url");
    assert_eq!(origin.as_deref(), Some("gh:acme/app.git"));
}

#[test]
fn another_key_line_that_would_remain_refuses_the_choice() {
    let other = "ssh -i /elsewhere";
    for place in ["worktree", "included"] {
        let world = World::new("in-use-two-lines");
        world.origin(SSH);
        let work = world.add("Work", "kim@work.example", &with_key(&world.key("key")));
        let plain = world.add("Plain", "kim@plain.example", &as_computer());
        if place == "worktree" {
            world
                .repo
                .git(&["config", "extensions.worktreeConfig", "true"]);
            world
                .repo
                .git(&["config", "--worktree", "core.sshCommand", other]);
        } else {
            let included = world.repo.top.join("included");
            fs::write(&included, format!("[core]\n\tsshCommand = {other}\n")).unwrap();
            // Git writes the line, as for a person: it takes a lone backslash for an escape, and a
            // file with one of those for no settings at all.
            let (first, path) = (world.repo.top.join("first"), included.display().to_string());
            let first = first.display().to_string();
            let write = ["config", "--file", &first, "include.path", &path];
            world.repo.git(&write);
            let line = fs::read_to_string(first).unwrap();
            fs::write(world.repo.config(), line + &world.config()).unwrap();
        }
        let before = world.config();
        for id in [&work, &plain] {
            let refused = world.choose(id);
            assert_eq!(
                refused,
                Err("git-account-settings-overruled".into()),
                "{place}"
            );
        }
        assert_eq!(world.config(), before, "{place}");
    }
}

#[test]
fn a_user_name_atlas_did_not_write_stays_and_is_told() {
    let named = "credential.https://github.com.username";
    let world = World::new("in-use-own-user");
    world.origin(HTTPS);
    let plain = world.add("Plain", "kim@plain.example", &as_computer());
    let token = world.add(
        "Token",
        "kim@token.example",
        &saved("kim-work", "github.com"),
    );
    world.repo.git(&["config", named, "kim-by-hand"]);
    assert_eq!(world.here()["chosen"], json!({ "kind": "own" }));
    assert_eq!(world.choose(&plain), Err("git-account-own-user".into()));
    world.choose_default().unwrap();
    assert_eq!(world.own(named).as_deref(), Some("kim-by-hand"));
    assert_eq!(world.here()["chosen"], json!({ "kind": "own" }));
    assert_eq!(
        world.here()["leftUserName"],
        json!({ "host": "github.com" })
    );
    world.repo.git(&["config", "--unset", named]);

    world.choose(&token).unwrap();
    world.repo.git(&["config", named, "kim-by-hand"]);
    assert_eq!(world.here()["chosen"], chosen(&token, false));
    world.choose_default().unwrap();
    assert_eq!(
        world.own(named).as_deref(),
        Some("kim-by-hand"),
        "changed since"
    );
    world.repo.git(&["config", "--unset", named]);

    world.choose(&token).unwrap();
    world.choose_default().unwrap();
    assert_eq!(world.own(named), None, "Atlas wrote this one");
    assert_eq!(world.here()["leftUserName"], json!(null));
    assert_eq!(world.here()["chosen"], json!({ "kind": "this-computers" }));

    world
        .repo
        .git(&["config", "credential.username", "kim-by-hand"]);
    assert_eq!(world.choose(&token), Err("git-account-own-user".into()));
    assert_eq!(world.choose(&plain), Err("git-account-own-user".into()));
    assert!(!world.here().to_string().contains("kim-by-hand"));
}

#[test]
fn two_accounts_that_match_are_told_as_neither() {
    let world = World::new("in-use-two");
    world.origin(SSH);
    for args in [["user.name", "Kim"], ["user.email", "kim@work.example"]] {
        world.repo.git(&["config", args[0], args[1]]);
    }
    let one = world.add("One", "kim@work.example", &as_computer());
    assert_eq!(world.here()["chosen"], chosen(&one, true));
    world.add("Two", "kim@work.example", &as_computer());
    assert_eq!(world.here()["chosen"], json!({ "kind": "own" }));
}

#[test]
fn a_variable_that_starts_ssh_is_told_where_it_decides() {
    let of = |variable: &'static [(&str, &str)], origin: &str| {
        let world = World::with_variables("in-use-variable", variable);
        world.origin(origin);
        let signs_in = with_key(&world.key("key"));
        let work = world.add("Work", "kim@work.example", &signs_in);
        let before = world.here()["variable"].clone();
        world.choose(&work).unwrap();
        let here = world.here();
        let matches = here["chosen"]["matches"].as_bool().unwrap();
        (before, here["variable"].clone(), matches)
    };
    let command = json!("GIT_SSH_COMMAND");
    assert_eq!(
        of(&[("GIT_SSH_COMMAND", "ssh -v")], SSH),
        (command.clone(), command, false)
    );
    assert_eq!(
        of(&[("GIT_SSH", "/usr/bin/ssh")], SSH),
        (json!("GIT_SSH"), json!(null), true),
        "a key line wins over it"
    );
}

#[test]
fn a_saved_sign_in_is_not_used_over_plain_http() {
    let world = World::new("in-use-http");
    world.origin("http://github.com/acme/app.git");
    let token = world.add(
        "Token",
        "kim@token.example",
        &saved("kim-work", "github.com"),
    );
    assert_eq!(
        world.here()["accounts"][0]["comesTo"]["isSignInUnused"],
        true
    );
    world.repo.git(&["config", "user.name", "Kim"]);
    world
        .repo
        .git(&["config", "user.email", "kim@token.example"]);
    let named = "credential.https://github.com.username";
    world.repo.git(&["config", named, "kim-work"]);
    assert_eq!(world.here()["chosen"], json!({ "kind": "own" }));
    world.repo.git(&["remote", "set-url", "origin", HTTPS]);
    assert_eq!(
        world.here()["accounts"][0]["comesTo"]["isSignInUnused"],
        false
    );
    assert_eq!(world.here()["chosen"], chosen(&token, true));
}
