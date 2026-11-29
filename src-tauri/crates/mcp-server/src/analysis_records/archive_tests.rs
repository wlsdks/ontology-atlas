//! The archive against records the app's own writer made (`fixtures/`), and against the files a
//! vault from Git or a sync client can hold: cut short, too large, linked, copied twice.

use std::time::{Duration, Instant};

use analysis_archive_format::{ARCHIVE_FOLDER, MAX_RECORD_BYTES};
use serde::Serialize;

use super::analysis_archive::{AnalysisArchive, ArchiveError};
use super::record_text::parse_record;

const RUN: &str = include_str!("fixtures/run-written-by-the-app.txt");
const REVIEW: &str = include_str!("fixtures/review-written-by-the-app.txt");
const RUN_WITH_SEPARATORS: &str = include_str!("fixtures/run-with-line-separators.txt");
const RUN_ID: &str = "3f2b7c1e-9d4a-4e8b-a1c6-5d0e7f8a9b10";
const REVIEW_ID: &str = "8a6e1d2c-7b3f-4c9a-b5d4-1e2f3a4b5c6d";
const RUN_FILE: &str = "2026-11-27T09-15-30-123Z-3f2b7c1e-9d4a-4e8b-a1c6-5d0e7f8a9b10.md";
const REVIEW_FILE: &str = "2026-11-27T10-00-00-000Z-8a6e1d2c-7b3f-4c9a-b5d4-1e2f3a4b5c6d.md";

fn plant(vault: &tempfile::TempDir, name: &str, text: &str) {
    let folder = vault.path().join(".ontology-atlas").join(ARCHIVE_FOLDER);
    std::fs::create_dir_all(&folder).expect("folder");
    std::fs::write(folder.join(name), text).expect("file");
}

fn archive(vault: &tempfile::TempDir) -> AnalysisArchive {
    AnalysisArchive::new(vault.path().to_path_buf())
}

fn written<T: Serialize>(answer: &T) -> String {
    answer_format::json::to_string(answer).expect("writes")
}

fn app_vault() -> tempfile::TempDir {
    let vault = tempfile::tempdir().expect("temp dir");
    plant(&vault, RUN_FILE, RUN);
    plant(&vault, REVIEW_FILE, REVIEW);
    vault
}

#[test]
fn a_record_the_app_wrote_is_read_back_whole_in_file_order() {
    let vault = app_vault();
    let record = written(&archive(&vault).record(RUN_ID).expect("reads"));
    // The writer's digests hold, so the evidence passed; the frontmatter keys that are whole
    // numbers list first, as a script lists them, and the answer is the last field.
    assert!(
        record.contains("\"frontmatter\":{\"10\":\"ten\",\"2024\":\"year\",\"uid\""),
        "{record}"
    );
    assert!(record.contains("\"big\":1e+21"), "{record}");
    assert!(record.contains("\"ratio\":0.1"), "{record}");
    let tail = record.rfind("\"answer\":").expect("answer");
    assert!(record[tail..].starts_with("\"answer\":\"The answer, with a line break."));
    assert!(record.starts_with(&format!(
        "{{\"contract\":\"analysisRecordRead:v1\",\"operation\":\"analysis_record\",\"fileName\":\"{RUN_FILE}\",\"record\":{{\"schema\":\"atlas-analysis/v1\",\"recordType\":\"run\""
    )));
}

#[test]
fn a_run_holding_line_separators_is_read_where_the_script_reader_refused_it() {
    let vault = tempfile::tempdir().expect("temp dir");
    plant(&vault, RUN_FILE, RUN_WITH_SEPARATORS);
    let record = written(&archive(&vault).record(RUN_ID).expect("reads"));
    assert!(
        record.contains("Line two with \u{2028} separator"),
        "{record}"
    );
}

#[test]
fn a_metadata_line_the_format_cannot_hold_is_refused_in_the_one_sentence_whatever_it_holds() {
    // The same sentence for a line that is not JSON, one nested a level too deep for the reader,
    // and a string with half of a surrogate pair; a record the app wrote never holds one.
    let nested = |levels: usize| {
        let note = format!("note: {}{}", "[".repeat(levels), "]".repeat(levels));
        RUN.replacen(
            "mode: \"architecture\"",
            &format!("mode: \"architecture\"\n{note}"),
            1,
        )
    };
    let refusal = |text: &str| {
        parse_record(text)
            .err()
            .map(|fault| fault.to_string())
            .unwrap_or_default()
    };
    let unsupported = "Analysis metadata must use the supported JSON flow values.";
    assert_eq!(
        refusal(&RUN.replacen("mode: \"architecture\"", "mode: architecture", 1)),
        unsupported
    );
    assert_eq!(refusal(&nested(128)), unsupported);
    assert_eq!(
        refusal(&nested(127)),
        "run has missing or unsupported fields.",
        "a value nested 127 levels is read; the field is what the format does not know"
    );
    let half = RUN.replace("Which module owns checkout? \u{1f600}", "\\ud83d");
    assert_ne!(half, RUN);
    assert_eq!(refusal(&half), unsupported);
}

