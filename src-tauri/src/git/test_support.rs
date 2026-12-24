use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

/// The bare repository stands in for `origin` locally; nothing touches the network.
pub(super) struct Scratch {
    dir: crate::test_folder::TestFolder,
    pub(super) work: PathBuf,
    origin: PathBuf,
}

impl Scratch {
    /// A repository with one commit.
    pub(super) fn new(name: &str) -> Self {
        Self::made(name, "", |_| {})
    }

    /// The same after `more`, which runs once for all tests that ask for `recipe` from one line:
    /// see [`test_git_settings::ready`].
    #[track_caller]
    pub(super) fn made(name: &str, recipe: &str, more: impl FnOnce(&Self)) -> Self {
        let scratch = Self::nothing_yet(name);
        test_git_settings::ready(recipe, &scratch.dir, |folder| {
            let built = Self::nothing_yet("building").at(folder);
            test_git_settings::repository(&built.work, &test_git_settings::TESTER);
            built.commit("one.md", "one");
            more(&built);
        });
        scratch
    }

    fn nothing_yet(name: &str) -> Self {
        let dir = crate::test_folder::TestFolder::new(&format!("remote-state-{name}"));
        let folder = dir.clone();
        Self {
            dir,
            work: PathBuf::new(),
            origin: PathBuf::new(),
        }
        .at(&folder)
    }

    fn at(self, folder: &Path) -> Self {
        Self {
            work: folder.join("work"),
            origin: folder.join("origin.git"),
            ..self
        }
    }

    pub(super) fn git(&self, args: &[&str]) -> String {
        let out = Command::new("git")
            .args(args)
            .current_dir(&self.work)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    pub(super) fn commit(&self, file: &str, body: &str) {
        fs::write(self.work.join(file), body).unwrap();
        self.git(&["add", file]);
        self.git(&["commit", "-qm", body]);
    }

    /// Installs `body` as the hook `name` in a hooks folder inside `.git`, named by an absolute
    /// `core.hooksPath` so no global setting decides which hooks run.
    #[cfg(unix)]
    pub(super) fn hook(&self, name: &str, body: &str) {
        use std::os::unix::fs::PermissionsExt;
        let hooks = self.work.join(".git").join("test-hooks");
        fs::create_dir_all(&hooks).unwrap();
        let hook = hooks.join(name);
        fs::write(&hook, format!("#!/bin/sh\n{body}\n")).unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        self.git(&["config", "core.hooksPath", &hooks.to_string_lossy()]);
    }

    /// Until the guard drops, Atlas runs a program that does `first` and is then the real Git.
    #[cfg(unix)]
    pub(super) fn with_git(&self, first: &str) -> crate::test_git::stand_in::Guard {
        let folder = self.work.with_file_name("stand-in-git");
        fs::create_dir_all(&folder).unwrap();
        let real_path = std::env::var("PATH").unwrap();
        crate::test_program::write_stand_in(
            &folder.join("git"),
            &format!("{first}\nPATH='{real_path}' exec git \"$@\""),
        );
        crate::test_git::stand_in::install(&folder, std::time::Duration::from_secs(60))
    }

    /// The locks a `git` that ended without cleaning up left in `.git`.
    #[cfg(unix)]
    pub(super) fn locks(&self) -> Vec<String> {
        fs::read_dir(self.work.join(".git"))
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|name| PathBuf::from(name).extension() == Some("lock".as_ref()))
            .collect()
    }

    /// Makes the bare repository and names it `origin`.
    pub(super) fn add_origin(&self) {
        test_git_settings::ready("", &self.origin, |bare| {
            fs::create_dir(bare).unwrap();
            let made = Command::new("git")
                .args(["init", "-q", "--bare", "-b", "main"])
                .current_dir(bare)
                .status();
            assert!(made.unwrap().success());
        });
        self.follow_origin(&self.work);
        test_git_settings::set(
            &self.work,
            &[("remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*")],
        );
    }

    /// Names the bare repository `origin` in the config of `clone`.
    pub(super) fn follow_origin(&self, clone: &Path) {
        let url = self.origin.to_string_lossy();
        test_git_settings::set(clone, &[("remote.origin.url", &url)]);
    }

    /// Takes the place of `origin` out of the config of `clone`, which is to be cloned to another.
    pub(super) fn forget_origin(clone: &Path) {
        let config = clone.join(".git").join("config");
        let named = fs::read_to_string(&config).unwrap();
        let lines = named.lines().filter(|line| !line.contains("url = "));
        fs::write(
            &config,
            lines.flat_map(|line| [line, "\n"]).collect::<String>(),
        )
        .unwrap();
    }

    pub(super) fn origin_main(&self) -> Option<String> {
        let out = Command::new("git")
            .args(["rev-parse", "--verify", "-q", "refs/heads/main"])
            .current_dir(&self.origin)
            .output()
            .unwrap();
        out.status
            .success()
            .then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
    }

    pub(super) fn vault(&self) -> String {
        self.work.to_string_lossy().into_owned()
    }

    /// A vault in `docs/` and a clean merge of a side branch whose `docs/two.md` (and a file
    /// outside the vault) the first-parent line lacked. Before it, the side branch took in `main`
    /// while `main` held no vault change, a merge that brought nothing onto its own line. Returns
    /// the vault path and the last merge's hash.
    pub(super) fn merged_side_branch(&self) -> (String, String) {
        let vault = self.work.join("docs");
        fs::create_dir_all(&vault).unwrap();
        self.commit("docs/base.md", "base");
        self.git(&["switch", "-q", "-c", "side"]);
        fs::write(vault.join("two.md"), "two\n").unwrap();
        fs::write(self.work.join("outside.txt"), "outside\n").unwrap();
        self.git(&["add", "docs/two.md", "outside.txt"]);
        self.git(&["commit", "-qm", "two"]);
        self.git(&["switch", "-q", "main"]);
        self.commit("other.txt", "other");
        self.git(&["switch", "-q", "side"]);
        self.git(&[
            "merge",
            "-q",
            "--no-ff",
            "-m",
            "Merge main into side",
            "main",
        ]);
        self.git(&["switch", "-q", "main"]);
        self.commit("docs/three.md", "three");
        self.git(&["merge", "-q", "--no-ff", "-m", "Merge side", "side"]);
        (
            vault.to_string_lossy().into_owned(),
            self.git(&["rev-parse", "HEAD"]),
        )
    }
}
