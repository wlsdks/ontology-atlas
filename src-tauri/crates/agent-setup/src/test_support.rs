use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

pub(super) type ProbeClosures<'a> = (
    Box<dyn Fn(&Path) -> bool + 'a>,
    Box<dyn Fn(&Path) -> Vec<String> + 'a>,
    Box<dyn Fn(&Path) -> Option<String> + 'a>,
);

pub(super) fn probe_with<'a>(
    files: &'a HashSet<PathBuf>,
    dirs: &'a std::collections::HashMap<PathBuf, Vec<String>>,
) -> ProbeClosures<'a> {
    (
        Box::new(move |p: &Path| files.contains(p)),
        Box::new(move |p: &Path| dirs.get(p).cloned().unwrap_or_default()),
        Box::new(move |_: &Path| None),
    )
}

pub(super) fn empty_dirs() -> std::collections::HashMap<PathBuf, Vec<String>> {
    std::collections::HashMap::new()
}

pub(super) fn test_bin_dir() -> PathBuf {
    PathBuf::from("/atlas-test-bin")
}

pub(super) fn test_bin(name: &str) -> PathBuf {
    test_bin_dir().join(name)
}

pub(super) fn test_path_env() -> OsString {
    std::env::join_paths([test_bin_dir()]).unwrap()
}
