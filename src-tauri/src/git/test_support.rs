use std::fs;
use std::path::PathBuf;
use std::process::Command;

/// The bare repository stands in for `origin` locally; nothing touches the network.
pub(super) struct Scratch {
    _dir: crate::test_folder::TestFolder,
    pub(super) work: PathBuf,
    origin: PathBuf,
}

impl Scratch {
    pub(super) fn new(name: &str) -> Self {
        let dir = crate::test_folder::TestFolder::new(&format!("remote-state-{name}"));
        let work = dir.join("work");
        let origin = dir.join("origin.git");
        fs::create_dir_all(&work).unwrap();
        let scratch = Self {
            _dir: dir,
            work,
            origin,
        };
        scratch.git(&["init", "-q", "-b", "main"]);
        scratch.git(&["config", "user.email", "test@example.invalid"]);
        scratch.git(&["config", "user.name", "atlas test"]);
        scratch.git(&["config", "commit.gpgsign", "false"]);
        scratch.git(&["config", "core.autocrlf", "false"]);
        scratch.commit("one.md", "one");
        let out = Command::new("git")
            .args(["init", "-q", "--bare", "-b", "main"])
            .arg(&scratch.origin)
            .output()
            .unwrap();
        assert!(out.status.success(), "git init --bare");
        scratch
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
    pub(super) fn with_git(&self, first: &str) -> super::stand_in::Guard {
        let folder = self.work.with_file_name("stand-in-git");
        fs::create_dir_all(&folder).unwrap();
        let real_path = std::env::var("PATH").unwrap();
        crate::test_program::write_stand_in(
            &folder.join("git"),
            &format!("{first}\nPATH='{real_path}' exec git \"$@\""),
        );
        super::stand_in::install(&folder, std::time::Duration::from_secs(60))
    }

    /// The process id a hook wrote to `.git/<file>`, once it has.
    #[cfg(unix)]
    pub(super) fn written_pid(&self, file: &str) -> u32 {
        let path = self.work.join(".git").join(file);
        let started = std::time::Instant::now();
        loop {
            if let Ok(text) = fs::read_to_string(&path)
                && let Ok(pid) = text.trim().parse()
            {
                return pid;
            }
            assert!(
                started.elapsed() < std::time::Duration::from_secs(30),
                "no pid in {file}"
            );
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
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

    pub(super) fn add_origin(&self) {
        let origin = self.origin.to_string_lossy().into_owned();
        self.git(&["remote", "add", "origin", &origin]);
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

/// Records `folders` as the code folders connected for the projects of `vault`, as the app's own
/// record writes them.
pub(crate) fn connect(vault: &std::path::Path, folders: &[(&str, &std::path::Path)]) {
    let bindings: Vec<serde_json::Value> = folders
        .iter()
        .map(|(project, root)| {
            serde_json::json!({
                "projectSlug": project,
                "sourceId": "made-up",
                "rootPath": root,
                "kind": "git",
                "boundAt": "2026-09-01T00:00:00.000Z",
            })
        })
        .collect();
    let record = vault.join(project_source::SOURCE_STATE_RELATIVE_PATH);
    std::fs::create_dir_all(record.parent().unwrap()).unwrap();
    let text = serde_json::json!({ "contractVersion": 1, "bindings": bindings });
    std::fs::write(record, text.to_string()).unwrap();
}

/// The one file that holds a commit of a repository, moved aside for a pipe Git waits on for ever,
/// as a dead disk or another program could leave it.
#[cfg(unix)]
pub(crate) struct PlantedPipe {
    object: PathBuf,
    kept: PathBuf,
}

#[cfg(unix)]
impl PlantedPipe {
    pub(crate) fn over(checkout: &std::path::Path, commit: &str) -> Self {
        let (folder, name) = commit.split_at(2);
        let object = checkout.join(".git/objects").join(folder).join(name);
        let kept = object.with_extension("kept");
        fs::rename(&object, &kept).unwrap();
        crate::directory_handles::make_fifo(&object);
        Self { object, kept }
    }

    pub(crate) fn lift(self) {
        fs::rename(&self.kept, &self.object).unwrap();
    }
}
