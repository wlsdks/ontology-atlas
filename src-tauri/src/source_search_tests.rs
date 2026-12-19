use std::cell::{Cell, RefCell};
use std::fs::{self, File};
use std::sync::mpsc::channel;

use base64::prelude::{BASE64_STANDARD, Engine};
use confined_files::SETTLE_NANOSECONDS;
use serde_json::{Value, json};

use super::*;
use crate::test_folder::TestFolder;
use crate::vault::grants::EnforcedScope;

const MAIN: &str = "main";

/// A granted vault with `sources/`, `outside.txt` beside it, and the searches of the app's windows.
struct Library {
    folder: TestFolder,
    searches: SourceSearches,
    number: AtomicU64,
    /// How long after the files were written the searches ask.
    later_ns: Cell<i128>,
    _scope: EnforcedScope,
}

impl Library {
    fn new(sources: &[(&str, &str)]) -> Self {
        let folder = TestFolder::canonical("source-search");
        let vault = folder.join("vault");
        fs::create_dir_all(vault.join("sources")).unwrap();
        fs::write(folder.join("outside.txt"), "Fees outside the vault\n").unwrap();
        let library = Self {
            _scope: EnforcedScope::granting(std::slice::from_ref(&vault)),
            folder,
            searches: SourceSearches::default(),
            number: AtomicU64::new(0),
            later_ns: Cell::new(0),
        };
        for (name, text) in sources {
            library.write(name, text.as_bytes());
        }
        library
    }

    fn root(&self) -> String {
        self.folder.join("vault").to_string_lossy().to_string()
    }

    fn path(&self, relative: &str) -> PathBuf {
        self.folder.join("vault").join(relative)
    }

    fn write(&self, relative: &str, bytes: &[u8]) {
        fs::write(self.path(relative), bytes).unwrap();
    }

    fn request(&self, needle: &str, paths: &[&str]) -> SourceSearchRequest {
        SourceSearchRequest {
            root_path: self.root(),
            needle: needle.to_string(),
            paths: paths.iter().map(|path| (*path).to_string()).collect(),
        }
    }

    fn next_number(&self) -> u64 {
        self.number.fetch_add(1, Ordering::SeqCst) + 1
    }

    fn ask(&self, request: &SourceSearchRequest) -> Result<SourceSearchReply, String> {
        let turn = self.searches.begin(MAIN, self.next_number())?;
        search(&turn, request, self.now(), &|_| {})
    }

    fn now(&self) -> i128 {
        now_nanoseconds() + self.later_ns.get()
    }

    /// Asks from now on as if the files had been written long enough ago for their text to be kept.
    fn settle(&self) {
        self.later_ns.set(SETTLE_NANOSECONDS);
    }

    /// Each file that answered, with its first passage's address and how many hold the needle.
    fn hits(&self, needle: &str, paths: &[&str]) -> Vec<(String, String, usize)> {
        self.ask(&self.request(needle, paths))
            .unwrap()
            .hits
            .into_iter()
            .map(|hit| (paths[hit.file].to_string(), hit.unit.anchor, hit.matches))
            .collect()
    }

    fn kept(&self) -> Arc<KeptSources> {
        Arc::clone(&lock(&self.searches.window(MAIN).kept))
    }

    /// The paths whose text is kept now.
    fn kept_paths(&self) -> Vec<String> {
        let kept = self.kept();
        let mut paths: Vec<String> = lock(&kept.files)
            .iter()
            .filter(|(_, place)| lock(place).is_some())
            .map(|(path, _)| path.clone())
            .collect();
        paths.sort();
        paths
    }
}

fn hit(path: &str, anchor: &str, matches: usize) -> (String, String, usize) {
    (path.to_string(), anchor.to_string(), matches)
}

