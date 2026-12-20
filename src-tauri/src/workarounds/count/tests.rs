//! The count on this repository: criterion 4 at the timer audit's commit, and how long a count
//! of the working tree and its weeks takes.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Instant;

use workaround_count::WorkaroundFinding;
use workaround_count::attribute::{self, Attribution};
use workaround_count::classify::classify_file;

use super::concepts::concept_paths;
use super::{CountCache, count_repository};
use crate::workarounds::history::{self, count_commit};

/// `main` when the timer audit of 2026-12-19 was read (its 349 labelled calls sit on these lines).
const AUDIT_COMMIT: &str = "73cbd29c699bf2a7831f57ac5f81814ef0a8ee4a";

fn this_repository() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("src-tauri sits in the repository")
        .to_path_buf()
}

fn git(root: &Path, args: &[&str]) -> std::process::Output {
    Command::new("git")
        .args(args)
        .current_dir(root)
        .output()
        .expect("git runs")
}

/// The concepts as the audit's commit wrote them, read from its `docs/ontology`. Neither Git nor
/// `tar` is handed a path of the folder: on Windows its canonical spelling (`\\?\D:\…`) is one Git
/// cannot open, and the GNU `tar` of Git's shell reads the colon of `D:` as a remote host.
fn concepts_at(root: &Path, commit: &str) -> (crate::test_folder::TestFolder, Attribution) {
    let folder = crate::test_folder::TestFolder::canonical("workaround-pinned-vault");
    let archived = git(root, &["archive", "--format=tar", commit, "docs/ontology"]);
    assert!(
        archived.status.success(),
        "git archive: {}",
        String::from_utf8_lossy(&archived.stderr)
    );
    std::fs::write(folder.join("vault.tar"), &archived.stdout).unwrap();
    let unpacked = Command::new("tar")
        .args(["-xf", "vault.tar"])
        .current_dir(folder.as_path())
        .output()
        .unwrap();
    assert!(unpacked.status.success(), "tar: {unpacked:?}");
    let concepts = concept_paths(&folder.join("docs/ontology")).unwrap();
    assert!(
        !concepts.is_empty(),
        "the audit's commit has concepts with paths"
    );
    (folder, Attribution::new(&concepts))
}

/// Criterion 4. Runs once the classifier is built (R1); until then the classifier finds nothing
/// and this fails. Without the commit (a shallow clone) it fails too, never skips.
#[test]
fn pinned_commit_places() {
    let root = this_repository();
    let present = git(
        &root,
        &["cat-file", "-e", &format!("{AUDIT_COMMIT}^{{commit}}")],
    );
    assert!(
        present.status.success(),
        "the timer audit's commit {AUDIT_COMMIT} is not in this clone; fetch the full history"
    );
    let (_vault, attribution) = concepts_at(&root, AUDIT_COMMIT);
    let counted =
        count_commit(&root, AUDIT_COMMIT, &CountCache::default(), &classify_file).unwrap();
    let places = workaround_count::rank::rank(attribute::places(&counted.findings, &attribution));

    let library = |finding: &&WorkaroundFinding| finding.file.starts_with("src/views/library/");
    for finding in counted.findings.iter().filter(library) {
        assert_eq!(
            attribution.owner(&finding.file).concept_id.as_deref(),
            Some("capabilities/library-workspace"),
            "{}",
            finding.file
        );
    }
    let in_library = counted.findings.iter().filter(library).count();
    let workspace = places
        .iter()
        .find(|place| place.id == "concept:capabilities/library-workspace");
    assert!(
        in_library > 0 && workspace.is_some_and(|place| place.count as usize >= in_library),
        "library-workspace holds the {in_library} workarounds of src/views/library/: {workspace:?}"
    );

    let briefing = places
        .iter()
        .find(|place| place.id == "folder:src/views/change-briefing");
    // The audit's 37 are deferrals that focus or scroll; the place's catches count beside them.
    let timers = briefing.map(|place| {
        place
            .shapes
            .iter()
            .filter(|shape| {
                workaround_count::shapes().iter().any(|row| {
                    row.id == shape.shape && row.family == workaround_count::ShapeFamily::Timer
                })
            })
            .map(|shape| shape.count)
            .sum::<u32>()
    });
    assert!(
        briefing.is_some_and(|place| place.concept_id.is_none()) && timers == Some(37),
        "src/views/change-briefing ranks off the map with the audit's 37 timer workarounds: \
         {timers:?} in {briefing:?}; total {}",
        counted.findings.len()
    );
}

/// How many versions [`parse_only`] was handed.
static PARSED: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// A stand-in for the classifier's cost: each file parsed and walked for its declarations by
/// `source-scan`, nothing found.
fn parse_only(path: &str, text: &str) -> Vec<WorkaroundFinding> {
    PARSED.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let language =
        source_scan::extension_of(path).and_then(source_scan::SourceLanguage::of_extension);
    if let Some(language) = language {
        let _ = source_scan::outline_text(language, text);
    }
    Vec::new()
}

/// How long the person waits: the working tree and 12 weeks of this repository, first with a
/// cold cache and then again, once with the classifier as built and once parsing every file.
#[test]
#[ignore = "measures this repository; cargo nextest run -p ontology-atlas --run-ignored only measure_this_repository --no-capture"]
fn measure_this_repository() {
    let root = this_repository();
    let attribution = Attribution::new(&concept_paths(&root.join("docs/ontology")).unwrap());
    let today = history::today(&root);
    for (name, classify) in [
        ("classifier", &classify_file as &super::Classify),
        ("parse every file", &parse_only as &super::Classify),
    ] {
        let cache = CountCache::default();
        for run in ["cold", "warm"] {
            let started = Instant::now();
            let now_at = std::cell::Cell::new(None);
            let report = count_repository(&root, &attribution, &cache, classify, today, &|sent| {
                if matches!(sent, workaround_count::WorkaroundProgress::Now { .. }) {
                    now_at.set(Some(started.elapsed()));
                }
            })
            .unwrap();
            eprintln!(
                "{name}, {run}: now after {:?}, all after {:?}; {} files, {} unreadable, {} weeks, total {}, {} parsed so far",
                now_at.get().unwrap_or_default(),
                started.elapsed(),
                report.files_counted,
                report.unreadable,
                report.weeks.len(),
                report.total,
                PARSED.load(std::sync::atomic::Ordering::Relaxed),
            );
        }
    }
}
