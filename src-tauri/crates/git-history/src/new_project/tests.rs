use std::fs;
use std::path::Path;
#[cfg(unix)]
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

/// The real Git, after `first`.
#[cfg(unix)]
fn git_with(programs: &Path, first: &str) {
    let real_path = std::env::var("PATH").unwrap();
    let program = format!("{first}\nPATH='{real_path}' exec git \"$@\"");
    test_git_settings::write_stand_in(&programs.join("git"), &program);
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
        ("https://github.com/acme/.github", "github.com .github"),
        ("ssh://git@[::1]:22/shop", "[::1] shop"),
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
        // Git asks the host before the sign, and the one behind it would be shown.
        "https://evil.example?@github.com/a/shop",
        "https://evil.example#@github.com/a/shop",
        "https://evil.example\\@github.com/a/shop",
        "https://a@evil.example@github.com/a/shop",
        // Parts of a password.
        "https://ann:pass/word@host.example/shop.git",
        "https://tok/k3n@host.example/shop.git",
        "https://ann:12/word@host.example/shop.git",
        "me:ghp_tok3n@shop",
        "https://ann:pass/shop.git",
        "https://github.com/a\n--config",
    ] {
        assert_eq!(told(typed), None, "{typed}");
    }
}

#[test]
fn a_folder_is_named_beside_the_place_shown_and_never_over_what_stands_there() {
    let base = test_folder::TestFolder::plain("new-project-place");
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
    let cloned = |typed: &str| projects.folder_for(&Wanted::clone_of(typed)?);
    let hidden = cloned("https://github.com/acme/.github");
    assert_eq!(hidden, Ok(dev.join(".github")));
    let gits_own = cloned("https://github.com/acme/.git.git");
    assert_eq!(gits_own, Err(CannotMake::BadName));
    git_ok(&dev, &["init"]);
    assert_eq!(empty("blog"), Err(CannotMake::InsideRepository));
    assert!(!projects.take_place(Path::new("/")));
}

#[cfg(unix)]
#[test]
fn a_clone_and_an_empty_project_are_there_whole_and_may_be_read() {
    let base = test_folder::TestFolder::plain("new-project-made");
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

    // Somebody whose settings name them only in the repositories of this place.
    let programs = base.join("programs");
    fs::create_dir(&programs).unwrap();
    let (settings, name) = (base.join("settings"), base.join("name"));
    let of_this_place = format!(
        "[includeIf \"gitdir:{}/\"]\n\tpath = {}\n",
        base.display(),
        name.display()
    );
    fs::write(&settings, of_this_place).unwrap();
    fs::write(&name, "[user]\n\tname = A\n\temail = a@example.com\n").unwrap();
    git_with(
        &programs,
        &format!("export GIT_CONFIG_GLOBAL='{}'", settings.display()),
    );
    let _git = git_calls::test_git::stand_in::install(&programs, Duration::from_secs(60));
    let empty = base.join("empty");
    with_turn(|turn| made(turn, &projects, &empty)).unwrap();
    assert_eq!(git_ok(&empty, &["rev-list", "--count", "HEAD"]).trim(), "1");
    assert!(is_source_granted(&empty));
}

#[test]
fn a_clone_that_fails_leaves_no_folder_and_a_folder_already_there_is_not_touched() {
    let base = test_folder::TestFolder::plain("new-project-failed");
    let _scope = EnforcedScope::granting(&[]);
    let projects = NewProjects::default();
    let copy = base.join("copy");
    // From the folder of the clone: Git on Windows reads the `:` of a whole path as the end of a host.
    let gone = Address::of_folder(Path::new("../no-such-repository"));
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
    let base = test_folder::TestFolder::plain("new-project-stopped");
    let programs = base.join("programs");
    fs::create_dir(&programs).unwrap();
    test_git_settings::git_that_never_finishes(&programs, "clone");
    let _git = git_calls::test_git::stand_in::install(&programs, Duration::from_secs(60));
    let _scope = EnforcedScope::granting(&[]);
    let projects = NewProjects::default();
    // Meant for the one before, so it stops nothing.
    projects.stop();
    projects.offered();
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

/// The page has Stop as soon as Clone is pressed, which is before Git runs.
#[test]
fn a_stop_that_comes_before_git_runs_counts() {
    let base = test_folder::TestFolder::plain("new-project-stopped-early");
    let _scope = EnforcedScope::granting(&[]);
    let projects = NewProjects::default();
    projects.offered();
    projects.stop();
    let copy = base.join("copy");
    let address = Address::of("https://example.com/shop.git").unwrap();
    let stopped = with_turn(|turn| cloned(turn, &projects, &address, &copy));
    assert_eq!(stopped, Err(NewProjectFailure::Stopped));
    assert!(!copy.exists());
}

#[cfg(unix)]
#[test]
fn an_empty_project_without_a_name_for_its_commit_is_taken_back_whole() {
    let base = test_folder::TestFolder::plain("new-project-nameless");
    let programs = base.join("programs");
    fs::create_dir(&programs).unwrap();
    let nameless = "for argument in \"$@\"; do [ \"$argument\" = var ] && exit 128; done";
    git_with(&programs, nameless);
    let _git = git_calls::test_git::stand_in::install(&programs, Duration::from_secs(60));
    let _scope = EnforcedScope::granting(&[]);
    let projects = NewProjects::default();
    let empty = base.join("empty");
    let made = with_turn(|turn| made(turn, &projects, &empty));
    assert_eq!(made, Err(NewProjectFailure::NoIdentity));
    assert!(!empty.exists() && !is_source_granted(&empty));
    assert_eq!(projects.told(), (None, None, None));
}

#[cfg(unix)]
#[test]
fn a_computer_that_is_offline_is_told_as_such_without_the_address() {
    let base = test_folder::TestFolder::plain("new-project-offline");
    let programs = base.join("programs");
    fs::create_dir(&programs).unwrap();
    git_with(
        &programs,
        "echo \"fatal: unable to access 'https://me:tok3n@example.com/shop.git/': Could not resolve host: example.com\" >&2; exit 128",
    );
    let _git = git_calls::test_git::stand_in::install(&programs, Duration::from_secs(60));
    let _scope = EnforcedScope::granting(&[]);
    let projects = NewProjects::default();
    let address = Address::of("https://me:tok3n@example.com/shop.git").unwrap();
    let offline = with_turn(|turn| cloned(turn, &projects, &address, &base.join("copy")));
    assert_eq!(offline, Err(NewProjectFailure::NotReached));
    let said = projects.told().1.unwrap();
    assert!(
        said.contains("resolve host") && !said.contains("tok3n"),
        "{said}"
    );
}

#[cfg(unix)]
#[test]
fn a_place_turned_to_another_folder_after_the_look_is_told_from_the_one_seen() {
    let base = test_folder::TestFolder::plain("new-project-turned");
    let (first, second, shown) = (base.join("first"), base.join("second"), base.join("dev"));
    fs::create_dir(&first).unwrap();
    fs::create_dir(&second).unwrap();
    std::os::unix::fs::symlink(&first, &shown).unwrap();
    let seen = FreePlace::of(&shown.join("blog")).ok().unwrap();
    assert!(FreePlace::of(&shown.join("blog")).ok().unwrap() == seen);
    fs::remove_file(&shown).unwrap();
    std::os::unix::fs::symlink(&second, &shown).unwrap();
    assert!(FreePlace::of(&shown.join("blog")).ok().unwrap() != seen);
}