/// `tests/fixtures/source-search-golden.json`: what the screen's own matcher answered, recorded
/// before it moved here, for the same bytes and the same typed queries.
#[test]
fn source_search_answers_as_the_screen_did_before_it_moved_here() {
    let golden: Value = serde_json::from_str(include_str!(
        "../../tests/fixtures/source-search-golden.json"
    ))
    .unwrap();
    let library = Library::new(&[]);
    let mut paths = Vec::new();
    for file in golden["files"].as_array().unwrap() {
        let path = file["path"].as_str().unwrap();
        match file["base64"].as_str() {
            Some(bytes) => library.write(path, &BASE64_STANDARD.decode(bytes).unwrap()),
            None => File::create(library.path(path))
                .unwrap()
                .set_len(file["bytes"].as_u64().unwrap())
                .unwrap(),
        }
        // The vault index searches a `.md` file; the screen never asks for one here.
        if !path.ends_with(".md") {
            paths.push(path);
        }
    }
    // The order the screen plans in, so the file over the limit and the one after it come last.
    paths.sort_by_key(|path| {
        let read = golden["read"].as_array().unwrap();
        (!read.contains(&json!(path)), *path)
    });
    let queries = golden["queries"].as_array().unwrap();
    assert!(queries.len() > 40);
    for query in queries {
        let reply = library
            .ask(&library.request(query["needle"].as_str().unwrap(), &paths))
            .unwrap();
        assert!(reply.capped, "the file over the limit was read");
        assert!(reply.hits.is_sorted_by_key(|hit| hit.file), "out of order");
        let mut passages = 0;
        let mut answered: Vec<Value> = reply
            .hits
            .into_iter()
            .map(|hit| {
                passages += hit.matches;
                json!({
                    "path": paths[hit.file],
                    "anchor": hit.unit.anchor,
                    "text": hit.unit.text,
                    "matches": hit.matches,
                })
            })
            .collect();
        let mut recorded: Vec<Value> = query["hits"]
            .as_array()
            .unwrap()
            .iter()
            .map(|hit| {
                json!({
                    "path": hit["path"],
                    "anchor": hit["anchor"],
                    "text": hit["text"],
                    "matches": hit["matches"],
                })
            })
            .collect();
        for hits in [&mut answered, &mut recorded] {
            hits.sort_by_key(|hit| hit["path"].as_str().unwrap().to_string());
        }
        assert_eq!(answered, recorded, "{}", query["typed"]);
        assert_eq!(json!(passages), query["passageCount"], "{}", query["typed"]);
    }
}

#[test]
fn source_search_reply_is_in_the_shape_the_screen_reads() {
    let library = Library::new(&[
        ("sources/a.txt", "None\n"),
        ("sources/b.txt", "One FEE\nfee\n"),
    ]);
    let reply = library
        .ask(&library.request("fee", &["sources/a.txt", "sources/b.txt"]))
        .unwrap();
    assert_eq!(
        serde_json::to_value(reply).unwrap(),
        json!({
            "hits": [{
                "file": 1,
                "matches": 2,
                "unit": { "anchor": "l1", "text": "One FEE", "kind": "line" },
            }],
            "capped": false,
            "unread": [],
        })
    );
}

#[test]
fn source_search_names_the_files_it_could_not_read_and_not_those_without_the_words() {
    let library = Library::new(&[
        ("sources/a.txt", "None\n"),
        ("sources/torn.docx", "not a document"),
        ("sources/scan.pdf", "not read here"),
        ("sources/b.txt", "One fee\n"),
    ]);
    let paths = [
        "sources/a.txt",
        "sources/torn.docx",
        "sources/scan.pdf",
        "sources/gone.txt",
        "sources/b.txt",
    ];
    let ask = || library.ask(&library.request("fee", &paths)).unwrap();
    for _ in 0..2 {
        let reply = ask();
        assert_eq!(reply.unread, [1, 2, 3]);
        assert_eq!(reply.hits.len(), 1);
        // The second time from what the first one kept.
        library.settle();
    }
    library.write("sources/torn.docx", b"");
    library.write("sources/gone.txt", b"fee\n");
    assert!(!ask().unread.contains(&3));
}

