//! What one snapshot body may take once decoded and prepared: a fixed multiple of its bytes,
//! whatever the body holds, so the body's own size cap bounds the memory.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

use name_match::wire::{PreparedSnapshot, SNAPSHOT_FORMAT_VERSION, decode_snapshot};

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

/// The peak this thread held above what it held before, while the body was decoded and prepared.
fn peak_of(body: &[u8]) -> usize {
    let before = LIVE.with(Cell::get);
    PEAK.with(|peak| peak.set(before));
    let message = decode_snapshot(body).unwrap();
    std::hint::black_box(PreparedSnapshot::new(&message.snapshot));
    PEAK.with(Cell::get) - before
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
        let per_byte = peak as f64 / body.len() as f64;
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
