//! Where a terminal manager keeps one Claude config folder per profile. A terminal it opens sets
//! `CLAUDE_CONFIG_DIR` to `<profile>/home`, which the app never sees, so the app finds those
//! folders itself: for a profile's login, and for a profile's session files.

use std::path::{Path, PathBuf};

/// Below the person's home folder.
pub(crate) const TERMINAL_PROFILE_ROOT: &[&str] =
    &["Library", "Application Support", "orca", "claude-profiles"];

/// Bounds the keychain reads one session start may make and the homes one session read searches.
pub(crate) const MAX_TERMINAL_PROFILES: usize = 16;

/// `<root>/<profile>/home` folders that exist, sorted so the reads are stable; links are not
/// followed.
pub(crate) fn terminal_profile_homes(home: &Path) -> Vec<PathBuf> {
    counted_terminal_profile_homes(home).homes
}

/// The first `MAX_TERMINAL_PROFILES` homes and how many more there are.
pub(crate) struct ProfileHomes {
    pub homes: Vec<PathBuf>,
    pub not_read: usize,
}

/// As `terminal_profile_homes`, counting the homes past the cap. One listing of one fixed folder.
pub(crate) fn counted_terminal_profile_homes(home: &Path) -> ProfileHomes {
    let root = TERMINAL_PROFILE_ROOT
        .iter()
        .fold(home.to_path_buf(), |path, part| path.join(part));
    let Ok(entries) = std::fs::read_dir(&root) else {
        return ProfileHomes {
            homes: Vec::new(),
            not_read: 0,
        };
    };
    let mut homes: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| entry.path().join("home"))
        .filter(|dir| std::fs::symlink_metadata(dir).is_ok_and(|meta| meta.is_dir()))
        .collect();
    homes.sort();
    let not_read = homes.len().saturating_sub(MAX_TERMINAL_PROFILES);
    homes.truncate(MAX_TERMINAL_PROFILES);
    ProfileHomes { homes, not_read }
}