#[test]
fn source_search_outside_the_granted_vault_finds_nothing_and_is_refused() {
    let library = Library::new(&[("sources/a.txt", "Fees\n")]);
    let absolute = library
        .folder
        .join("outside.txt")
        .to_string_lossy()
        .to_string();
    let inside = library.path("sources/a.txt").to_string_lossy().to_string();
    let escapes = [
        "../outside.txt",
        "sources/../../outside.txt",
        absolute.as_str(),
        inside.as_str(),
    ];
    let root = library.root();
    let folder = SourceFolder::open(&root).unwrap();
    for escape in escapes {
        for refused in [
            folder.stamp(escape).map(|_| ()),
            folder.snapshot(escape).map(|_| ()),
        ] {
            let refused = refused.unwrap_err();
            assert!(refused.contains("stay inside"), "{escape}: {refused}");
        }
        assert_eq!(
            library.hits("fees", &[escape, "sources/a.txt"]),
            [hit("sources/a.txt", "l1", 1)]
        );
    }
}

#[test]
fn source_search_of_an_ungranted_folder_is_refused() {
    let library = Library::new(&[]);
    let request = SourceSearchRequest {
        root_path: library.folder.to_string_lossy().to_string(),
        ..library.request("fees", &["outside.txt"])
    };
    assert_eq!(library.ask(&request).unwrap_err(), "vault-root-not-granted");
    assert!(library.kept_paths().is_empty());
}

#[cfg(unix)]
#[test]
fn source_search_behind_a_link_that_leaves_the_vault_finds_nothing() {
    use std::os::unix::fs::symlink;
    let library = Library::new(&[("sources/a.txt", "Fees\n")]);
    symlink(
        library.folder.join("outside.txt"),
        library.path("sources/file.txt"),
    )
    .unwrap();
    symlink(&*library.folder, library.path("sources/folder")).unwrap();
    symlink(
        library.path("sources/a.txt"),
        library.path("sources/within.txt"),
    )
    .unwrap();
    let root = library.root();
    let folder = SourceFolder::open(&root).unwrap();
    let escapes = ["sources/file.txt", "sources/folder/outside.txt"];
    for escape in escapes {
        let refused = folder.snapshot(escape).unwrap_err();
        assert!(refused.contains("stay inside"), "{escape}: {refused}");
    }
    // A link that stays inside is searched, as it is read.
    assert_eq!(
        library.hits("fees", &[escapes[0], escapes[1], "sources/within.txt"]),
        [hit("sources/within.txt", "l1", 1)]
    );

    // A kept file swapped for a link out of the vault is not answered from what was kept.
    library.settle();
    assert_eq!(library.hits("fees", &["sources/a.txt"]).len(), 1);
    assert_eq!(library.kept_paths(), ["sources/a.txt"]);
    fs::remove_file(library.path("sources/a.txt")).unwrap();
    symlink(
        library.folder.join("outside.txt"),
        library.path("sources/a.txt"),
    )
    .unwrap();
    assert!(library.hits("fees", &["sources/a.txt"]).is_empty());
}

#[test]
fn source_search_refuses_a_file_over_the_limit_and_leaves_out_the_files_after_it() {
    let library = Library::new(&[
        ("sources/a.txt", "Fees\n"),
        ("sources/b.txt", ""),
        ("sources/c.txt", "Fees\n"),
    ]);
    let paths = ["sources/a.txt", "sources/b.txt", "sources/c.txt"];
    // Sparse: over the limit only its size is asked for.
    let file = File::options()
        .write(true)
        .open(library.path("sources/b.txt"))
        .unwrap();
    for (size, capped, found) in [
        (MAX_BYTES - 10, false, 2),
        (MAX_BYTES - 4, true, 1),
        (raw_source_text::SOURCE_MAX_BYTES + 1, true, 1),
    ] {
        file.set_len(size).unwrap();
        let reply = library.ask(&library.request("fees", &paths)).unwrap();
        assert_eq!((reply.capped, reply.hits.len()), (capped, found), "{size}");
    }
    let root = library.root();
    let refused = SourceFolder::open(&root)
        .unwrap()
        .snapshot("sources/b.txt")
        .unwrap_err();
    assert_eq!(refused, "source-file-too-large: 104857601 > 104857600");

    let too_many = vec!["sources/a.txt"; MAX_FILES + 1];
    assert_eq!(
        library
            .ask(&library.request("fees", &too_many))
            .unwrap_err(),
        "source-search-too-many-files"
    );
}

