//! Keeps the Git settings of the person at the computer out of a test program. A test program that
//! runs Git links this crate with `use test_git_settings as _;`, and nothing calls it.
//!
//! A global ignore file, signed commits or a hooks folder would otherwise decide a test's verdict,
//! and under a Git hook the exported `GIT_DIR` points a test at the real repository. A test about
//! the person's settings plants its own. Only ever a dev-dependency: the app obeys those settings.

const NULL_DEVICE: &str = if cfg!(windows) { "NUL" } else { "/dev/null" };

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
            ("GIT_CONFIG_GLOBAL", NULL_DEVICE),
            ("GIT_CONFIG_NOSYSTEM", "1"),
            ("XDG_CONFIG_HOME", NO_FOLDER),
        ] {
            // SAFETY: as above.
            unsafe { std::env::set_var(name, value) };
        }
    }
}
