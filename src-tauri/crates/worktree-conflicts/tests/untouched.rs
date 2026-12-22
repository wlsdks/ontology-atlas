//! Atlas compares and leaves no trace: no object, ref or index byte of the repository changes, and
//! no program the repository names runs. Each planted program is first seen to run under the plain
//! `git`. The markers are `touch`ed by a shell, so these tests run on Unix only.
#![cfg(unix)]
#![expect(
    clippy::disallowed_methods,
    reason = "a test writes its fixture and runs the plain git"
)]

mod support;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use support::{COMMITTED_S, Repository, git, plain};
use worktree_conflicts::ConflictFileKind;

struct Planted {
    repository: Repository,
    marker: PathBuf,
}

/// Two worktrees that collide on `f.txt`, with `attributes` committed for it.
fn colliding(attributes: &str) -> Planted {
    let repository = Repository::new(&[("f.txt", "base\n"), (".gitattributes", attributes)]);
    repository.branch("a", &[("f.txt", "of a\n")]);
    repository.branch("b", &[("f.txt", "of b\n")]);
    let marker = repository.beside("PLANTED_PROGRAM_RAN");
    Planted { repository, marker }
}

impl Planted {
    fn config(&self, name: &str, value: &str) {
        git(&self.repository.root(), &["config", name, value]);
    }

    /// A shell command that leaves the marker, then does `then`.
    fn weapon(&self, then: &str) -> String {
        format!("touch '{}'; {then}", self.marker.display())
    }

    /// `f.txt` of `folder` looks changed until Git reads it, so `status` runs its clean filter.
    #[expect(
        clippy::unused_self,
        reason = "a step of the fixture, called on it like the others"
    )]
    fn look_changed(&self, folder: &Path) {
        let file = folder.join("f.txt");
        let text = std::fs::read_to_string(&file).expect("file");
        std::fs::write(&file, text.to_uppercase()).expect("file");
    }

    /// Fires the weapon with the plain git, then reads with Atlas and expects silence.
    fn assert_only_plain_git_runs_it(mut self, folder: &Path, args: &[&str]) {
        plain(folder, COMMITTED_S, args, b"");
        assert!(self.marker.exists(), "the fixture is live: git {args:?}");
        std::fs::remove_file(&self.marker).expect("marker");

        let before = traces(&self.repository);
        assert_eq!(self.repository.pairs().len(), 1);
        let after = traces(&self.repository);
        assert!(!self.marker.exists(), "Atlas ran a planted program");
        assert_eq!(before, after);
    }
}

/// Every file below the repository's Git folder by its bytes: objects, refs, logs, and the
/// index of each worktree, with the working files beside them.
fn traces(repository: &Repository) -> BTreeMap<PathBuf, Vec<u8>> {
    fn walk(folder: &Path, found: &mut BTreeMap<PathBuf, Vec<u8>>) {
        for entry in std::fs::read_dir(folder).expect("folder") {
            let path = entry.expect("entry").path();
            if path.is_dir() {
                walk(&path, found);
            } else {
                let bytes = std::fs::read(&path).expect("file");
                found.insert(path, bytes);
            }
        }
    }
    let mut found = BTreeMap::new();
    for branch in ["main", "a", "b"] {
        walk(&repository.at(branch), &mut found);
    }
    found
}

#[test]
fn a_trial_merge_writes_no_object_into_the_repository() {
    let mut planted = colliding("");
    // Apart from the collision, this merge makes a blob and trees neither branch has.
    planted
        .repository
        .commit("a", &[("g.txt", "1\n2\n3\n4\n5\n")], "g");
    let status = |planted: &Planted| {
        ["main", "a", "b"].map(|branch| {
            let folder = planted.repository.at(branch);
            git(&folder, &["--no-optional-locks", "status", "--porcelain"])
        })
    };
    planted
        .repository
        .write("a", &[("f.txt", "not committed\n")]);
    let (before, said) = (traces(&planted.repository), status(&planted));
    assert_eq!(planted.repository.pairs().len(), 1);
    assert_eq!(before, traces(&planted.repository));
    assert_eq!(said, status(&planted));
}

#[test]
fn no_planted_merge_driver_runs() {
    let planted = colliding("f.txt merge=planted\n");
    planted.config("merge.planted.driver", &planted.weapon("exit 1"));
    let root = planted.repository.root();
    planted.assert_only_plain_git_runs_it(&root, &["merge-tree", "--write-tree", "a", "b"]);
}

