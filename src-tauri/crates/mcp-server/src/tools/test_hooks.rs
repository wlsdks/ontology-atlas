//! Tools only a test build has, to exercise what a real tool would: an unexpected stop, a call that
//! waits for a person, and arguments as the handler receives them.

#![expect(
    clippy::disallowed_methods,
    reason = "a test build's tool writes a file the way a handler's caller sees it written"
)]

use std::path::Path;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use serde::Serialize;

use confined_files::{PlanEntry, Reservations, ReservedForPerson};

use crate::answer::ToolOutput;
use crate::arguments::Arguments;
use crate::audit::{
    ActivityContent, ConceptEffect, ShareCounts, ShareMeasure, WriteDone, WriteRecord,
};
use crate::dispatch::CallContext;
use crate::error::ToolError;
use crate::write_checkpoint::Permit;

/// A held call gives up after this, so a test that forgets to cancel it still ends.
const HOLD_LIMIT: Duration = Duration::from_secs(20);
const HOLD_POLL: Duration = Duration::from_millis(5);

pub fn call(
    context: &CallContext<'_>,
    name: &str,
    arguments: &Arguments,
) -> Option<Result<ToolOutput, ToolError>> {
    match name {
        "__test_panic" => Some(stop_unexpectedly()),
        "__test_hold" => Some(hold(context)),
        "__test_busy" => Some(busy(context, arguments)),
        "__test_write_marker" => Some(write_marker(arguments)),
        "__test_echo" => Some(ToolOutput::json(&Echo { echo: arguments })),
        "__test_large_answer" => Some(large_answer(arguments)),
        "__test_read_counts" => Some(read_counts(context)),
        "__test_plant" => Some(plant_later(arguments)),
        _ => None,
    }
}

/// A person's edit that waits for a moment inside the next write, where no test can send one.
#[derive(serde::Deserialize)]
struct Planted {
    /// The file to write, below the vault.
    path: String,
    text: String,
    /// `before_entry`, `after_check` or `after_commit`.
    moment: String,
}

static PLANTED: Mutex<Option<Planted>> = Mutex::new(None);

#[derive(Serialize)]
struct Waits {
    waits: bool,
}

fn plant_later(arguments: &Arguments) -> Result<ToolOutput, ToolError> {
    let planted: Planted = arguments.read_all()?;
    *PLANTED.lock().unwrap_or_else(PoisonError::into_inner) = Some(planted);
    ToolOutput::json(&Waits { waits: true })
}

/// Makes the edit that waits for `moment`, once.
pub fn plant(vault: &Path, moment: &str) {
    let mut waiting = PLANTED.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(planted) = waiting.take_if(|planted| planted.moment == moment) {
        let _ = std::fs::write(vault.join(planted.path), planted.text);
    }
}

/// What the reads have cost this session so far, counted where the work is done.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadCounts {
    /// Walks of the vault's folders for the names of its files.
    vault_walks: usize,
    /// Vault files whose stamps the document cache looked at.
    vault_file_looks: usize,
    /// Vault files the document cache read.
    vault_file_reads: usize,
    /// Vault files read again for their bodies, by this process.
    body_reads: usize,
    /// Times `list_concepts`'s whole-vault counts were made rather than reused.
    vault_counts_made: usize,
    /// Times `find_backlinks`'s table of who names whom was made rather than reused.
    referrer_tables_made: usize,
    /// Times the vault's names were made rather than reused.
    vault_names_made: usize,
    /// Times the validation's checks were made rather than reused.
    checks_made: usize,
    /// Wiki pages judged rather than reused.
    wiki_pages_judged: usize,
}

fn read_counts(context: &CallContext<'_>) -> Result<ToolOutput, ToolError> {
    ToolOutput::json(&ReadCounts {
        vault_walks: context.documents().counts().walks,
        vault_file_looks: context.documents().counts().looks,
        vault_file_reads: context.documents().counts().reads,
        body_reads: vault_document::body_reads(),
        checks_made: context.kept_checks().made(),
        vault_counts_made: context.vault_counts().made(),
        referrer_tables_made: context.referrer_table().made(),
        vault_names_made: context.vault_names_made(),
        wiki_pages_judged: context.kept_page_checks().judged_pages(),
    })
}

#[derive(Serialize)]
struct Echo<'a> {
    echo: &'a Arguments,
}

#[derive(Serialize)]
struct Large {
    data: String,
}

/// An answer of the number of bytes named by `bytes`, to see what a large answer costs.
fn large_answer(arguments: &Arguments) -> Result<ToolOutput, ToolError> {
    let bytes: usize = arguments.read("bytes")?.unwrap_or(1024);
    ToolOutput::json(&Large {
        data: "x".repeat(bytes),
    })
}

#[derive(Serialize)]
struct Held {
    held: bool,
    cancelled: bool,
}

