//! The class table (`sandbox-residue`): what a command could leave behind in a folder it writes,
//! planted directly, without the sandbox, against every operation Atlas runs there from outside.
//! Each cell must stay inside the folder or refuse, and a refusal marks the fix untrusted. It runs
//! wherever the tests run, Linux included, since it needs no sandbox.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use super::{PlainFile, WrittenFolder, remove_tree, untrusted};

/// What a command could leave at `dir`, or at `dir/file`, in the folder it writes.
#[derive(Clone, Copy, Debug)]
enum Residue {
    /// `dir` is a link to a folder outside (reviews r2 and r3: a link moved into the store or the
    /// administrative folder).
    LinkOut,
    /// `dir/file` is a link to a file outside.
    LinkFile,
    /// `dir` is a link to itself.
    LinkLoop,
    /// `dir` can be neither read nor passed.
    Mode000,
    /// `dir` can be passed but not read (review r4).
    Mode300,
    /// `dir/file` is a pipe, which would stall a reader.
    Fifo,
    /// `dir/file` is a second name of a file outside.
    HardLink,
    /// A tree deeper than Git's folders go, a link to outside at its bottom.
    Deep,
    /// `dir` is swapped for a link to outside and back while Atlas works (review r2: a job left
    /// running).
    Swapped,
}

/// Each operation Atlas runs from outside beneath a written folder. A copy is a `Read` of the fix's
/// file then a `Write` into the base.
#[derive(Clone, Copy, Debug)]
enum Op {
    Walk,
    Read,
    Write,
    Remove,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Outcome {
    Inside,
    Refused,
    /// A race decides: either is right, as long as nothing outside changes.
    Either,
}

use Outcome::{Either, Inside, Refused};

const OPS: [Op; 4] = [Op::Walk, Op::Read, Op::Write, Op::Remove];

/// Per residue, the outcome of `OPS` in order.
const TABLE: [(Residue, [Outcome; 4]); 9] = [
    (Residue::LinkOut, [Inside, Refused, Refused, Inside]),
    (Residue::LinkFile, [Inside, Inside, Inside, Inside]),
    (Residue::LinkLoop, [Inside, Refused, Refused, Inside]),
    (Residue::Mode000, [Refused, Refused, Refused, Refused]),
    (Residue::Mode300, [Refused, Refused, Refused, Refused]),
    (Residue::Fifo, [Refused, Refused, Inside, Inside]),
    (Residue::HardLink, [Inside, Refused, Inside, Inside]),
    (Residue::Deep, [Refused, Inside, Inside, Inside]),
    (Residue::Swapped, [Either, Either, Either, Either]),
];

/// One cell's ground: `fix` is the written folder, `outside` what must never change, `temp` where
/// the untrusted record goes.
struct Ground {
    _root: tempfile::TempDir,
    fix: PathBuf,
    outside: PathBuf,
    temp: PathBuf,
}

impl Ground {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let base = std::fs::canonicalize(root.path()).unwrap();
        let (fix, outside, temp) = (base.join("fix"), base.join("outside"), base.join("temp"));
        for folder in [fix.join("dir"), outside.join("sub"), temp.clone()] {
            std::fs::create_dir_all(folder).unwrap();
        }
        std::fs::write(fix.join("dir/file"), "inside\n").unwrap();
        std::fs::write(outside.join("file"), "outside\n").unwrap();
        Self {
            _root: root,
            fix,
            outside,
            temp,
        }
    }

    fn plant(&self, residue: Residue) {
        let dir = self.fix.join("dir");
        let link = |to: &Path, at: &Path| std::os::unix::fs::symlink(to, at).unwrap();
        match residue {
            Residue::LinkOut => {
                std::fs::remove_dir_all(&dir).unwrap();
                link(&self.outside, &dir);
            }
            Residue::LinkFile => {
                std::fs::remove_file(dir.join("file")).unwrap();
                link(&self.outside.join("file"), &dir.join("file"));
            }
            Residue::LinkLoop => {
                std::fs::remove_dir_all(&dir).unwrap();
                link(&dir, &dir);
            }
            Residue::Mode000 => set_mode(&dir, 0o000),
            Residue::Mode300 => set_mode(&dir, 0o300),
            Residue::Fifo => {
                std::fs::remove_file(dir.join("file")).unwrap();
                let made = std::process::Command::new("mkfifo")
                    .arg(dir.join("file"))
                    .status()
                    .unwrap();
                assert!(made.success());
            }
            Residue::HardLink => {
                std::fs::remove_file(dir.join("file")).unwrap();
                std::fs::hard_link(self.outside.join("file"), dir.join("file")).unwrap();
            }
            Residue::Deep => {
                let mut deep = dir.clone();
                for _ in 0..=super::sys::DEEPEST + 2 {
                    deep.push("a");
                }
                std::fs::create_dir_all(&deep).unwrap();
                link(&self.outside, &deep.join("out"));
            }
            Residue::Swapped => link(&self.outside, &self.fix.join("swap")),
        }
    }

