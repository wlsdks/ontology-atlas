use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use act_door::PageMint;

use super::registry::{RegistryLaunch, registry_agent};

/// The process has one page mint, so every test here shares it.
pub(super) static MINT: LazyLock<PageMint> =
    LazyLock::new(|| PageMint::take().expect("no test of this crate installs the app's handler"));

pub(super) fn npx_package(runtime_id: &str) -> &'static str {
    match &registry_agent(runtime_id)
        .unwrap_or_else(|| panic!("missing registry agent: {runtime_id}"))
        .launch
    {
        RegistryLaunch::Npx { package, .. } => package,
        _ => panic!("runtime is not backed by npx: {runtime_id}"),
    }
}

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

pub(super) fn scratch(tag: &str) -> crate::test_folder::TestFolder {
    crate::test_folder::TestFolder::new(&format!("acp-npx-{tag}"))
}

/// A program that leaves the process group of the shell that starts it and keeps that shell's
/// streams open. It ends when this value goes, by the file it is told to watch, or after 30 seconds.
#[cfg(unix)]
pub(super) struct LeftProgram {
    folder: tempfile::TempDir,
}

#[cfg(unix)]
impl LeftProgram {
    pub(super) fn new() -> Self {
        let folder = tempfile::tempdir().expect("a temporary folder");
        Self { folder }
    }

    /// Starts it, and goes on once it has left.
    pub(super) fn script(&self) -> String {
        let pid = self.pid_file();
        let pid = pid.display();
        format!(
            "perl -e 'setpgrp(0, 0); open(my $pid, \">\", $ARGV[0]); print $pid $$; close $pid; \
             select(undef, undef, undef, 0.05) while -e $ARGV[0] && time - $^T < 30' '{pid}' & \
             until [ -s '{pid}' ]; do sleep 0.01; done"
        )
    }

    pub(super) fn runs(&self) -> bool {
        let pid = std::fs::read_to_string(self.pid_file()).expect("the program started");
        machine_calls::signal::process_is_signallable(pid.parse().expect("a pid"))
    }

    fn pid_file(&self) -> PathBuf {
        self.folder.path().join("pid")
    }
}
