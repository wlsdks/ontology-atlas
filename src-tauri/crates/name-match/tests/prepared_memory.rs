//! What one snapshot body may take once decoded and prepared: a fixed multiple of its bytes,
//! whatever the body holds, so the body's own size cap bounds the memory. A change takes that for
//! its own bytes and a few words for each row of the folder, and a forged one next to nothing.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

use answer_format::number::of_count;
use name_match::wire::{
    PreparedSnapshot, SNAPSHOT_CHANGE_VERSION, SNAPSHOT_ENTRIES_MAX, SNAPSHOT_FORMAT_VERSION,
    decode_snapshot,
};

/// The most bytes held at once while a body is decoded and prepared, for one byte of it.
const PEAK_PER_BODY_BYTE: usize = 40;

/// Counts what each thread holds, so a test can read the peak of one preparation.
struct CountingAllocator;

thread_local! {
    static LIVE: Cell<usize> = const { Cell::new(0) };
    static PEAK: Cell<usize> = const { Cell::new(0) };
}

// SAFETY: every call is passed to `System` unchanged; the counts are thread-local `Cell`s with no
// destructor, which allocate nothing and cannot be reached after they are gone.
unsafe impl GlobalAlloc for CountingAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let _ = LIVE.try_with(|live| {
            live.set(live.get() + layout.size());
            let _ = PEAK.try_with(|peak| peak.set(peak.get().max(live.get())));
        });
        // SAFETY: the caller's contract for `alloc` is `System.alloc`'s.
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        let _ = LIVE.try_with(|live| live.set(live.get().saturating_sub(layout.size())));
        // SAFETY: `ptr` came from `System.alloc` with this `layout`.
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static COUNTING: CountingAllocator = CountingAllocator;

/// The peak this thread held above what it held before, while `work` ran.
fn peak_during<T>(work: impl FnOnce() -> T) -> usize {
    let before = LIVE.with(Cell::get);
    PEAK.with(|peak| peak.set(before));
    std::hint::black_box(work());
    PEAK.with(Cell::get) - before
}

fn peak_of(body: &[u8]) -> usize {
    peak_during(|| PreparedSnapshot::new(&decode_snapshot(body).unwrap().snapshot))
}

struct Body(Vec<u8>);

impl Body {
    fn new(concepts: usize, project_ids: usize, documents: usize, projects: usize) -> Self {
        let mut body = Self(vec![SNAPSHOT_FORMAT_VERSION]);
        body.count(0);
        for count in [concepts, project_ids, documents, projects] {
            body.count(count);
        }
        body.0.extend(std::iter::repeat_n(2, concepts));
        body.0.extend(std::iter::repeat_n(4, documents));
        body
    }

    fn count(&mut self, count: usize) {
        self.0.extend(u32::try_from(count).unwrap().to_le_bytes());
    }

    fn text(&mut self, text: &str) {
        self.count(text.len());
        self.0.extend(text.as_bytes());
    }

    fn texts(&mut self, texts: &[String]) {
        self.count(texts.len());
        for text in texts {
            self.text(text);
        }
    }

    fn concept(&mut self, id: &str, names: &[String], summary: &str, projects: usize) {
        self.text(id);
        self.texts(names);
        self.text(summary);
        self.count(projects);
        for project in 0..projects {
            self.count(project);
        }
    }

    fn project(&mut self, text: &str, lists: [&[String]; 3]) {
        for _ in 0..5 {
            self.text(text);
        }
        for list in lists {
            self.texts(list);
        }
        self.0.extend(0f64.to_le_bytes());
        self.0.push(0);
    }
}

/// `count` names of `length` syllables or letters, each different from the others.
fn names(first: char, count: usize, length: usize) -> Vec<String> {
    (0..count)
        .map(|at| {
            (0..length)
                .map(|place| {
                    let digit = at / 100usize.pow(u32::try_from(place.min(8)).unwrap()) % 100;
                    char::from_u32(first as u32 + u32::try_from(digit).unwrap()).unwrap()
                })
                .collect()
        })
        .collect()
}