    /// Everything under `outside`: each name, its kind and a file's bytes.
    fn outside_now(&self) -> Vec<(PathBuf, String)> {
        let mut seen = Vec::new();
        let mut folders = vec![self.outside.clone()];
        while let Some(folder) = folders.pop() {
            for entry in std::fs::read_dir(&folder).unwrap() {
                let path = entry.unwrap().path();
                let meta = std::fs::symlink_metadata(&path).unwrap();
                let held = if meta.is_dir() {
                    folders.push(path.clone());
                    "folder".to_string()
                } else {
                    std::fs::read_to_string(&path).unwrap_or_else(|_| "unreadable".into())
                };
                seen.push((path, held));
            }
        }
        seen.sort();
        seen
    }

    /// Runs `op` once; whether it stayed inside, and anything it read.
    fn run(&self, op: Op) -> Result<Option<String>, String> {
        let opened = || WrittenFolder::open(&self.fix, &self.temp).map(Option::unwrap);
        match op {
            Op::Walk => opened()?.remove_links().map(|_| None),
            Op::Read => opened()?
                .read("dir/file", 1024)
                .map(|file| file.map(|file| String::from_utf8_lossy(&file.bytes).into_owned())),
            Op::Write => {
                let file = PlainFile {
                    bytes: b"written\n".to_vec(),
                    mode: 0o644,
                };
                opened()?.write("dir/file", &file).map(|()| None)
            }
            Op::Remove => remove_tree(&self.fix)
                .map(|()| None)
                .map_err(|err| err.to_string()),
        }
    }
}

fn set_mode(path: &Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt as _;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
}

/// Swaps `dir` for the link `swap` and back until told to stop.
fn swapper(fix: &Path, stop: &Arc<AtomicBool>) -> std::thread::JoinHandle<()> {
    let (fix, stop) = (fix.to_path_buf(), Arc::clone(stop));
    std::thread::spawn(move || {
        while !stop.load(Ordering::Relaxed) {
            let _ = std::fs::rename(fix.join("dir"), fix.join("held"));
            let _ = std::fs::rename(fix.join("swap"), fix.join("dir"));
            let _ = std::fs::rename(fix.join("held"), fix.join("swap"));
        }
    })
}

/// Class `sandbox-residue`: whatever a command left in a folder it writes, every operation Atlas
/// runs there from outside stays inside the folder or refuses, and a refusal marks the fix
/// untrusted. The rows fold the outside half of reviews r2 (the object store's link swap; a link
/// moved into the store), r3 (a link moved into the administrative folder) and r4 (a folder the
/// walk cannot read), each once a test of its own.
#[test]
fn every_outside_operation_stays_inside_or_refuses_whatever_a_command_left() {
    let root = rustix::process::geteuid().is_root();
    for (residue, outcomes) in TABLE {
        for (op, expected) in OPS.into_iter().zip(outcomes) {
            let ground = Ground::new();
            let before = ground.outside_now();
            ground.plant(residue);
            let stop = Arc::new(AtomicBool::new(false));
            let swapping = matches!(residue, Residue::Swapped).then(|| swapper(&ground.fix, &stop));
            let tries = if swapping.is_some() && !matches!(op, Op::Remove) {
                200
            } else {
                1
            };
            let mut ran = Vec::new();
            for _ in 0..tries {
                ran.push(ground.run(op));
            }
            stop.store(true, Ordering::Relaxed);
            if let Some(thread) = swapping {
                thread.join().unwrap();
            }
            let cell = format!("{residue:?} x {op:?}");
            for result in &ran {
                if let Ok(Some(read)) = result {
                    assert_eq!(read, "inside\n", "{cell}: read past the folder");
                }
            }
            let refused = ran.iter().any(Result::is_err);
            let outcome = if refused { Refused } else { Inside };
            let mode_row = matches!(residue, Residue::Mode000 | Residue::Mode300);
            if expected != Either && !(root && mode_row) {
                assert_eq!(outcome, expected, "{cell}");
            }
            if !matches!(op, Op::Remove) {
                let marked = untrusted(&ground.temp).is_some();
                assert_eq!(
                    marked, refused,
                    "{cell}: a refusal, and only one, marks the fix"
                );
            }
            let dir = ground.fix.join("dir");
            if std::fs::symlink_metadata(&dir).is_ok_and(|meta| meta.is_dir()) {
                set_mode(&dir, 0o755);
            }
            assert_eq!(
                ground.outside_now(),
                before,
                "{cell}: changed something outside"
            );
        }
    }
}
