//! The file an earlier Atlas left beside a sign-in the person made in its own Claude folder.

use std::path::{Path, PathBuf};

const SIGNED_IN_HERE_MARK: &str = ".atlas-signed-in-here";

pub(super) fn mark_path(config_dir: &Path) -> PathBuf {
    config_dir.join(SIGNED_IN_HERE_MARK)
}

pub(super) fn signed_in_here(config_dir: &Path) -> bool {
    mark_path(config_dir).is_file()
}

pub(super) fn forget_signed_in_here(config_dir: &Path) -> std::io::Result<()> {
    super::gone(std::fs::remove_file(mark_path(config_dir)))
}