#[expect(
    clippy::panic,
    reason = "the point of this test-only tool is to panic inside a handler"
)]
fn stop_unexpectedly() -> Result<ToolOutput, ToolError> {
    panic!("planted handler failure");
}

/// Waits off the queue until the call is cancelled or the session ends, as a consent question
/// does, and says which.
fn hold(context: &CallContext<'_>) -> Result<ToolOutput, ToolError> {
    let started = Instant::now();
    let cancelled = context.wait_off_queue(|| {
        while !context.is_cancelled() && started.elapsed() < HOLD_LIMIT {
            std::thread::sleep(HOLD_POLL);
        }
        context.is_cancelled()
    });
    ToolOutput::json(&Held {
        held: true,
        cancelled,
    })
}

/// Works for `ms` milliseconds (400 unless named) without waiting off the queue, as a read that
/// takes a while does, and says whether it saw its call cancelled.
fn busy(context: &CallContext<'_>, arguments: &Arguments) -> Result<ToolOutput, ToolError> {
    let ms: u64 = arguments.read("ms")?.unwrap_or(400);
    let started = Instant::now();
    while !context.was_cancelled() && started.elapsed() < Duration::from_millis(ms) {
        std::thread::sleep(HOLD_POLL);
    }
    ToolOutput::json(&Held {
        held: false,
        cancelled: context.was_cancelled(),
    })
}

#[derive(Serialize)]
struct Written {
    written: bool,
}

/// Creates the file named by the `path` argument, so a test can see that a handler ran.
fn write_marker(arguments: &Arguments) -> Result<ToolOutput, ToolError> {
    let path = arguments
        .string("path")
        .ok_or_else(|| ToolError::invalid("path must be a string."))?;
    std::fs::write(path, "ran").map_err(|error| ToolError::failed(error.to_string()))?;
    ToolOutput::json(&Written { written: true })
}

#[expect(
    clippy::panic,
    reason = "the point of this test-only share measurement is to panic while an audit line is written"
)]
fn measure_that_panics() -> ShareCounts {
    panic!("planted share measurement failure");
}

/// Writes `text` (or, with `append`, adds it to what the file holds after a pause, as a tool that
/// reads before it writes does) to the file named by `slug`, the way a real write tool does: its
/// path and its plan come from the permit, and `confirm: false` stops before the plan is applied. It says it changed a
/// concept, so the audit lines have something to record; `measurePanics` makes the measuring of the
/// share, which runs while the audit line is written, panic.
pub fn write_through_checkpoint(
    permit: &Permit<'_>,
    arguments: &Arguments,
) -> Result<WriteDone, ToolError> {
    let slug = arguments
        .string("slug")
        .ok_or_else(|| ToolError::invalid("slug must be a string."))?;
    let text = arguments.string("text").unwrap_or_default();
    let appended: Option<String> = arguments.read("append")?;
    let measure_panics: bool = arguments.read("measurePanics")?.unwrap_or(false);
    let reserved = |_: &std::path::Path, text: &str| {
        text.contains("review_state: human_decides")
            .then(|| ReservedForPerson {
                slug: slug.clone(),
                note: None,
            })
    };
    if arguments.asks_for_preview() {
        let output = ToolOutput::json(&Written { written: false })?;
        return Ok(WriteDone {
            output,
            record: WriteRecord::Nothing,
        });
    }
    let path = permit
        .write_path(&slug)
        .map_err(|error| ToolError::invalid(error.to_string()))?;
    let entry = match appended {
        Some(appended) => {
            let before = permit
                .vault()
                .read_path(&slug)
                .ok()
                .and_then(|file| file.read_snapshot().ok().flatten())
                .map(|snapshot| String::from_utf8_lossy(&snapshot.bytes).into_owned());
            // Long enough for a second call to read the same text if nothing kept it out.
            std::thread::sleep(Duration::from_millis(150));
            match before {
                Some(before) => {
                    PlanEntry::write(path, format!("{before}{appended}")).expecting_text(before)
                }
                None => PlanEntry::write(path, appended).expecting_absent(),
            }
        }
        None => PlanEntry::write(path, text),
    };
    permit.apply(vec![entry], Reservations::Refuse(&reserved))?;
    let output = ToolOutput::json(&Written { written: true })?;
    let share = if measure_panics {
        ShareMeasure::Measure(Box::new(measure_that_panics))
    } else {
        ShareMeasure::Unchanged
    };
    Ok(WriteDone {
        output,
        record: WriteRecord::Wrote {
            activity: ActivityContent {
                target: slug.clone(),
                summary: format!("test write {slug}"),
                why: arguments.string("why"),
                logged_as: None,
            },
            concepts: ConceptEffect::new(vec![slug], vec![], vec![]),
            share,
        },
    })
}