/// The person's own program merges in their terminal. Here nothing is merged, and it may write the
/// file in the folder it runs in.
#[test]
fn no_merge_driver_of_the_persons_own_runs() {
    let mut planted = colliding("f.txt merge=own\n");
    let global = planted.repository.beside("global");
    let driver = planted.weapon("echo merged > %P; cp %P %A");
    let text = format!("[merge \"own\"]\n\tdriver = \"{driver}\"\n");
    std::fs::write(&global, text).expect("config");
    let own = |(name, _): &(std::ffi::OsString, std::ffi::OsString)| name == "GIT_CONFIG_GLOBAL";
    planted.repository.environment.retain(|entry| !own(entry));
    let entry = ("GIT_CONFIG_GLOBAL".into(), global.clone().into());
    planted.repository.environment.push(entry);

    let root = planted.repository.root();
    let include = format!("include.path={}", global.display());
    let trial = ["-c", &include, "merge-tree", "--write-tree", "a", "b"];
    plain(&root, COMMITTED_S, &trial, b"");
    assert!(planted.marker.exists(), "the fixture is live");
    std::fs::remove_file(&planted.marker).expect("marker");
    git(&root, &["checkout", "-q", "--", "."]);

    let before = traces(&planted.repository);
    let pairs = planted.repository.pairs();
    assert_eq!(pairs[0].files[0].kind, ConflictFileKind::OwnProgram);
    assert!(!planted.marker.exists(), "Atlas ran the person's program");
    assert_eq!(before, traces(&planted.repository));
}

#[test]
fn no_planted_filter_runs() {
    let planted = colliding("f.txt filter=planted\n");
    planted.config("filter.planted.clean", &planted.weapon("cat"));
    planted.config("filter.planted.smudge", &planted.weapon("cat"));
    let folder = planted.repository.at("a");
    planted.look_changed(&folder);
    planted.assert_only_plain_git_runs_it(&folder, &["--no-optional-locks", "status"]);
}

#[test]
fn no_planted_text_converter_or_diff_program_runs() {
    for setting in [
        "diff.planted.textconv",
        "diff.planted.command",
        "diff.external",
    ] {
        let planted = colliding("* diff=planted\n");
        planted.config(setting, &planted.weapon("true"));
        let root = planted.repository.root();
        planted.assert_only_plain_git_runs_it(&root, &["diff", "a", "b"]);
    }
}

#[test]
fn no_planted_hook_runs() {
    use std::os::unix::fs::PermissionsExt;
    let planted = colliding("");
    for name in [
        "post-index-change",
        "reference-transaction",
        "post-checkout",
    ] {
        let hook = planted.repository.root().join(".git/hooks").join(name);
        std::fs::create_dir_all(hook.parent().expect("hooks")).expect("hooks");
        let script = format!("#!/bin/sh\n{}\n", planted.weapon("true"));
        std::fs::write(&hook, script).expect("hook");
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).expect("mode");
    }
    let root = planted.repository.root();
    planted.assert_only_plain_git_runs_it(&root, &["update-ref", "refs/heads/other", "main"]);
}

#[test]
fn no_filter_of_a_submodule_runs() {
    let planted = colliding("");
    let module = planted.repository.beside("module");
    std::fs::create_dir(&module).expect("module");
    git(&module, &["init", "-q", "-b", "main"]);
    for (path, text) in [
        ("f.txt", "module\n"),
        (".gitattributes", "f.txt filter=planted\n"),
    ] {
        std::fs::write(module.join(path), text).expect("file");
    }
    git(&module, &["add", "--all"]);
    let identity = ["-c", "user.name=F", "-c", "user.email=f@example.invalid"];
    git(
        &module,
        &[&identity[..], &["commit", "-q", "-m", "module"]].concat(),
    );
    let folder = planted.repository.at("a");
    let source = module.to_str().expect("path");
    let allow = "protocol.file.allow=always";
    git(
        &folder,
        &["-c", allow, "submodule", "--quiet", "add", source, "sub"],
    );
    planted
        .repository
        .commit_all("a", "takes the module in", COMMITTED_S);
    let sub = folder.join("sub");
    git(
        &sub,
        &["config", "filter.planted.clean", &planted.weapon("cat")],
    );
    planted.look_changed(&sub);
    planted.assert_only_plain_git_runs_it(&folder, &["--no-optional-locks", "status"]);
}