#[test]
fn a_basis_of_five_thousand_documents_is_checked_for_repeats_in_well_under_a_tenth_of_a_second() {
    let documents: Vec<String> = (0..5000)
        .map(|index| {
            format!(
                "{{\"slug\":\"capabilities/n{index:04}\",\"digest\":\"sha256:{:064x}\"}}",
                index
            )
        })
        .collect();
    let basis = format!(
        "basis: {{\"graphHash\":\"sha256:{:064x}\",\"sourceFingerprint\":\"fp-1\",\"profileHash\":\"sha256:2a14fad1970b2ebc76d1c9f592d5e0e330a6ee92c6901982018a792bf0265392\",\"documents\":[{}]}}",
        0,
        documents.join(",")
    );
    let before = RUN
        .lines()
        .find(|line| line.starts_with("basis: "))
        .expect("basis line");
    let text = RUN.replacen(before, &basis, 1);
    let wall = Instant::now();
    let cpu = thread_cpu_time();
    let read = parse_record(&text);
    let (wall, cpu) = (wall.elapsed(), thread_cpu_time().saturating_sub(cpu));
    assert!(
        read.is_ok(),
        "five thousand is the bound, and is allowed: {:?}",
        read.err()
    );
    // The smaller of the two: sibling tests waiting for the same cores stretch the wall clock, and
    // this thread's CPU time counts none of that wait. A repeat check that compares every pair
    // (12.5 million comparisons) is still over the bound.
    assert!(
        wall.min(cpu) < Duration::from_millis(100),
        "wall {wall:?}, cpu {cpu:?}"
    );
}

/// The CPU time this thread has used.
#[cfg(unix)]
fn thread_cpu_time() -> Duration {
    let now = rustix::time::clock_gettime(rustix::time::ClockId::ThreadCPUTime);
    Duration::new(
        u64::try_from(now.tv_sec).unwrap_or(0),
        u32::try_from(now.tv_nsec).unwrap_or(0),
    )
}

/// The CPU time this thread has used, kernel and user, in the 100-nanosecond ticks
/// `GetThreadTimes` counts.
#[cfg(windows)]
fn thread_cpu_time() -> Duration {
    use windows_sys::Win32::Foundation::FILETIME;
    use windows_sys::Win32::System::Threading::{GetCurrentThread, GetThreadTimes};

    let (mut created, mut exited) = (FILETIME::default(), FILETIME::default());
    let (mut kernel, mut user) = (FILETIME::default(), FILETIME::default());
    // SAFETY: the pseudo-handle names the calling thread, and each pointer is to a local that
    // outlives the call.
    let read = unsafe {
        GetThreadTimes(
            GetCurrentThread(),
            &mut created,
            &mut exited,
            &mut kernel,
            &mut user,
        )
    };
    assert_ne!(read, 0, "GetThreadTimes answers for the calling thread");
    let ticks =
        |time: FILETIME| (u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime);
    Duration::from_nanos((ticks(kernel) + ticks(user)) * 100)
}

#[test]
fn a_record_checked_out_with_windows_line_endings_is_still_a_record() {
    // Git on Windows may turn every line feed into a carriage return and a line feed
    // (`core.autocrlf`); the digests cover the evidence text, which is inside the JSON.
    let vault = tempfile::tempdir().expect("temp dir");
    plant(&vault, RUN_FILE, &RUN.replace('\n', "\r\n"));
    let record = written(&archive(&vault).record(RUN_ID).expect("reads"));
    assert!(
        record.contains("The answer, with a line break.\\r\\n\\r\\nSecond"),
        "{record}"
    );
}

#[test]
fn evidence_that_no_longer_matches_its_stamp_refuses_that_record_and_not_the_others() {
    let vault = app_vault();
    plant(&vault, RUN_FILE, &RUN.replace("A cart.", "A cart!"));
    assert_eq!(
        archive(&vault).record(RUN_ID).err(),
        Some(ArchiveError::Unreadable(
            "Analysis evidence integrity failed: evidence_digest_mismatch:capabilities/cart"
                .to_string()
        ))
    );
    assert!(archive(&vault).record(REVIEW_ID).is_ok());
}

