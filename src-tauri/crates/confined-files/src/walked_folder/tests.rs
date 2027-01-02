use std::cell::Cell;
use std::io::Read;
use std::os::windows::fs::{symlink_dir, symlink_file};
use std::process::Command;

use super::*;

const PLANTED: &str = "planted outside";

/// `<base>/repo`, which is read, and `<base>/outside`, which never is.
struct Places {
    _temp: tempfile::TempDir,
    base: PathBuf,
}

impl Places {
    fn new() -> Self {
        Self::within(tempfile::tempdir().unwrap())
    }

    fn within(temp: tempfile::TempDir) -> Self {
        let base = crate::real_path(temp.path()).unwrap();
        std::fs::create_dir(base.join("repo")).unwrap();
        std::fs::create_dir(base.join("outside")).unwrap();
        std::fs::write(base.join("outside/leak.ts"), PLANTED).unwrap();
        Self { _temp: temp, base }
    }

    fn repo(&self) -> PathBuf {
        self.base.join("repo")
    }

    fn outside(&self) -> PathBuf {
        self.base.join("outside")
    }

    fn put(&self, relative: &str, text: &str) {
        let path = verbatim_path(&self.repo().join(relative)).into_owned();
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn open(&self) -> WalkedFolder {
        WalkedFolder::open(&self.repo()).unwrap()
    }
}

fn run(program: &str, arguments: &[&OsStr]) {
    let ran = Command::new(program).args(arguments).output().unwrap();
    assert!(ran.status.success(), "{program} {arguments:?}: {ran:?}");
}

fn junction(at: &Path, to: &Path) {
    let words = ["/C", "mklink", "/J"].map(OsStr::new);
    run(
        "cmd",
        &[&words[..], &[at.as_os_str(), to.as_os_str()]].concat(),
    );
}

fn text_of(walked: &Walked) -> String {
    let mut text = String::new();
    walked.file().unwrap().read_to_string(&mut text).unwrap();
    text
}

fn read(folder: &WalkedFolder, relative: &str) -> Result<String, WalkRefusal> {
    folder
        .at(Path::new(relative), WalkedFor::Reading)
        .map(|walked| text_of(&walked))
}

fn listed(opened: &Walked) -> Vec<(String, NameKind)> {
    let mut names = Vec::new();
    let ended = opened
        .each_name(|name, kind| {
            names.push((name.to_string_lossy().into_owned(), kind));
            ControlFlow::<()>::Continue(())
        })
        .unwrap();
    assert_eq!(ended, None);
    names.sort_by(|a, b| a.0.cmp(&b.0));
    names
}

fn names_of(folder: &WalkedFolder, relative: &str) -> Vec<(String, NameKind)> {
    listed(&folder.at(Path::new(relative), WalkedFor::Reading).unwrap())
}

#[test]
fn a_file_is_read_and_told_as_the_disk_spells_it() {
    let places = Places::new();
    places.put("Src/문서/결제.ts", "const 금액 = 1;");
    let folder = places.open();
    let file = folder
        .at(Path::new("src/문서/결제.ts"), WalkedFor::Reading)
        .unwrap();
    assert!(!file.is_folder());
    assert_eq!(file.relative(), Path::new("Src\\문서\\결제.ts"));
    assert_eq!(text_of(&file), "const 금액 = 1;");
    let whole = folder.at(Path::new(""), WalkedFor::Asking).unwrap();
    assert!(whole.is_folder());
    assert_eq!(whole.relative(), Path::new(""));
    assert!(matches!(
        read(&folder, "src/none.ts"),
        Err(WalkRefusal::Missing)
    ));
    assert!(matches!(
        read(&folder, "src/문서/결제.ts/under"),
        Err(WalkRefusal::NotAFolder)
    ));
}

/// The answer is one for every link, so none tells what is where it leads, or whether anything is.
#[test]
fn every_link_is_refused_at_its_name_and_on_the_way_wherever_it_leads() {
    let places = Places::new();
    places.put("src/own.ts", "own");
    let (repo, outside) = (places.repo(), places.outside());
    junction(&repo.join("junction"), &outside);
    symlink_dir(&outside, repo.join("folder-link")).unwrap();
    symlink_dir(outside.join("none"), repo.join("dangling")).unwrap();
    symlink_dir(repo.join("src"), repo.join("inside")).unwrap();
    symlink_file(outside.join("leak.ts"), repo.join("leak.ts")).unwrap();
    symlink_file(outside.join("none.ts"), repo.join("none.ts")).unwrap();
    symlink_file(repo.join("src/own.ts"), repo.join("own.ts")).unwrap();
    let folder = places.open();
    for relative in [
        "junction",
        "junction/leak.ts",
        "junction/none.ts",
        "folder-link/leak.ts",
        "dangling/leak.ts",
        "inside/own.ts",
        "leak.ts",
        "none.ts",
        "own.ts",
    ] {
        for used in [WalkedFor::Reading, WalkedFor::Asking] {
            let answer = folder.at(Path::new(relative), used);
            assert!(
                matches!(answer, Err(WalkRefusal::Link)),
                "{relative}: {answer:?}"
            );
        }
    }
    let links: Vec<_> = names_of(&folder, "")
        .into_iter()
        .filter(|(name, _)| name != "src")
        .collect();
    assert_eq!(links.len(), 7);
    assert!(
        links.iter().all(|(_, kind)| *kind == NameKind::Link),
        "{links:?}"
    );
}

#[test]
fn a_root_below_a_link_is_refused() {
    let places = Places::new();
    std::fs::create_dir(places.outside().join("code")).unwrap();
    junction(&places.base.join("linked"), &places.outside());
    let through = places.base.join("linked/code");
    assert!(through.is_dir(), "the link leads nowhere");
    assert!(matches!(
        WalkedFolder::open(&through),
        Err(WalkRefusal::Link)
    ));
    assert!(matches!(
        WalkedFolder::open(&places.base.join("none")),
        Err(WalkRefusal::Missing)
    ));
    assert!(matches!(
        WalkedFolder::open(&places.outside().join("leak.ts")),
        Err(WalkRefusal::NotAFolder)
    ));
}

/// A program that swaps a folder for a junction between two steps wins nothing: before the folder is
/// opened the junction is refused, and afterwards the handle stays with the folder it was opened on.
#[test]
fn a_folder_swapped_for_a_junction_on_the_way_never_leads_out() {
    for swapped_before in ["src", "leak.ts"] {
        let places = Places::new();
        places.put("src/leak.ts", "own");
        let folder = places.open();
        let swaps = Cell::new(0);
        let answer = folder.at_pausing(Path::new("src/leak.ts"), WalkedFor::Reading, &|name| {
            if name == swapped_before {
                let src = places.repo().join("src");
                std::fs::rename(&src, places.repo().join("moved")).unwrap();
                junction(&src, &places.outside());
                swaps.set(swaps.get() + 1);
            }
        });
        assert_eq!(swaps.get(), 1);
        match answer {
            Err(WalkRefusal::Link) => assert_eq!(swapped_before, "src"),
            Ok(file) => {
                assert_eq!(swapped_before, "leak.ts");
                assert_eq!(file.relative(), Path::new("moved\\leak.ts"));
                assert_eq!(text_of(&file), "own");
            }
            other => panic!("{swapped_before}: {other:?}"),
        }
    }
}

/// A link to another computer signs the person in there as soon as it is followed. The stand-in for that
/// computer is a pipe of this one, named by its share, which hears of every open.
#[test]
fn where_a_link_leads_is_never_asked() {
    use std::os::windows::io::{FromRawHandle, OwnedHandle};
    use windows_sys::Win32::Foundation::{GENERIC_READ, GetLastError, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::PIPE_ACCESS_DUPLEX;
    use windows_sys::Win32::System::Pipes::{
        ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, PIPE_NOWAIT,
    };
    const ERROR_PIPE_LISTENING: u32 = 536;

    let places = Places::new();
    let name = format!("atlas-walk-{}", std::process::id());
    let wide: Vec<u16> = format!("\\\\.\\pipe\\{name}\0").encode_utf16().collect();
    // SAFETY: the name ends in a nul, and no security attributes are passed.
    let pipe = unsafe {
        CreateNamedPipeW(
            wide.as_ptr(),
            PIPE_ACCESS_DUPLEX,
            PIPE_NOWAIT,
            1,
            64,
            64,
            0,
            std::ptr::null(),
        )
    };
    assert_ne!(pipe, INVALID_HANDLE_VALUE);
    // SAFETY: the call succeeded, so nothing else owns the handle.
    let pipe = unsafe { OwnedHandle::from_raw_handle(pipe) };
    let was_opened = || {
        // SAFETY: a pipe that does not wait, open for the call.
        let asked = unsafe { ConnectNamedPipe(pipe.as_raw_handle(), std::ptr::null_mut()) };
        // SAFETY: reads this thread's last error.
        let state = unsafe { GetLastError() };
        // SAFETY: as above; it lets the next one in.
        unsafe { DisconnectNamedPipe(pipe.as_raw_handle()) };
        // SAFETY: as above; a pipe that was let go listens again only once it is asked to.
        unsafe { ConnectNamedPipe(pipe.as_raw_handle(), std::ptr::null_mut()) };
        asked == 0 && state != ERROR_PIPE_LISTENING
    };
    let link = places.repo().join("link.ts");
    symlink_file(format!("\\\\localhost\\pipe\\{name}"), &link).unwrap();
    was_opened();

    let folder = places.open();
    for used in [WalkedFor::Reading, WalkedFor::Asking] {
        let answer = folder.at(Path::new("link.ts"), used);
        assert!(matches!(answer, Err(WalkRefusal::Link)), "{answer:?}");
    }
    names_of(&folder, "");
    assert!(!was_opened(), "the walk opened what the link leads to");

    let followed = std::fs::OpenOptions::new()
        .access_mode(GENERIC_READ)
        .open(&link);
    assert!(
        was_opened(),
        "a plain open is not heard of, so the silence above proves nothing: {followed:?}"
    );
}

#[test]
fn a_short_name_is_told_as_the_long_one() {
    // Windows makes short names on the disk it stands on, and on another only where that was asked for.
    let windows = PathBuf::from(std::env::var_os("SystemRoot").unwrap());
    let places = Places::within(tempfile::tempdir_in(windows.join("Temp")).unwrap());
    places.put("credentials-of-prod.txt", "key");
    let long = places.repo().join("credentials-of-prod.txt");
    run(
        "fsutil",
        &["file", "setshortname"]
            .map(OsStr::new)
            .into_iter()
            .chain([long.as_os_str(), OsStr::new("PLAIN~1.TXT")])
            .collect::<Vec<_>>(),
    );
    assert!(
        places.repo().join("PLAIN~1.TXT").is_file(),
        "the disk took no short name"
    );
    let file = places
        .open()
        .at(Path::new("plain~1.txt"), WalkedFor::Asking)
        .unwrap();
    assert_eq!(file.relative(), Path::new("credentials-of-prod.txt"));
}

/// Win32 would open `.env` for `.env.`, a hidden stream for `a.ts:hidden` and the printer for `prn`.
#[test]
fn a_name_windows_would_rewrite_opens_only_a_file_of_that_very_name() {
    let places = Places::new();
    places.put(".env", "key");
    places.put("a.ts", "own");
    std::fs::write(places.repo().join("a.ts:hidden"), "hidden").unwrap();
    let folder = places.open();
    for relative in [
        ".env.",
        ".env ",
        ".env::$DATA",
        "a.ts:hidden",
        "a.ts::$DATA",
        "nul",
        "prn",
        "con.md",
        "..",
        "../outside/leak.ts",
        "src/../../outside/leak.ts",
        "C:\\Windows\\win.ini",
        "\\\\localhost\\none\\a.ts",
    ] {
        let answer = read(&folder, relative);
        assert!(
            matches!(answer, Err(WalkRefusal::Missing)),
            "{relative}: {answer:?}"
        );
    }
    places.put("con.md", "a note");
    places.put("odd./trimmed ", "kept");
    assert_eq!(read(&folder, "con.md").unwrap(), "a note");
    assert_eq!(read(&folder, "odd./trimmed ").unwrap(), "kept");
    assert_eq!(
        names_of(&folder, "odd."),
        [("trimmed ".to_string(), NameKind::File)]
    );
}

#[test]
fn a_path_far_over_the_old_limit_is_read_below_a_root_over_it_too() {
    let places = Places::new();
    let deep = format!("{}/", "가나다라마바사".repeat(10)).repeat(6);
    places.put(&format!("{deep}끝.ts"), "deep");
    let folder = places.open();
    assert_eq!(read(&folder, &format!("{deep}끝.ts")).unwrap(), "deep");
    let root = places.repo().join(&deep);
    assert!(root.as_os_str().len() > 400);
    let real = crate::real_path(&root).unwrap();
    let folder = WalkedFolder::open(&real).unwrap();
    assert_eq!(read(&folder, "끝.ts").unwrap(), "deep");
}

#[test]
fn a_file_with_a_second_name_outside_is_read_by_its_own() {
    let places = Places::new();
    std::fs::hard_link(
        places.outside().join("leak.ts"),
        places.repo().join("shared.ts"),
    )
    .unwrap();
    let folder = places.open();
    let file = folder
        .at(Path::new("shared.ts"), WalkedFor::Reading)
        .unwrap();
    assert_eq!(file.relative(), Path::new("shared.ts"));
}

/// One handle keeps its place in a listing, so a second listing by it used to go on where the first ended.
#[test]
fn a_folder_is_listed_whole_each_time_and_as_far_as_asked() {
    let places = Places::new();
    for number in 0..3_000 {
        places.put(&format!("many/a-name-of-some-length-{number:04}.md"), "");
    }
    places.put("many/folder/a.md", "");
    let folder = places.open();
    let names = names_of(&folder, "many");
    assert_eq!(names.len(), 3_001);
    assert_eq!(names[3_000], ("folder".to_string(), NameKind::Folder));
    let many = folder.at(Path::new("many"), WalkedFor::Reading).unwrap();
    for _ in 0..2 {
        let mut seen = 0;
        let stopped = many.each_name(|_, _| {
            seen += 1;
            if seen == 2_000 {
                ControlFlow::Break("enough")
            } else {
                ControlFlow::Continue(())
            }
        });
        assert_eq!((stopped.unwrap(), seen), (Some("enough"), 2_000));
        assert_eq!(listed(&many).len(), 3_001);
    }
    std::fs::create_dir(places.repo().join("empty")).unwrap();
    assert!(names_of(&folder, "empty").is_empty());
    for _ in 0..2 {
        assert_eq!(names_of(&folder, "").len(), 2);
    }
}

/// An open reader that held the folder would stop a person's rename, a worktree's removal or a build.
#[test]
fn nothing_read_is_held() {
    let places = Places::new();
    places.put("src/a.ts", "own");
    places.put("src/b.ts", "other");
    let folder = places.open();
    let file = folder
        .at(Path::new("src/a.ts"), WalkedFor::Reading)
        .unwrap();
    std::fs::remove_file(places.repo().join("src/a.ts")).unwrap();
    assert_eq!(text_of(&file), "own");
    std::fs::rename(places.repo(), places.base.join("renamed")).unwrap();
    let moved = folder
        .at(Path::new("src/b.ts"), WalkedFor::Reading)
        .unwrap();
    assert_eq!(moved.relative(), Path::new("src\\b.ts"));
    assert_eq!(text_of(&moved), "other");
    assert!(matches!(
        WalkedFolder::open(&places.repo()),
        Err(WalkRefusal::Missing)
    ));
    std::fs::remove_dir_all(places.base.join("renamed")).unwrap();
}

/// As on a share whose upper folder only some may open. Windows itself then refuses the links between.
#[test]
fn a_folder_that_may_be_passed_and_not_opened_hides_no_link() {
    const SYNCHRONIZE_DENIED: &str = "*S-1-1-0:(S)";
    struct Opened(PathBuf);
    impl Drop for Opened {
        fn drop(&mut self) {
            let everyone = ["/remove:d", "*S-1-1-0"];
            let _ = Command::new("icacls").arg(&self.0).args(everyone).output();
        }
    }
    let places = Places::new();
    places.put("closed/team/a.ts", "own");
    let closed = places.repo().join("closed");
    junction(&closed.join("out"), &places.outside());
    std::fs::create_dir(places.outside().join("team")).unwrap();
    run(
        "icacls",
        &[
            closed.as_os_str(),
            OsStr::new("/deny"),
            OsStr::new(SYNCHRONIZE_DENIED),
        ],
    );
    let _opened = Opened(closed.clone());
    let above = open_from_the_drive(&places.repo()).unwrap();
    assert!(
        matches!(
            open_name(&above, OsStr::new("closed"), FILE_READ_ATTRIBUTES),
            Err(WalkRefusal::Io(_))
        ),
        "the folder above is not closed"
    );
    let team = WalkedFolder::open(&closed.join("team")).unwrap();
    assert_eq!(read(&team, "a.ts").unwrap(), "own");
    for led_out in ["out", "out/team"] {
        let refused = WalkedFolder::open(&closed.join(led_out.replace('/', "\\")));
        assert!(matches!(refused, Err(WalkRefusal::Link)), "{led_out}");
    }
}

/// Reached here through the loopback administrative share.
#[test]
fn a_folder_on_a_share_is_read_and_its_links_are_refused() {
    let places = Places::new();
    places.put("src/a.ts", "own");
    junction(&places.repo().join("out"), &places.outside());
    let local = places.repo();
    let text = local.to_string_lossy();
    let (drive, rest) = text.split_once(":\\").expect("a drive-letter path");
    let shared = PathBuf::from(format!("\\\\localhost\\{drive}$\\{rest}"));
    assert!(shared.is_dir(), "the share {shared:?} is not reachable");
    for spelled in [shared.clone(), crate::real_path(&shared).unwrap()] {
        let folder = WalkedFolder::open(&spelled).unwrap();
        assert_eq!(read(&folder, "src/a.ts").unwrap(), "own");
        assert!(matches!(
            read(&folder, "out/leak.ts"),
            Err(WalkRefusal::Link)
        ));
        assert_eq!(names_of(&folder, "").len(), 2);
    }
}

/// A disk shown in a folder is reached by a junction Windows made, which is no link to elsewhere.
#[test]
fn a_disk_mounted_in_a_folder_is_passed_and_a_junction_to_a_folder_is_not() {
    struct Unmounted(PathBuf);
    impl Drop for Unmounted {
        fn drop(&mut self) {
            let _ = Command::new("mountvol").arg(&self.0).arg("/D").output();
        }
    }
    let places = Places::new();
    let Some(Component::Prefix(drive)) = places.base.components().next() else {
        panic!("a path without a drive");
    };
    let root = format!("{}\\", drive.as_os_str().to_string_lossy());
    let told = Command::new("mountvol")
        .args([&root, "/L"])
        .output()
        .unwrap();
    let volume = String::from_utf8_lossy(&told.stdout).trim().to_string();
    let mounted = places.base.join("mounted");
    std::fs::create_dir(&mounted).unwrap();
    run("mountvol", &[mounted.as_os_str(), OsStr::new(&volume)]);
    let mounted = Unmounted(mounted);
    let below = places.base.strip_prefix(&root).unwrap();
    let found = open_from_the_drive(&mounted.0.join(below).join("outside")).unwrap();
    assert_eq!(kind_of(&found).unwrap(), NameKind::Folder);
    junction(&places.base.join("linked"), &places.base);
    assert!(matches!(
        open_from_the_drive(&places.base.join("linked/outside")),
        Err(WalkRefusal::Link)
    ));
}

#[test]
fn a_tag_tells_a_link_from_a_file_of_a_cloud_client() {
    const SPECIAL: u32 = FILE_ATTRIBUTE_REPARSE_POINT;
    const RECALL: u32 = 0x0040_0000;
    for (attributes, tag, kind) in [
        (0, 0, NameKind::File),
        (FILE_ATTRIBUTE_DIRECTORY, 0, NameKind::Folder),
        (SPECIAL, 0xA000_000C, NameKind::Link),
        (
            SPECIAL | FILE_ATTRIBUTE_DIRECTORY,
            0xA000_0003,
            NameKind::Link,
        ),
        // A link of WSL.
        (SPECIAL, 0xA000_001D, NameKind::Link),
        // Kept by a cloud client, and on this disk.
        (SPECIAL, 0x9000_001A, NameKind::File),
        (SPECIAL, 0x8000_0021, NameKind::File),
        (
            SPECIAL | FILE_ATTRIBUTE_DIRECTORY,
            0x9000_701A,
            NameKind::Folder,
        ),
        // Only in the cloud, also where Windows hides the mark from the program.
        (SPECIAL | RECALL, 0x9000_701A, NameKind::Cloud),
        (SPECIAL | RECALL, 0x8000_0021, NameKind::Cloud),
        (RECALL, 0, NameKind::Cloud),
        (RECALL | FILE_ATTRIBUTE_DIRECTORY, 0, NameKind::CloudFolder),
        (SPECIAL | RECALL, 0xA000_000C, NameKind::Link),
        // A socket, a pipe of WSL, and a tag nobody could read.
        (SPECIAL, 0x8000_0023, NameKind::Other),
        (SPECIAL, 0x8000_0024, NameKind::Other),
        (SPECIAL, 0, NameKind::Other),
    ] {
        assert_eq!(kind_by(attributes, tag), kind, "{tag:x}");
    }
}

/// What the walk costs beside an open of the whole path, which trusts every folder on the way and asks only
/// afterwards where the file is. The bound is loose, as other work on the machine counts in both.
#[test]
fn a_read_name_by_name_costs_no_multiple_of_a_read_by_the_whole_path() {
    const ROUNDS: usize = 20;
    let places = Places::new();
    let files: Vec<String> = (0..300)
        .map(|number| format!(".claude/skills/skill-{number:03}/SKILL.md"))
        .collect();
    for file in &files {
        places.put(file, &"a line of a skill\n".repeat(100));
    }
    let folder = places.open();
    let median_of = |read_all: &dyn Fn() -> usize| {
        let mut times = Vec::new();
        for _ in 0..ROUNDS {
            let began = std::time::Instant::now();
            assert_eq!(read_all(), files.len() * 1_800);
            times.push(began.elapsed());
        }
        times.sort();
        times[ROUNDS / 2]
    };
    let walked = median_of(&|| {
        let texts = files.iter().map(|file| read(&folder, file).unwrap().len());
        texts.sum()
    });
    let at_once = median_of(&|| {
        let read = |file: &String| {
            let path = verbatim_path(&places.repo().join(file)).into_owned();
            let mut opened = std::fs::OpenOptions::new()
                .read(true)
                .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
                .open(path)
                .unwrap();
            assert!(plain_path(&path_of(&opened).unwrap()).starts_with(places.repo()));
            let mut text = String::new();
            opened.read_to_string(&mut text).unwrap()
        };
        files.iter().map(read).sum()
    });
    eprintln!("300 files by the walk {walked:?}, by the whole path {at_once:?}");
    assert!(
        walked <= at_once * 4 + std::time::Duration::from_millis(100),
        "by the walk {walked:?}, by the whole path {at_once:?}"
    );
}

/// A driver that lies of a length, or puts an entry where none was expected, gets an error and no memory of ours.
#[test]
fn an_entry_that_does_not_lie_in_the_listing_is_none() {
    let mut listing = vec![0u8; 200];
    let name_at = offset_of!(FILE_FULL_DIR_INFO, FileName);
    let length_at = offset_of!(FILE_FULL_DIR_INFO, FileNameLength);
    let begins = 4;
    listing[begins + length_at] = 4;
    listing[begins + name_at] = b'a';
    listing[begins + name_at + 2] = b'b';
    let entry = entry_at(&listing, begins).unwrap();
    assert_eq!((entry.name, entry.next), (OsString::from("ab"), 0));
    for length in [200u32, u32::MAX] {
        listing[begins + length_at..][..4].copy_from_slice(&length.to_ne_bytes());
        assert!(entry_at(&listing, begins).is_none(), "{length}");
    }
    assert!(entry_at(&listing, 190).is_none());
    assert!(entry_at(&listing, usize::MAX).is_none());
}
