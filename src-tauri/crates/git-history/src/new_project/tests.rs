use std::fs;
use std::path::Path;
use std::time::Duration;

use granted_vault::{EnforcedScope, is_source_granted};

use super::*;

fn git_ok(folder: &Path, args: &[&str]) -> String {
    let ran = std::process::Command::new("git")
        .arg("-C")
        .arg(folder)
        .args(args)
        .output();
    let ran = ran.unwrap();
    assert!(ran.status.success(), "{args:?}");
    String::from_utf8(ran.stdout).unwrap()
}

fn with_turn<T>(change: impl FnOnce(&act_door::Turn) -> T) -> T {
    change(&git_calls::test_git::a_turn())
}

#[test]
fn an_address_passes_only_where_it_names_another_computer() {
    let told = |typed: &str| Address::of(typed).map(|it| format!("{} {}", it.host(), it.name()));
    for (typed, host_and_name) in [
        ("https://github.com/example/blog.git", "github.com blog"),
        (" https://GitHub.com/example/blog/ ", "github.com blog"),
        (
            "https://me:token@git.example.com:8443/a/b/shop",
            "git.example.com shop",
        ),
        ("git@github.com:example/blog.git", "github.com blog"),
        ("ssh://git@example.com:22/shop.git", "example.com shop"),
        ("work:shop", "work shop"),
    ] {
        assert_eq!(told(typed).as_deref(), Some(host_and_name), "{typed}");
    }
    for typed in [
        "",
        "blog",
        "/Users/me/dev/blog",
        "./a:b",
        "file:///Users/me/dev/blog",
        "ext::sh -c touch% /tmp/x",
        "ext::sh",
        "git://example.com/shop",
        "--upload-pack=touch:x",
        "-oProxyCommand=x:shop",
        "ssh://-oProxyCommand=x/shop",
        "ssh://git@-oProxyCommand=x/shop",
        "C:\\dev\\blog",
        "https://github.com",
        "https://github.com/",
        "https://github.com/a b",
        "https://github.com/a\n--config",
    ] {
        assert_eq!(told(typed), None, "{typed}");
    }
}

#[test]
fn a_folder_is_named_beside_the_place_shown_and_never_over_what_stands_there() {
    let base = test_folder::TestFolder::canonical("new-project-place");
    let (dev, inside) = (base.join("dev"), base.join("dev/shop"));
    fs::create_dir_all(&inside).unwrap();
    let _scope = EnforcedScope::granting(&[]);
    let projects = NewProjects::default();
    let empty = |name: &str| projects.folder_for(&Wanted::Empty(name.into()));
    assert_eq!(empty("blog"), Err(CannotMake::NoPlace));
    assert!(projects.take_place(&dev));
    assert_eq!(empty(" 블로그 "), Ok(dev.join("블로그")));
    assert_eq!(empty("shop"), Err(CannotMake::Taken));
    for name in [
        "", "..", ".hidden", "-rf", "a/b", "a\\b", "c:d", "dot.", "a\nb",
    ] {
        assert_eq!(empty(name), Err(CannotMake::BadName), "{name}");
    }
    git_ok(&dev, &["init"]);
    assert_eq!(empty("blog"), Err(CannotMake::InsideRepository));
    assert!(!projects.take_place(Path::new("/")));
}

#[cfg(unix)]
#[test]
fn a_clone_and_an_empty_project_are_there_whole_and_may_be_read() {
    let base = test_folder::TestFolder::canonical("new-project-made");
    let origin = base.join("origin");
    fs::create_dir_all(&origin).unwrap();
    test_git_settings::repository(&origin, &test_git_settings::TESTER);
    fs::write(origin.join("README.md"), "# Shop\n").unwrap();
    git_ok(&origin, &["add", "."]);
    git_ok(&origin, &["commit", "-m", "first"]);
    let _scope = EnforcedScope::granting(&[]);
    let projects = NewProjects::default();
    let copy = base.join("copy");
    with_turn(|turn| cloned(turn, &projects, &Address::of_folder(&origin), &copy)).unwrap();
    assert_eq!(
        fs::read_to_string(copy.join("README.md")).unwrap(),
        "# Shop\n"
    );
    assert!(is_source_granted(&copy) && !is_source_granted(&base));
    assert_eq!(projects.told(), (None, None, None));

    // Somebody whose Git knows them, as the offer asks before.
    let programs = base.join("programs");
    fs::create_dir(&programs).unwrap();
    let real_path = std::env::var("PATH").unwrap();
    let known = "export GIT_AUTHOR_NAME=A GIT_AUTHOR_EMAIL=a@example.com GIT_COMMITTER_NAME=A GIT_COMMITTER_EMAIL=a@example.com";
    test_git_settings::write_stand_in(
        &programs.join("git"),
        &format!("{known}\nPATH='{real_path}' exec git \"$@\""),
    );
    let _git = git_calls::test_git::stand_in::install(&programs, Duration::from_secs(60));
    let empty = base.join("empty");
    with_turn(|turn| made(turn, &projects, &empty)).unwrap();
    assert_eq!(git_ok(&empty, &["rev-list", "--count", "HEAD"]).trim(), "1");
    assert!(is_source_granted(&empty));
}

#[test]
fn a_clone_that_fails_leaves_no_folder_and_a_folder_already_there_is_not_touched() {
    let base = test_folder::TestFolder::canonical("new-project-failed");
    let _scope = EnforcedScope::granting(&[]);
    let projects = NewProjects::default();
    let copy = base.join("copy");
    let gone = Address::of_folder(&base.join("no-such-repository"));
    let failed = with_turn(|turn| cloned(turn, &projects, &gone, &copy));
    assert_eq!(failed, Err(NewProjectFailure::GitRefused));
    assert!(!copy.exists() && !is_source_granted(&copy));
    let (received, said, left) = projects.told();
    assert!(received.is_none() && left.is_none());
    let said = said.unwrap();
    assert!(!said.contains("no-such-repository"), "{said}");

    fs::create_dir(&copy).unwrap();
    fs::write(copy.join("mine.md"), "mine").unwrap();
    let taken = with_turn(|turn| made(turn, &projects, &copy));
    assert_eq!(taken, Err(NewProjectFailure::Cannot(CannotMake::Taken)));
    assert_eq!(fs::read_dir(&copy).unwrap().count(), 1);
}

#[cfg(unix)]
#[test]
fn a_press_of_stop_ends_the_clone_and_leaves_nothing() {
    let base = test_folder::TestFolder::canonical("new-project-stopped");
    let programs = base.join("programs");
    fs::create_dir(&programs).unwrap();
    test_git_settings::git_that_never_finishes(&programs, "clone");
    let _git = git_calls::test_git::stand_in::install(&programs, Duration::from_secs(60));
    let _scope = EnforcedScope::granting(&[]);
    let projects = NewProjects::default();
    // Nothing runs yet, so this one stops nothing.
    projects.stop();
    let page = projects.clone();
    let presser = std::thread::spawn(move || {
        while page.told().0.is_none() {
            std::thread::sleep(Duration::from_millis(5));
        }
        page.stop();
    });
    let copy = base.join("copy");
    let address = Address::of("https://example.com/shop.git").unwrap();
    let stopped = with_turn(|turn| cloned(turn, &projects, &address, &copy));
    presser.join().unwrap();
    assert_eq!(stopped, Err(NewProjectFailure::Stopped));
    assert!(!copy.exists());
    assert_eq!(projects.told(), (None, None, None));
}