#[test]
fn source_search_leaves_out_a_file_with_too_much_text_and_says_so_without_reading_it_again() {
    let lines = "a\n".repeat(raw_source_text::WHOLE_READ_MAX_UNITS + 1);
    let library = Library::new(&[("sources/a.txt", &lines), ("sources/b.txt", "a fee\n")]);
    library.settle();
    let paths = ["sources/a.txt", "sources/b.txt"];
    for typed in ["a", "a f"] {
        let reply = library.ask(&library.request(typed, &paths)).unwrap();
        // The files after it are searched.
        let found: Vec<usize> = reply.hits.iter().map(|hit| hit.file).collect();
        assert_eq!((reply.capped, found), (true, vec![1]));
        // Known without its text, so the next keystroke does not read it.
        assert_eq!(library.kept_paths(), paths);
    }
    let reply = library.ask(&library.request("a", &paths[1..])).unwrap();
    assert!(!reply.capped);
}

#[test]
fn source_search_sends_only_the_part_of_a_long_line_around_the_words() {
    let line = format!("{}Fee{}", "x ".repeat(600_000), "정 ".repeat(300_000));
    let library = Library::new(&[("sources/a.json", &line)]);
    let reply = library
        .ask(&library.request("fee", &["sources/a.json"]))
        .unwrap();
    let unit = &reply.hits[0].unit;
    assert_eq!((unit.anchor.as_str(), reply.hits[0].matches), ("l1", 1));
    assert!(unit.text.contains("x Fee정 "));
    assert!(serde_json::to_vec(&reply).unwrap().len() < raw_source_text::EXCERPT_MAX_BYTES + 200);
}

#[test]
fn source_search_keeps_a_settled_file_and_never_answers_from_a_version_that_changed() {
    let library = Library::new(&[("sources/a.txt", "fee one\n"), ("sources/b.txt", "fee\n")]);
    let paths = ["sources/a.txt", "sources/b.txt"];
    // Written a moment ago: searched, and not trusted to be the same file at the next keystroke.
    assert_eq!(library.hits("fee", &paths).len(), 2);
    assert!(library.kept_paths().is_empty());

    library.settle();
    assert_eq!(library.hits("fee", &paths).len(), 2);
    assert_eq!(library.kept_paths(), paths);
    let kept = library.kept();
    let place = |path: &str| Arc::clone(&lock(&kept.files)[path]);
    let held = place("sources/b.txt");
    // Locked, so an answer that read the file again could not come back.
    let reading = lock(&held);
    assert!(
        kept.find(
            &PlannedFile {
                file: 1,
                path: "sources/b.txt",
                stamp: reading.as_ref().unwrap().stamp,
            },
            &UnitNeedle::new("fee"),
        )
        .is_none(),
        "a file being read is left to the readers"
    );
    drop(reading);
    drop(held);

    // `settle` only moves the test's clock, so the file is still younger than one tick of the
    // Windows clock, in which a rewrite keeps the change time the stamp compares.
    std::thread::sleep(std::time::Duration::from_millis(50));
    // The same length, and its old modification time put back.
    let file = File::options()
        .write(true)
        .open(library.path("sources/a.txt"))
        .unwrap();
    let modified = file.metadata().unwrap().modified().unwrap();
    library.write("sources/a.txt", b"new text");
    file.set_modified(modified).unwrap();
    assert_eq!(library.hits("fee", &paths), [hit("sources/b.txt", "l1", 1)]);
    assert_eq!(library.hits("new", &paths), [hit("sources/a.txt", "l1", 1)]);

    // A file that is gone, and one the screen no longer lists.
    fs::remove_file(library.path("sources/a.txt")).unwrap();
    assert_eq!(library.hits("fee", &paths), [hit("sources/b.txt", "l1", 1)]);
    assert_eq!(library.kept_paths(), ["sources/b.txt"]);
    library.hits("fee", &["sources/a.txt"]);
    assert!(library.kept_paths().is_empty());
    assert_eq!(kept.bytes.load(Ordering::SeqCst), 0);
}

