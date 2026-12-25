use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

/// A repository with one commit, as `git/test_support.rs` of the app makes it.
pub(crate) struct Scratch {
    dir: crate::test_folder::TestFolder,
    pub(crate) work: PathBuf,
}

impl Scratch {
    pub(crate) fn new(name: &str) -> Self {
        let scratch = Self::nothing_yet(name);
        test_git_settings::ready("", &scratch.dir, |folder| {
            let built = Self::nothing_yet("building").at(folder);
            test_git_settings::repository(&built.work, &test_git_settings::TESTER);
            built.commit("one.md", "one");
        });
        scratch
    }

    fn nothing_yet(name: &str) -> Self {
        let dir = crate::test_folder::TestFolder::new(&format!("remote-state-{name}"));
        let folder = dir.clone();
        Self {
            dir,
            work: PathBuf::new(),
        }
        .at(&folder)
    }

    fn at(self, folder: &Path) -> Self {
        Self {
            work: folder.join("work"),
            ..self
        }
    }

    pub(crate) fn git(&self, args: &[&str]) -> String {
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

    pub(crate) fn commit(&self, file: &str, body: &str) {
        fs::write(self.work.join(file), body).unwrap();
        self.git(&["add", file]);
        self.git(&["commit", "-qm", body]);
    }

    /// Installs `body` as the hook `name` in a hooks folder inside `.git`, named by an absolute
    /// `core.hooksPath` so no global setting decides which hooks run.
    #[cfg(unix)]
    pub(crate) fn hook(&self, name: &str, body: &str) {
        use std::os::unix::fs::PermissionsExt;
        let hooks = self.work.join(".git").join("test-hooks");
        fs::create_dir_all(&hooks).unwrap();
        let hook = hooks.join(name);
        fs::write(&hook, format!("#!/bin/sh\n{body}\n")).unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        self.git(&["config", "core.hooksPath", &hooks.to_string_lossy()]);
    }

    /// The locks a `git` that ended without cleaning up left in `.git`.
    #[cfg(unix)]
    pub(crate) fn locks(&self) -> Vec<String> {
        fs::read_dir(self.work.join(".git"))
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|name| PathBuf::from(name).extension() == Some("lock".as_ref()))
            .collect()
    }
}
