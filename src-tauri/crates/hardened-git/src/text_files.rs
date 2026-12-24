//! The files of text `git` reads whole on an ordinary read. It sets no bound of its own, and
//! opening a named pipe waits for a writer that may never come, so each is looked at before every
//! run and no `git` runs past one that is not an ordinary file of a size a person would keep.
//!
//! Some lie where `git` always looks; two lie where the repository's config says. A setting that no
//! answer depends on, such as the order a diff lists its files in, is turned off instead
//! (`crate::argv`). These two are not: without them a file the person left out would be staged, or
//! be stored with other line endings.

use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use crate::HardeningError;
use crate::pre_read::{Environment, Place, pre_read, printed_path, read_up_to};
use crate::repository_files::rev_parse_path;

/// A hundred times the longest list of ignored names a person writes.
pub(crate) const TEXT_LIMIT: u64 = 16 * 1024 * 1024;
/// A path `git config` prints.
const PATH_LIMIT: u64 = 64 * 1024;

/// The files the repository's config names, by their setting.
pub(crate) type NamedTexts = BTreeMap<&'static str, PathBuf>;

/// The setting `key` is, for one that names such a file. `key` is as `git config` prints it.
pub(crate) fn setting_of(key: &[u8]) -> Option<&'static str> {
    match key {
        b"core.attributesfile" => Some("core.attributesFile"),
        b"core.excludesfile" => Some("core.excludesFile"),
        _ => None,
    }
}

/// What a setting names, and whether that holds for as long as the config does: `git` may have
/// given no answer.
pub(crate) struct NamedText {
    pub(crate) path: Option<PathBuf>,
    pub(crate) is_sure: bool,
}

/// The file `setting` names at `place`, spelled out by `git` itself (`~`, `%(prefix)`). No path when
/// it names none or `git` cannot spell it out, and then the run itself stops with `git`'s words.
pub(crate) fn named_by(
    setting: &str,
    place: &Place,
    environment: &Environment,
) -> Result<NamedText, HardeningError> {
    let args = [
        "config",
        "--includes",
        "--type=path",
        "-z",
        "--get",
        setting,
    ];
    let read = pre_read(place, environment, &args, |stdout| {
        read_up_to(stdout, PATH_LIMIT)
    })?;
    let printed = read
        .filter(|read| read.code == 0)
        .and_then(|read| printed_path(read.output.strip_suffix(b"\0")?));
    let is_sure = printed.is_some();
    let path = match printed.filter(|path| !path.as_os_str().is_empty()) {
        Some(path) if path.is_relative() => path,
        path => return Ok(NamedText { path, is_sure }),
    };
    // `git` goes to the top of the working tree first. A repository kept for a submodule has none
    // to say where the file would be.
    let top = match place {
        Place::GitDir(_) => return Err(HardeningError::NestedRepositoriesUnread),
        _ => rev_parse_path(place, environment, &[OsStr::new("--show-toplevel")])?,
    };
    Ok(NamedText {
        is_sure: top.is_some(),
        path: Some(top.unwrap_or_else(|| place.path().to_path_buf()).join(path)),
    })
}

/// The files at a fixed place: `git_dir` is the repository's own folder and `common_dir` the one it
/// shares with its other working trees.
fn at_fixed_places(git_dir: &Path, common_dir: &Path) -> [(&'static str, PathBuf); 6] {
    [
        ("info/attributes", common_dir.join("info/attributes")),
        ("info/exclude", common_dir.join("info/exclude")),
        ("info/grafts", common_dir.join("info/grafts")),
        ("info/sparse-checkout", git_dir.join("info/sparse-checkout")),
        (
            "objects/info/alternates",
            common_dir.join("objects/info/alternates"),
        ),
        ("shallow", common_dir.join("shallow")),
    ]
}

/// One that is missing or cannot be opened is none of this module's: `git` goes on without it.
fn is_bounded(path: &Path) -> bool {
    std::fs::metadata(path).map_or(true, |found| {
        found.is_dir() || (found.is_file() && found.len() <= TEXT_LIMIT)
    })
}

/// Refuses the run when one of the files is no ordinary file or is past [`TEXT_LIMIT`].
pub(crate) fn refuse_unbounded(
    git_dir: &Path,
    common_dir: &Path,
    named: &NamedTexts,
) -> Result<(), HardeningError> {
    let fixed = at_fixed_places(git_dir, common_dir);
    let all = fixed
        .iter()
        .map(|(name, path)| (*name, path))
        .chain(named.iter().map(|(name, path)| (*name, path)));
    for (name, path) in all {
        if !is_bounded(path) {
            return Err(HardeningError::UnboundedFile(name));
        }
    }
    Ok(())
}
