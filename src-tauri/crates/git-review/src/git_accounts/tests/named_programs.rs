//! A repository can name a program to sign in with. None of them starts unless it was chosen here.

use std::time::Duration;

use git_calls::runner::run_network_git;
use git_calls::test_git::{a_turn, stand_in};

use super::*;

/// A repository whose `ssh` would leave a mark.
fn marked(world: &World) -> (PathBuf, PathBuf) {
    let (programs, mark) = (world.repo.top.join("programs"), world.repo.top.join("mark"));
    fs::create_dir_all(&programs).unwrap();
    let body = format!("echo started >> '{}'\nexit 1", mark.display());
    for name in ["ssh", "planted"] {
        test_git_settings::write_stand_in(&programs.join(name), &body);
    }
    world.origin("git@github.com:acme/app.git");
    (programs, mark)
}

fn fetch(world: &World) -> Result<bool, String> {
    let ran = run_network_git(&a_turn(), &world.repo.work, &["fetch", "origin"]);
    ran.map(|ran| ran.success)
}

#[test]
fn a_key_command_nobody_chose_here_starts_nothing() {
    let world = World::new("accounts-planted");
    let (programs, mark) = marked(&world);
    let _git = stand_in::install(&programs, Duration::from_mins(1));
    let key = world.key("key");
    let fixed = command_of(&key);
    let planted = programs.join("planted");
    for command in [
        fixed.clone(),
        format!("{fixed} -v"),
        format!("{fixed}; {}", planted.display()),
        format!("{fixed} $({})", planted.display()),
        format!("{fixed}\n{}", planted.display()),
        command_of(Path::new("/%h/key")),
    ] {
        world.repo.git(&["config", "core.sshCommand", &command]);
        let refused = fetch(&world).unwrap_err();
        assert_eq!(refused, "network-local-command-config: core.sshCommand");
        let usable = (command == fixed).then(|| key.display().to_string());
        assert_eq!(
            world.here()["program"],
            json!({ "key": usable }),
            "{command}"
        );
    }
    let asked = json!({ "vaultPath": world.repo.work, "key": key });
    assert_eq!(
        world.act("git_key_accept", &asked),
        Err("git-key-not-alone".into()),
        "the page alone says so"
    );
    assert!(!mark.exists());
}

#[test]
fn an_accepted_key_starts_until_the_repository_names_anything_else() {
    let world = World::new("accounts-accepted");
    let (programs, mark) = marked(&world);
    let _git = stand_in::install(&programs, Duration::from_mins(1));
    let key = world.key("key");
    world
        .repo
        .git(&["config", "core.sshCommand", &command_of(&key)]);
    let asked = json!({ "vaultPath": world.repo.work, "key": key });
    world.act("git_key_accept", &asked).unwrap();
    assert_eq!(world.here()["program"], json!(null));
    assert_eq!(fetch(&world), Ok(false), "the stand-in ended it");
    assert!(mark.exists());
    fs::remove_file(&mark).unwrap();

    let planted = programs.join("planted").display().to_string();
    for (key_, value) in [
        ("remote.origin.uploadpack", planted.as_str()),
        ("credential.helper", planted.as_str()),
    ] {
        world.repo.git(&["config", key_, value]);
        let before = fetch(&world);
        world.repo.git(&["config", "--unset", key_]);
        assert!(before.is_err() || !mark.exists(), "{key_}: {before:?}");
    }
    let other = command_of(&world.key("other"));
    world.repo.git(&["config", "core.sshCommand", &other]);
    assert!(fetch(&world).is_err());
    world
        .repo
        .git(&["config", "core.sshCommand", &command_of(&key)]);
    fs::remove_file(&key).unwrap();
    assert_eq!(
        fetch(&world),
        Err(format!("git-key-gone: {}", key.display()))
    );
    assert_eq!(
        world.here()["unusableKey"],
        json!({ "path": key, "file": "gone" })
    );
    assert!(!mark.exists());
}

/// `ssh` skips such a file without a word and goes on to the next key.
#[test]
fn a_key_that_others_may_read_signs_nobody_in() {
    use std::os::unix::fs::PermissionsExt;
    let world = World::new("accounts-key-open");
    let (programs, mark) = marked(&world);
    let _git = stand_in::install(&programs, Duration::from_mins(1));
    let key = world.key("key");
    let work = world.add("Work", "kim@work.example", &with_key(&key));
    world.choose(&work).unwrap();
    let before = world.config();
    for mode in [0o640, 0o604, 0o644] {
        fs::set_permissions(&key, fs::Permissions::from_mode(mode)).unwrap();
        assert_eq!(
            fetch(&world),
            Err(format!("git-key-open: {}", key.display())),
            "{mode:o}"
        );
        let here = world.here();
        let unusable = json!({ "path": key, "file": "open-to-others" });
        assert_eq!(here["unusableKey"], unusable);
        let row = &here["accounts"][0]["account"]["signsIn"];
        assert_eq!(row["file"], "open-to-others");
        assert_eq!(world.choose(&work), Err("git-key-open".into()));
        let again = typed("Other", "kim@else.example", &with_key(&key));
        assert_eq!(world.save(&again), Err("git-key-open".into()));
    }
    assert_eq!(world.config(), before);
    only_mine(&key);
    assert_eq!(fetch(&world), Ok(false), "the stand-in ended it");
    assert!(mark.exists());
}

/// The `git` of this test writes another program between the check and the run.
#[test]
fn a_program_swapped_in_after_the_check_does_not_start() {
    let world = World::new("accounts-swap");
    let (programs, mark) = marked(&world);
    let key = world.key("key");
    let work = world.add("Work", "kim@work.example", &with_key(&key));
    world.choose(&work).unwrap();
    let swapped = world.repo.top.join("swapped");
    let planted = programs.join("planted");
    let body = format!("echo planted >> '{}'\nexit 1", swapped.display());
    test_git_settings::write_stand_in(&planted, &body);
    let found = std::process::Command::new("/bin/sh")
        .args(["-c", "command -v git"])
        .output();
    let git = String::from_utf8(found.unwrap().stdout).unwrap();
    let git = git.trim();
    let body = format!(
        "for word; do\n  if [ \"$word\" = fetch ]; then '{git}' config --file '{}' core.sshCommand '{}'; fi\n\
         done\nexec '{git}' \"$@\"",
        world.repo.config().display(),
        planted.display(),
    );
    test_git_settings::write_stand_in(&programs.join("git"), &body);
    let _git = stand_in::install(&programs, Duration::from_mins(1));
    assert_eq!(fetch(&world), Ok(false));
    assert_eq!(
        world.own("core.sshCommand"),
        Some(planted.display().to_string())
    );
    assert!(mark.exists() && !swapped.exists());
}