#[test]
fn source_search_drops_its_text_when_it_closes_or_the_folder_changes() {
    let library = Library::new(&[("sources/a.txt", "Fees\n")]);
    fs::create_dir_all(library.path("other/sources")).unwrap();
    library.write("other/sources/a.txt", b"Other fees\n");
    library.settle();
    let paths = ["sources/a.txt"];

    library.hits("fee", &paths);
    assert_eq!(library.kept_paths(), paths);
    // A close that a newer search overtook is not that search's close.
    library.searches.close(MAIN, 0);
    assert_eq!(library.kept_paths(), paths);
    let text = Arc::downgrade(&library.kept());
    library.searches.close(MAIN, library.next_number());
    assert!(library.kept_paths().is_empty());
    assert!(text.upgrade().is_none(), "something still holds the text");

    library.hits("fee", &paths);
    let first = Arc::downgrade(&library.kept());
    let other = SourceSearchRequest {
        root_path: library.path("other").to_string_lossy().to_string(),
        ..library.request("fee", &paths)
    };
    let reply = library.ask(&other).unwrap();
    assert_eq!(reply.hits[0].unit.text, "Other fees");
    assert!(first.upgrade().is_none(), "the first folder's text is kept");

    let second = Arc::downgrade(&library.kept());
    library.searches.forget_window(MAIN);
    assert!(second.upgrade().is_none(), "the window's text outlived it");
}

#[test]
fn source_search_keeps_no_more_text_than_its_bound() {
    let taken = Arc::new(AtomicUsize::new(0));
    let most = KeptRoom::take(&taken, KEPT_MAX_BYTES - 10).unwrap();
    assert!(KeptRoom::take(&taken, 11).is_none());
    let rest = KeptRoom::take(&taken, 10).unwrap();
    assert!(KeptRoom::take(&taken, 1).is_none());
    drop(most);
    assert_eq!(taken.load(Ordering::SeqCst), 10);
    drop(rest);

    // A file whose text does not fit is still answered, from the file.
    let library = Library::new(&[("sources/a.txt", "Fees\n")]);
    library.settle();
    library.hits("fee", &["sources/b.txt"]);
    let full = KeptRoom::take(&library.kept().bytes, KEPT_MAX_BYTES).unwrap();
    for _ in 0..2 {
        assert_eq!(
            library.hits("fee", &["sources/a.txt"]),
            [hit("sources/a.txt", "l1", 1)]
        );
        assert!(library.kept_paths().is_empty());
    }
    drop(full);
    library.hits("fee", &["sources/a.txt"]);
    assert_eq!(library.kept_paths(), ["sources/a.txt"]);
}

#[test]
fn source_search_ends_when_a_newer_one_asks_and_the_newer_one_waits_for_the_read_in_hand() {
    let library = Library::new(&[("sources/a.txt", "Fees\n"), ("sources/b.txt", "Fees\n")]);
    library.settle();
    let paths = ["sources/a.txt", "sources/b.txt"];
    let older = library.request("f", &paths);
    let newer = library.request("fe", &paths);
    let older_turn = library.searches.begin(MAIN, 1).unwrap();
    let newer_turn = library.searches.begin(MAIN, 2).unwrap();
    assert_eq!(
        search(&older_turn, &older, library.now(), &|_| {}).unwrap_err(),
        "cancelled"
    );
    // One that arrives late is refused before it starts.
    assert_eq!(
        library.searches.begin(MAIN, 1).err().as_deref(),
        Some("cancelled")
    );

    // `a.txt` is in an older search's hands; the newer one tells of `b.txt` and waits.
    let root = library.root();
    let kept = newer_turn
        .kept_of(SourceFolder::open(&root).unwrap().path())
        .unwrap();
    let place = kept.place("sources/a.txt");
    let reading = RefCell::new(Some(lock(&place)));
    let (tell, told) = channel();
    let reply = search(&newer_turn, &newer, library.now(), &|landed| {
        reading.borrow_mut().take();
        tell.send(landed.read).unwrap();
    })
    .unwrap();
    assert_eq!(told.recv().unwrap(), [1]);
    assert_eq!(reply.hits.len(), 2);
}