#[test]
fn a_run_calling_itself_grounded_without_a_finished_turn_is_refused() {
    let vault = tempfile::tempdir().expect("temp dir");
    plant(
        &vault,
        RUN_FILE,
        &RUN.replace("\"outcome\":\"completed\"", "\"outcome\":\"failed\""),
    );
    let refused = archive(&vault).record(RUN_ID).err().expect("refused");
    assert_eq!(
        refused.to_string(),
        "Grounded evidence requires a completed turn and completed full-body reads."
    );
}

#[test]
fn a_record_cut_short_or_over_the_byte_limit_is_refused_by_name_and_leaves_the_others_readable() {
    let vault = app_vault();
    let torn_id = "11111111-2222-4333-8444-555555555555";
    plant(
        &vault,
        &format!("2026-11-26T09-00-00-000Z-{torn_id}.md"),
        &RUN[..500],
    );
    let huge_id = "11111111-2222-4333-8444-666666666666";
    plant(
        &vault,
        &format!("2026-11-25T09-00-00-000Z-{huge_id}.md"),
        &"x".repeat(MAX_RECORD_BYTES + 1),
    );
    assert_eq!(
        archive(&vault).record(torn_id).err(),
        Some(ArchiveError::Unreadable(
            "Analysis frontmatter is incomplete.".to_string()
        ))
    );
    assert_eq!(
        archive(&vault).record(huge_id).err(),
        Some(ArchiveError::Unreadable(
            "Analysis record is not a bounded, independent regular file.".to_string()
        ))
    );
    assert!(archive(&vault).record(RUN_ID).is_ok());
}

#[test]
fn a_record_is_found_by_its_id_and_a_wrong_id_says_why() {
    let vault = app_vault();
    assert_eq!(
        archive(&vault).record("none").err(),
        Some(ArchiveError::InvalidRecordId)
    );
    assert_eq!(
        archive(&vault)
            .record("11111111-1111-4111-8111-111111111111")
            .err(),
        Some(ArchiveError::NotFound)
    );
    let twin = format!("2026-11-28T09-15-30-123Z-{RUN_ID}.md");
    plant(&vault, &twin, RUN);
    assert_eq!(
        archive(&vault).record(RUN_ID).err(),
        Some(ArchiveError::Ambiguous)
    );
    let empty = tempfile::tempdir().expect("temp dir");
    assert_eq!(
        archive(&empty).record(RUN_ID).err(),
        Some(ArchiveError::NotFound)
    );
}

#[cfg(unix)]
#[test]
fn a_link_where_the_archive_or_a_record_belongs_reads_nothing_outside_the_vault() {
    use std::os::unix::fs::symlink;
    let outside = tempfile::tempdir().expect("temp dir");
    std::fs::write(outside.path().join(RUN_FILE), RUN).expect("file");

    let linked_folder = tempfile::tempdir().expect("temp dir");
    std::fs::create_dir(linked_folder.path().join(".ontology-atlas")).expect("folder");
    symlink(
        outside.path(),
        linked_folder
            .path()
            .join(".ontology-atlas")
            .join(ARCHIVE_FOLDER),
    )
    .expect("link");
    assert_eq!(
        archive(&linked_folder).record(RUN_ID).err(),
        Some(ArchiveError::FolderRefused)
    );

    let linked_record = tempfile::tempdir().expect("temp dir");
    let folder = linked_record
        .path()
        .join(".ontology-atlas")
        .join(ARCHIVE_FOLDER);
    std::fs::create_dir_all(&folder).expect("folder");
    symlink(outside.path().join(RUN_FILE), folder.join(RUN_FILE)).expect("link");
    assert_eq!(
        archive(&linked_record).record(RUN_ID).err(),
        Some(ArchiveError::Unreadable(
            "Analysis record is not a bounded, independent regular file.".to_string()
        ))
    );
}

#[cfg(unix)]
#[test]
fn a_pipe_at_a_record_name_is_refused_and_never_holds_the_call() {
    let vault = app_vault();
    let folder = vault.path().join(".ontology-atlas").join(ARCHIVE_FOLDER);
    let pipe_id = "11111111-2222-4333-8444-999999999999";
    let pipe = format!("2026-11-24T09-00-00-000Z-{pipe_id}.md");
    let made = std::process::Command::new("mkfifo")
        .arg(folder.join(pipe))
        .status()
        .expect("run mkfifo");
    assert!(made.success());
    assert_eq!(
        archive(&vault).record(pipe_id).err(),
        Some(ArchiveError::Unreadable(
            "Analysis record is not a bounded, independent regular file.".to_string()
        ))
    );
}
