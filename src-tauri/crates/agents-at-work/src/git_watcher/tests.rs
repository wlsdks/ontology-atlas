use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use machine_calls::processes::KernelProcesses;
use machine_calls::resources::ProgramArguments as _;

use super::*;

struct Watches(Child);

impl Drop for Watches {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn git(folder: &Path, words: &[&str]) -> Command {
    let mut git = Command::new("git");
    git.args(words)
        .current_dir(folder)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    git
}

fn is_told(child: &Child) -> bool {
    is_git_watcher(&mut |block| KernelProcesses.arguments(child.id(), block))
}

#[test]
fn a_real_watcher_of_git_is_told_from_a_git_that_does_something_else() {
    let folder = tempfile::tempdir().unwrap();
    assert!(
        git(folder.path(), &["init", "-q"])
            .status()
            .unwrap()
            .success()
    );
    let start = |words: &[&str]| Watches(git(folder.path(), words).spawn().unwrap());
    let watcher = start(&[
        "-c",
        "core.pager=cat",
        "--literal-pathspecs",
        WATCHER,
        "run",
    ]);
    let other = start(&["-c", "alias.x=fsmonitor--daemon", "hash-object", "--stdin"]);
    // Until it is the program Git, a child has the words of this one.
    let limit = Instant::now() + Duration::from_secs(10);
    while !is_told(&watcher.0) {
        assert!(Instant::now() < limit, "the watcher is never told");
        std::thread::sleep(Duration::from_millis(5));
    }
    assert!(!is_told(&other.0));
}
