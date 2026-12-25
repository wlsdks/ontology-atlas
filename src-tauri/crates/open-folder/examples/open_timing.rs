//! What opening a folder costs, and what one saved file sends: read, parse and graph with the file
//! cache warm, the bytes of every message, and the memory the folder keeps. Run it on a copy: it
//! edits a note, adds one and takes both back.
//!   node scripts/perf/gen-scale-vault.mjs <folder> 50000 key
//!   cargo run --release -p open-folder --example open_timing -- <folder>
#![allow(
    clippy::disallowed_methods,
    reason = "it makes the edits a person's editor would"
)]

use std::alloc::{GlobalAlloc, Layout, System};
use std::error::Error;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use confined_files::VaultRoot;
use open_folder::{Cancellation, FolderMessage, OpenFolder, PathBatch};

const RUNS: usize = 7;
/// The app's folder pool (`vault-screens/src/open_vault/pool.rs`).
const READ_THREADS: usize = 3;
/// Rows carry a file's time in whole milliseconds.
const SAVE_APART: Duration = Duration::from_millis(2);

const ADDED_NOTE: &str = "---\nkind: capability\ntitle: One more note\n---\n\nA note.\n";

struct Counting;

static LIVE: AtomicUsize = AtomicUsize::new(0);
static PEAK: AtomicUsize = AtomicUsize::new(0);

// SAFETY: every call is passed to `System` unchanged; the counts are atomics, which allocate
// nothing.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let live = LIVE.fetch_add(layout.size(), Ordering::Relaxed) + layout.size();
        PEAK.fetch_max(live, Ordering::Relaxed);
        // SAFETY: the caller's contract for `alloc` is `System.alloc`'s.
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        LIVE.fetch_sub(layout.size(), Ordering::Relaxed);
        // SAFETY: `pointer` came from `System.alloc` with this `layout`.
        unsafe { System.dealloc(pointer, layout) }
    }
}

#[global_allocator]
static COUNTING: Counting = Counting;

/// The bytes of each message as the WebView receives it, and of the largest.
#[derive(Default)]
struct Sent {
    messages: usize,
    bytes: usize,
    largest: usize,
    failed: Option<String>,
}

impl Sent {
    fn add(&mut self, message: &FolderMessage) {
        match serde_json::to_vec(message) {
            Ok(text) => {
                self.messages += 1;
                self.bytes += text.len();
                self.largest = self.largest.max(text.len());
            }
            Err(error) => self.failed = Some(error.to_string()),
        }
    }
}

fn median(mut times: Vec<Duration>) -> f64 {
    times.sort();
    times
        .get(times.len() / 2)
        .map_or(0.0, |time| time.as_secs_f64() * 1000.0)
}

fn open(
    root: &Path,
    mut each: impl FnMut(&FolderMessage) + Send,
) -> Result<OpenFolder, Box<dyn Error>> {
    let mut folder = OpenFolder::new(VaultRoot::open(root)?, 1);
    folder.open(&Cancellation::default(), &mut |message: FolderMessage| {
        each(&message);
    });
    Ok(folder)
}

#[allow(clippy::cast_precision_loss, reason = "a count shown to a person")]
fn megabytes(bytes: usize) -> f64 {
    bytes as f64 / 1e6
}