#[test]
fn source_search_outdated_while_it_waits_for_a_file_does_not_read_it() {
    let library = Library::new(&[("sources/a.txt", "Fees\n")]);
    library.settle();
    let path = "sources/a.txt";
    let turn = library.searches.begin(MAIN, 1).unwrap();
    let root = library.root();
    let folder = SourceFolder::open(&root).unwrap();
    let stamp = folder.stamp(path).unwrap();
    let kept = turn.kept_of(folder.path()).unwrap();
    let now = library.now();
    let place = kept.place(path);
    let reading = lock(&place);
    let unawaited = Arc::strong_count(&place);
    std::thread::scope(|scope| {
        let waiting = scope.spawn(|| {
            let planned = PlannedFile {
                file: 0,
                path,
                stamp,
            };
            kept.read(&turn, &folder, &planned, &UnitNeedle::new("fee"), now)
        });
        // It holds the file's place once it is about to wait for it.
        while Arc::strong_count(&place) == unawaited {
            std::thread::yield_now();
        }
        library.searches.begin(MAIN, 2).unwrap();
        drop(reading);
        assert_eq!(waiting.join().unwrap(), None, "it read the file");
    });
    assert!(library.kept_paths().is_empty());
}

/// What one keystroke costs, for `pnpm benchmark:source-search`: searches the folder in
/// `ATLAS_SOURCE_SEARCH_FOLDER` and prints one JSON line a query. `reply` and `progress` are the
/// bytes a screen is sent.
#[test]
#[ignore = "measures a generated folder; pnpm benchmark:source-search"]
fn source_search_measured_over_a_folder() {
    let root = std::env::var("ATLAS_SOURCE_SEARCH_FOLDER").expect("a folder to search");
    let needles: Vec<String> =
        serde_json::from_str(&std::env::var("ATLAS_SOURCE_SEARCH_NEEDLES").unwrap()).unwrap();
    let mut paths: Vec<String> = fs::read_dir(Path::new(&root).join("sources"))
        .unwrap()
        .map(|entry| format!("sources/{}", entry.unwrap().file_name().display()))
        .collect();
    paths.sort();
    let searches = SourceSearches::default();
    let mut number = 0;
    for (at, needle) in needles.iter().enumerate() {
        let mut milliseconds = Vec::new();
        let mut line = Value::Null;
        // The first query reads the files, so it is timed once; the others find them kept.
        for _ in 0..if at == 0 { 1 } else { 9 } {
            number += 1;
            let request = SourceSearchRequest {
                root_path: root.clone(),
                needle: needle.clone(),
                paths: paths.clone(),
            };
            let progress = AtomicUsize::new(0);
            let started = Instant::now();
            let turn = searches.begin(MAIN, number).unwrap();
            let reply = search(&turn, &request, now_nanoseconds(), &|landed| {
                progress.fetch_add(serde_json::to_vec(&landed).unwrap().len(), Ordering::SeqCst);
            })
            .unwrap();
            let sent = serde_json::to_vec(&reply).unwrap().len();
            milliseconds.push(started.elapsed().as_secs_f64() * 1000.0);
            assert!(!reply.capped);
            line = json!({
                "needle": needle,
                "files": reply.hits.len(),
                "passages": reply.hits.iter().map(|hit| hit.matches).sum::<usize>(),
                "replyBytes": sent,
                "progressBytes": progress.load(Ordering::SeqCst),
            });
        }
        milliseconds.sort_by(f64::total_cmp);
        line["ms"] = json!(milliseconds[milliseconds.len() / 2]);
        line["keptBytes"] = json!(
            lock(&searches.window(MAIN).kept)
                .bytes
                .load(Ordering::SeqCst)
        );
        println!("{line}");
    }
}
