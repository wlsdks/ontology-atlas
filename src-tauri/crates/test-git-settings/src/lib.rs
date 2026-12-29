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

mod ready;
#[cfg(unix)]
mod stand_in;

pub use ready::{clone_folder, ready};
#[cfg(unix)]
pub use stand_in::{
    git_that_never_finishes, git_that_waits, place_program, until_flagged, write_stand_in,
};

const TEST_SETTINGS: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/git-config");

/// A folder nobody makes. Git takes an ignore and an attributes file from the settings folder also
/// when it is given another global config.
const NO_FOLDER: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/no-settings");

ctor::declarative::ctor! {
    #[ctor(unsafe)]
    fn leave_out_the_persons_settings() {
        ready::name_this_program();
        let inherited = std::env::vars_os().map(|(name, _)| name);
        let of_git = inherited.filter(|name| name.to_string_lossy().starts_with("GIT_"));
        for name in of_git.collect::<Vec<_>>() {
            // SAFETY: this runs before `main`, so no other thread reads the environment.
            unsafe { std::env::remove_var(name) };
        }
        // A test that needs settings of a person's own starts itself again with this one set.
        let settings = std::env::var_os("ATLAS_TEST_GIT_SETTINGS");
        let settings = settings.unwrap_or_else(|| TEST_SETTINGS.into());
        for (name, value) in [
            ("GIT_CONFIG_GLOBAL", settings),
            ("GIT_CONFIG_NOSYSTEM", "1".into()),
            ("XDG_CONFIG_HOME", NO_FOLDER.into()),
            // No samples of hooks in a new repository or a clone: they are half of its files.
            ("GIT_TEMPLATE_DIR", "".into()),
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

/// Makes `folder` a repository on the branch `main`, with `settings` in its own config. Git runs once
/// for all the repositories of a test program. A commit starts no housekeeping of Git behind itself.
///
/// # Panics
///
/// When the folder cannot be made, is a repository already, or Git refuses it.
pub fn repository(folder: &Path, settings: &[(&str, &str)]) {
    fs::create_dir_all(folder).expect("the repository's folder");
    ready("an empty repository", &folder.join(".git"), |git_dir| {
        let made_in = git_dir.with_extension("made");
        fs::create_dir(&made_in).expect("a folder for Git");
        let made = Command::new("git")
            .args(["init", "-q", "--object-format=sha1", "-b", "main"])
            .current_dir(&made_in)
            .output()
            .expect("git runs");
        let said = String::from_utf8_lossy(&made.stderr);
        assert!(made.status.success(), "git init: {said}");
        set(&made_in, &[("maintenance.auto", "false")]);
        fs::rename(made_in.join(".git"), git_dir).expect("the Git folder alone");
    });
    set(folder, settings);
}

/// Takes every address out of the config of the repository at `folder`, for one that is to be cloned
/// to another place: see [`ready`].
///
/// # Panics
///
/// When the config cannot be read or written.
pub fn forget_addresses(folder: &Path) {
    let config = folder.join(".git").join("config");
    let named = fs::read_to_string(&config).expect("the repository's config");
    let lines = named.lines().filter(|line| !line.contains("url = "));
    let without: String = lines.flat_map(|line| [line, "\n"]).collect();
    fs::write(&config, without).expect("the repository's config");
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

/// Runs `program` where no file gets a second name, as on an exFAT disk. The process is the program's own.
#[cfg(target_os = "macos")]
pub fn without_hard_links(program: &Path) -> Command {
    let mut run = Command::new("/usr/bin/sandbox-exec");
    run.args(["-p", "(version 1)(allow default)(deny file-link)"]);
    run.arg(program);
    run
}