fn bodies() -> Vec<(&'static str, Vec<u8>)> {
    let mut made = Vec::new();

    let mut members = Body::new(600, 60, 0, 0);
    for project in 0..60 {
        members.text(&format!("{project}-{}", "a".repeat(4000)));
    }
    for concept in 0..600 {
        members.concept(&format!("capability:{concept}"), &names('a', 1, 4), "", 60);
    }
    made.push(("concepts in many projects", members));

    for (label, first, length) in [
        ("short names", '\u{ac00}', 3),
        ("short Latin names", 'a', 3),
        ("long names", '\u{ac00}', 2000),
        // Three characters each once normalised.
        ("names that grow when normalised", '\u{1d160}', 2000),
    ] {
        let count = 60_000 / length;
        let mut body = Body::new(1, 0, 1, 1);
        let listed = if first == '\u{1d160}' {
            vec![first.to_string().repeat(length); 1]
        } else {
            names(first, count, length)
        };
        body.concept("capability:a", &listed, &listed[0], 0);
        body.text("notes/a");
        body.text("notes/a.md");
        body.texts(&listed);
        body.text(&listed[0]);
        body.texts(&listed);
        body.project(&listed[0], [&listed, &listed, &listed]);
        made.push((label, body));
    }

    // The shortest entries of each list, with no text and with one letter of it.
    for text in ["", "a"] {
        let listed: &[String] = if text.is_empty() {
            &[]
        } else {
            &[text.to_string()]
        };
        let mut concepts = Body::new(20_000, 0, 0, 0);
        let mut documents = Body::new(0, 0, 20_000, 0);
        let mut projects = Body::new(0, 0, 0, 20_000);
        for _ in 0..20_000 {
            concepts.concept(text, listed, text, 0);
            documents.text(text);
            documents.text(text);
            documents.texts(listed);
            documents.text(text);
            documents.texts(listed);
            projects.project(text, [listed, listed, listed]);
        }
        made.push(("short concepts", concepts));
        made.push(("short documents", documents));
        made.push(("short projects", projects));
    }

    made.into_iter()
        .map(|(label, body)| (label, body.0))
        .collect()
}

#[test]
fn a_prepared_snapshot_stays_within_a_fixed_multiple_of_its_body() {
    let mut over = Vec::new();
    for (label, body) in bodies() {
        let peak = peak_of(&body);
        let per_byte = of_count(peak) / of_count(body.len());
        println!(
            "{label}: {} bytes, peak {peak}, {per_byte:.1} per byte",
            body.len()
        );
        if peak > PEAK_PER_BODY_BYTE * body.len() {
            over.push(format!(
                "{label}: {per_byte:.1} bytes for each byte of the body"
            ));
        }
    }
    assert!(over.is_empty(), "{}", over.join("\n"));
}

/// The most bytes a change may take for each row the folder already has: one pointer, one size and
/// one kind byte, for the new revision beside the old one.
const PEAK_PER_HELD_ROW: usize = 24;

/// One change: the counts of its added ids and of each list's splices, then plain `u32`s.
fn change(numbers: &[u32], rows: &[u8]) -> Vec<u8> {
    let mut body = vec![SNAPSHOT_CHANGE_VERSION];
    for number in [1, 1].iter().chain(numbers) {
        body.extend(number.to_le_bytes());
    }
    body.extend(rows);
    body
}

#[test]
fn a_change_takes_memory_for_itself_and_a_forged_one_is_refused_before_any() {
    let count = 20_000;
    let mut held = Body::new(0, 0, count, 0);
    for at in 0..count {
        held.text(&format!("notes/{at}"));
        held.text(&format!("notes/{at}.md"));
        held.texts(&[format!("Note {at}")]);
        held.text("");
        held.texts(&[]);
    }
    let base = PreparedSnapshot::new(&decode_snapshot(&held.0).unwrap().snapshot);

    let mut row = Body(vec![4]);
    row.text("notes/7");
    row.text("notes/7.md");
    row.texts(&["Renamed".to_string()]);
    row.text("");
    row.texts(&[]);
    let renamed = change(&[0, 0, 1, 7, 1, 1, 0], &row.0);
    let peak = peak_during(|| base.changed(&renamed).unwrap());
    let bound = PEAK_PER_HELD_ROW * count + PEAK_PER_BODY_BYTE * renamed.len();
    assert!(peak <= bound, "one renamed document took {peak} bytes");

    let entries = u32::try_from(SNAPSHOT_ENTRIES_MAX).unwrap();
    for forged in [
        change(&[u32::MAX, 0, 0, 0], &[]),
        change(&[0, u32::MAX, 0, 0], &[]),
        change(&[0, 1, 0, 0, u32::MAX, 0, 0], &[]),
        // Within the cap of rows, but the bytes for them are not there.
        change(&[0, 0, 1, 0, 0, entries - 20_000, 0], &row.0),
        change(&[0, 0, 0, 1, 0, 0, entries], &row.0),
        change(&[0, 0, 1, 7, 1, 1, 0], &[4, 0xff, 0xff, 0xff, 0xff]),
    ] {
        let peak = peak_during(|| assert!(base.changed(&forged).is_err()));
        assert!(peak <= 1024, "a forged change took {peak} bytes");
    }
}
