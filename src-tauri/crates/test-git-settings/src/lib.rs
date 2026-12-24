//! Keeps the Git settings of the person at the computer out of a test program. A test program that
//! runs Git links this crate, with `use test_git_settings as _;` where it calls nothing here.
//!
//! A global ignore file, signed commits or a hooks folder would otherwise decide a test's verdict,
//! and under a Git hook the exported `GIT_DIR` points a test at the real repository. A test about
//! the person's settings plants its own. Only ever a dev-dependency: the app obeys those settings.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "it makes the plain repository that a test then runs the hardened Git in"
)]

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::process::Command;

const TEST_SETTINGS: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/git-config");

/// A folder nobody makes. Git takes an ignore and an attributes file from the settings folder also
/// when it is given another global config.
const NO_FOLDER: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/no-settings");

ctor::declarative::ctor! {
    #[ctor(unsafe)]
    fn leave_out_the_persons_settings() {
        let inherited = std::env::vars_os().map(|(name, _)| name);
        let of_git = inherited.filter(|name| name.to_string_lossy().starts_with("GIT_"));
        for name in of_git.collect::<Vec<_>>() {
            // SAFETY: this runs before `main`, so no other thread reads the environment.
            unsafe { std::env::remove_var(name) };
        }
        for (name, value) in [
            ("GIT_CONFIG_GLOBAL", TEST_SETTINGS),
            ("GIT_CONFIG_NOSYSTEM", "1"),
            ("XDG_CONFIG_HOME", NO_FOLDER),
        ] {
            // SAFETY: as above.
            unsafe { std::env::set_var(name, value) };
        }
    }
}

/// Who commits in a repository whose test asks for nobody else.
pub const TESTER: [(&str, &str); 2] = [
    ("user.email", "test@example.invalid"),
    ("user.name", "atlas test"),
];

/// Makes `folder` a repository on the branch `main`, with `settings` in its own config: one start of
/// Git, however many settings. A commit in it starts no housekeeping of Git behind itself.
///
/// # Panics
///
/// When the folder cannot be made or Git refuses it.
pub fn repository(folder: &Path, settings: &[(&str, &str)]) {
    fs::create_dir_all(folder).expect("the repository's folder");
    let made = Command::new("git")
        .args(["init", "-q", "--object-format=sha1", "-b", "main"])
        .current_dir(folder)
        .output()
        .expect("git runs");
    let said = String::from_utf8_lossy(&made.stderr);
    assert!(made.status.success(), "git init: {said}");
    set(folder, &[("maintenance.auto", "false")]);
    set(folder, settings);
}

/// Adds `settings` to the config of the repository at `folder`, without a start of Git.
///
/// # Panics
///
/// When a key has no section or the config cannot be written.
pub fn set(folder: &Path, settings: &[(&str, &str)]) {
    let lines: String = settings
        .iter()
        .map(|(key, value)| line(key, value))
        .collect();
    let git_dir = folder.join(".git");
    // A submodule's is a file that names the folder.
    let git_dir = match fs::read_to_string(&git_dir) {
        Ok(named) => folder.join(named.trim_start_matches("gitdir: ").trim_end()),
        Err(_) => git_dir,
    };
    OpenOptions::new()
        .append(true)
        .open(git_dir.join("config"))
        .and_then(|mut config| config.write_all(lines.as_bytes()))
        .expect("the repository's config");
}

/// `section.name` or `section.of its own.name`, as Git's config spells it.
fn line(key: &str, value: &str) -> String {
    let quoted = |text: &str| format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""));
    let (section, name) = key.rsplit_once('.').expect("a key with a section");
    let section = match section.split_once('.') {
        Some((section, own)) => format!("{section} {}", quoted(own)),
        None => section.to_string(),
    };
    format!("[{section}]\n\t{name} = {}\n", quoted(value))
}
