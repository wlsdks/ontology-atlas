use std::cell::Cell;
use std::fs::File;

use super::*;

/// A target folder with one program in it, and how often its ready folder was built.
struct Bin {
    folder: tempfile::TempDir,
    program: PathBuf,
    built: Cell<usize>,
    given: Cell<usize>,
}

impl Bin {
    fn new() -> Self {
        let folder = tempfile::tempdir().unwrap();
        let program = folder.path().join("program");
        fs::write(&program, "first").unwrap();
        let (built, given) = (Cell::new(0), Cell::new(0));
        Self {
            folder,
            program,
            built,
            given,
        }
    }

    fn of_this(&self) -> PathBuf {
        folders_of(&self.program, SystemTime::now()).unwrap()
    }

    /// The text that the ready folder of `recipe` gives, which `text` is when it is built now.
    fn text(&self, of_this: &Path, recipe: &str, text: &str) -> String {
        self.given.set(self.given.get() + 1);
        let clone = self
            .folder
            .path()
            .join(format!("clone-{}", self.given.get()));
        ready_in(of_this, recipe, &clone, |folder| {
            self.built.set(self.built.get() + 1);
            fs::create_dir_all(folder.join("deep")).unwrap();
            fs::write(folder.join("deep/file"), text).unwrap();
        });
        fs::read_to_string(clone.join("deep/file")).unwrap()
    }
}

fn kept(of_this: &Path) -> Vec<String> {
    let names = folders_in(of_this).into_iter();
    names
        .map(|path| path.file_name().unwrap().to_string_lossy().into_owned())
        .collect()
}

#[test]
fn a_folder_is_built_once_for_each_recipe() {
    let bin = Bin::new();
    let of_this = bin.of_this();
    assert_eq!(bin.text(&of_this, "a", "one"), "one");
    assert_eq!(bin.text(&of_this, "a", "not built"), "one");
    assert_eq!(bin.text(&of_this, "b", "two"), "two");
    assert_eq!(bin.built.get(), 2);
    assert_eq!(kept(&of_this).len(), 2, "nothing half made is left");
}

/// The program built anew has the file of the old one, in the same size, and its old folders go.
#[test]
fn a_program_built_anew_never_gets_the_folder_of_the_old_one() {
    let bin = Bin::new();
    let old = bin.of_this();
    assert_eq!(bin.text(&old, "a", "old"), "old");
    let later = SystemTime::now() + Duration::from_secs(1);
    File::options()
        .write(true)
        .open(&bin.program)
        .and_then(|file| file.set_modified(later))
        .unwrap();
    let new = bin.of_this();
    assert_eq!(bin.text(&new, "a", "new"), "new");
    assert!(!old.exists(), "the old program's folders are gone");

    // The old one still runs: it builds its own again and takes nothing of the new one.
    assert_eq!(bin.text(&old, "a", "old"), "old");
    assert_eq!(bin.text(&new, "a", "new"), "new");
}

#[test]
fn a_folder_is_never_older_than_a_day() {
    let bin = Bin::new();
    let tomorrow = SystemTime::now() + Duration::from_hours(24);
    assert_ne!(Some(bin.of_this()), folders_of(&bin.program, tomorrow));
}

/// The process ends in the middle of the build: here by a panic, and by a kill, which leaves its
/// unfinished place behind.
#[test]
fn a_half_built_folder_is_never_given() {
    let bin = Bin::new();
    let of_this = bin.of_this();
    let clone = bin.folder.path().join("clone");
    let stopped = std::panic::catch_unwind(|| {
        ready_in(&of_this, "a", &clone, |folder| {
            fs::create_dir(folder).unwrap();
            panic!("stopped half way");
        });
    });
    assert!(stopped.is_err() && !clone.exists());
    assert_eq!(kept(&of_this), Vec::<String>::new());

    let killed = place_in(of_this.parent().unwrap()).unwrap().keep();
    fs::create_dir(killed.join("folder")).unwrap();
    assert_eq!(bin.text(&of_this, "a", "whole"), "whole");
    assert!(killed.exists(), "another process may still build there");
    // Windows opens no folder as a file, so its time cannot be set there.
    #[cfg(unix)]
    {
        let file = File::open(&killed).unwrap();
        file.set_modified(SystemTime::now() - HOUR).unwrap();
        sweep_older(of_this.parent().unwrap(), &of_this);
        assert!(!killed.exists());
    }
}

#[test]
fn many_at_once_each_get_a_whole_folder() {
    let bin = Bin::new();
    let of_this = bin.of_this();
    std::thread::scope(|scope| {
        for at in 0..16 {
            let (of_this, clone) = (&of_this, bin.folder.path().join(format!("at-{at}")));
            scope.spawn(move || {
                ready_in(of_this, "a", &clone, |folder| {
                    fs::create_dir(folder).unwrap();
                    for file in 0..50 {
                        fs::write(folder.join(file.to_string()), "text").unwrap();
                    }
                });
                assert_eq!(folders_in(&clone).len(), 50);
            });
        }
    });
    assert_eq!(kept(&of_this).len(), 1);
}

/// The copy file by file, where the system clones nothing, gives what the clone gives.
#[test]
fn a_copy_and_a_clone_are_the_same() {
    let bin = Bin::new();
    let from = bin.folder.path().join("from");
    fs::create_dir_all(from.join("deep/empty")).unwrap();
    fs::write(from.join("deep/file"), "text").unwrap();
    let old = SystemTime::now() - Duration::from_hours(1);
    let file = File::options().write(true).open(from.join("deep/file"));
    file.unwrap().set_modified(old).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink("file", from.join("deep/link")).unwrap();
    let [clone, copy] = ["clone", "copy"].map(|name| bin.folder.path().join(name));
    #[cfg(target_os = "macos")]
    clone_whole(&from, &clone).expect("this disk clones a folder");
    #[cfg(not(target_os = "macos"))]
    clone_folder(&from, &clone);
    copy_folder(&from, &copy).unwrap();
    for made in [clone, copy] {
        assert!(made.join("deep/empty").is_dir());
        let file = made.join("deep/file");
        assert_eq!(fs::read_to_string(&file).unwrap(), "text");
        assert_eq!(fs::metadata(&file).unwrap().modified().unwrap(), old);
        #[cfg(unix)]
        assert_eq!(
            fs::read_link(made.join("deep/link")).unwrap(),
            Path::new("file")
        );
    }
}