fn main() -> Result<(), Box<dyn Error + Send + Sync>> {
    let root: PathBuf = std::env::args_os()
        .nth(1)
        .ok_or("name the folder to open")?
        .into();
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(READ_THREADS)
        .build()?;
    pool.install(|| measure(&root).map_err(|error| error.to_string().into()))
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn measure(root: &Path) -> Result<(), Box<dyn Error>> {
    // The first fills the file cache.
    drop(open(root, |_| {})?);
    let mut times = Vec::new();
    for _ in 0..RUNS {
        let started = Instant::now();
        let folder = open(root, |_| {})?;
        times.push(started.elapsed());
        drop(folder);
    }
    println!(
        "open: {:.0} ms (median of {RUNS}, {READ_THREADS} threads)",
        median(times)
    );

    let held_before = LIVE.load(Ordering::Relaxed);
    PEAK.store(held_before, Ordering::Relaxed);
    let mut folder = open(root, |_| {})?;
    println!(
        "memory: {:.1} MB held, {:.1} MB at the peak of the open",
        megabytes(LIVE.load(Ordering::Relaxed) - held_before),
        megabytes(PEAK.load(Ordering::Relaxed) - held_before),
    );
    let mut sent = Sent::default();
    let started = Instant::now();
    drop(open(root, |message| sent.add(message))?);
    println!(
        "open stream: {} messages, {:.2} MB, the largest {:.2} MB; {:.0} ms with the JSON written",
        sent.messages,
        megabytes(sent.bytes),
        megabytes(sent.largest),
        started.elapsed().as_secs_f64() * 1000.0
    );

    let note = first_note(&root.join("capabilities"))?;
    let path = note.strip_prefix(root)?.to_str().ok_or("a note's path")?;
    let written = fs::read_to_string(&note)?;
    let (head, body) = written
        .split_once("\n---\n")
        .ok_or("a note with frontmatter")?;
    let added = "capabilities/one-more-note.md";
    let retitled = head
        .lines()
        .map(|line| {
            if line.starts_with("title:") {
                "title: \"Another name\""
            } else {
                line
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let steps: [(&str, &str, Option<String>); 5] = [
        (
            "body edit",
            path,
            Some(format!("{written}\n\nOne more line.\n")),
        ),
        ("title edit", path, Some(format!("{retitled}\n---\n{body}"))),
        (
            "link edit",
            path,
            Some(format!(
                "{head}\nrelates: [domains/one-more]\n---\n{body}\n[[one-more-note]]\n"
            )),
        ),
        ("added note", added, Some(ADDED_NOTE.into())),
        ("deleted note", added, None),
    ];
    let mut change = |path: &str, sent: &mut Sent| {
        let batch = PathBatch {
            paths: vec![path.into()],
            rescan: false,
            ..PathBatch::default()
        };
        folder.apply(
            &batch,
            &Cancellation::default(),
            &mut |message: FolderMessage| sent.add(&message),
        );
    };
    for (name, path, text) in steps {
        if text.is_none() {
            fs::write(root.join(path), ADDED_NOTE)?;
            change(path, &mut Sent::default());
        }
        let mut times = Vec::new();
        let mut sent = Sent::default();
        for _ in 0..RUNS {
            // A save a millisecond after the last has its time, as a person's would.
            std::thread::sleep(SAVE_APART);
            match &text {
                Some(text) => fs::write(root.join(path), text)?,
                None => fs::remove_file(root.join(path))?,
            }
            sent = Sent::default();
            let started = Instant::now();
            change(path, &mut sent);
            times.push(started.elapsed());
            // Back to the state before the step, untold.
            std::thread::sleep(SAVE_APART);
            match (&text, name) {
                (_, "added note") => fs::remove_file(root.join(path))?,
                (None, _) => fs::write(root.join(path), ADDED_NOTE)?,
                _ => fs::write(root.join(path), &written)?,
            }
            change(path, &mut Sent::default());
        }
        println!(
            "{name}: {} message, {} bytes, {:.2} ms",
            sent.messages,
            sent.bytes,
            median(times)
        );
    }
    fs::remove_file(root.join(added))?;
    Ok(())
}

fn first_note(folder: &Path) -> Result<PathBuf, Box<dyn Error>> {
    let mut notes: Vec<PathBuf> = fs::read_dir(folder)?
        .filter_map(|entry| Some(entry.ok()?.path()))
        .filter(|path| path.extension().is_some_and(|extension| extension == "md"))
        .collect();
    notes.sort();
    Ok(notes
        .into_iter()
        .next()
        .ok_or("a note under capabilities/")?)
}
