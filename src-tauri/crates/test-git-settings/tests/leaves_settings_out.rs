//! This program starts itself again with settings that would change what Git answers.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "it runs the plain git and itself"
)]

use std::fs;
use std::path::Path;
use std::process::Command;

const FOLDER: &str = "ATLAS_TEST_GIT_SETTINGS_FOLDER";

fn git(folder: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .args(args)
        .current_dir(folder)
        .output()
        .expect("git runs");
    String::from_utf8(output.stdout).expect("text")
}

#[test]
#[ignore = "the half that the other test starts"]
fn git_reads_no_settings() {
    let folder = std::env::var_os(FOLDER).expect("started by the other test");
    let folder = Path::new(&folder);
    assert_eq!(
        git(folder, &["config", "--list"]),
        "maintenance.auto=false\nuser.useconfigonly=true\n"
    );

    git(folder, &["init", "-q"]);
    fs::write(folder.join(".env"), "planted").unwrap();
    assert_eq!(git(folder, &["status", "--porcelain"]), "?? .env\n");
}

#[test]
fn a_persons_settings_never_reach_the_git_of_a_test() {
    let home = tempfile::tempdir().unwrap();
    let of_git = home.path().join(".config").join("git");
    fs::create_dir_all(&of_git).unwrap();
    fs::write(of_git.join("ignore"), ".env\n").unwrap();
    let config = home.path().join(".gitconfig");
    fs::write(&config, "[status]\n\tshowUntrackedFiles = no\n").unwrap();
    let folder = home.path().join("folder");
    fs::create_dir(&folder).unwrap();

    let started = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "git_reads_no_settings", "--ignored"])
        .env(FOLDER, &folder)
        .env("HOME", home.path())
        .env("XDG_CONFIG_HOME", home.path().join(".config"))
        .env("GIT_CONFIG_GLOBAL", &config)
        .env("GIT_CONFIG_SYSTEM", &config)
        .env("GIT_DIR", home.path().join("another"))
        .output()
        .unwrap();

    let said = String::from_utf8_lossy(&started.stdout);
    assert!(started.status.success(), "{said}");
    assert!(said.contains("1 passed"), "{said}");
}

#[test]
fn a_setting_written_into_the_config_is_what_git_reads() {
    let folder = tempfile::tempdir().unwrap();
    let written = [
        ("user.name", "Mina \"the\" tester; #1"),
        ("filter.a b.c.clean", r"C:\tools\clean %f"),
        ("core.excludesfile", ""),
    ];
    test_git_settings::repository(folder.path(), &written);
    for (key, value) in written {
        let read = git(folder.path(), &["config", "--get", key]);
        assert_eq!(read.strip_suffix('\n'), Some(value), "{key}");
    }
}
