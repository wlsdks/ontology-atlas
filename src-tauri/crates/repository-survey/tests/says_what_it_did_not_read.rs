//! A source file the survey could not read is neither an empty product file nor a generated one:
//! the survey counts it apart and its sentence says so.

#![expect(
    clippy::disallowed_methods,
    reason = "a test plants the files a survey reads, which the crate never writes"
)]

use std::path::Path;

use confined_files::{DiskSource, ScanRoots};
use repository_survey::{SourceClass, SurveyAsked, SurveyCache, SurveyFiles};

fn survey_of(real: &Path, max_file_bytes: usize) -> std::sync::Arc<repository_survey::Survey> {
    let root = ScanRoots::new(real.to_path_buf(), real.to_path_buf())
        .expect("roots")
        .allow(real, "rootPath")
        .expect("allowed");
    let source = DiskSource::new(&root, max_file_bytes);
    let files = SurveyFiles::new(&source);
    let asked = SurveyAsked {
        label: "repo".to_string(),
        ignore: Vec::new(),
        vault_exclusion: None,
    };
    SurveyCache::default().survey(&root, &files, &asked)
}

fn class_of(survey: &repository_survey::Survey, path: &str) -> Option<SourceClass> {
    survey
        .collection
        .files
        .iter()
        .find(|file| file.path == path)
        .map(|file| file.class)
}

#[test]
fn a_file_over_the_read_size_is_not_read_rather_than_generated() {
    let base = tempfile::tempdir().expect("temp dir");
    let real = std::fs::canonicalize(base.path()).expect("real");
    std::fs::create_dir_all(real.join("src")).expect("folder");
    std::fs::write(real.join("src/a.ts"), "export function a() {}\n").expect("a");
    let large = "export function big() {}\n".repeat(200);
    std::fs::write(real.join("src/big.ts"), large).expect("big");

    let survey = survey_of(&real, 1024);
    let class = class_of(&survey, "src/big.ts").expect("listed");
    assert!(
        !matches!(class, SourceClass::Product | SourceClass::Generated),
        "{class:?}"
    );
    assert!(
        survey
            .text
            .contains("1 file not read (over the size a read allows)"),
        "{}",
        survey.text
    );
    assert!(!survey.text.contains("generated"), "{}", survey.text);
}

#[cfg(unix)]
#[test]
fn a_file_the_read_refuses_is_counted_and_said_rather_than_empty() {
    use std::os::unix::fs::PermissionsExt;
    let base = tempfile::tempdir().expect("temp dir");
    let real = std::fs::canonicalize(base.path()).expect("real");
    std::fs::create_dir_all(real.join("src/billing")).expect("folder");
    std::fs::write(real.join("src/a.ts"), "export function a() {}\n").expect("a");
    let locked = real.join("src/billing/charge.go");
    std::fs::write(&locked, "package billing\n\nfunc Charge() {}\n").expect("charge");
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).expect("lock");
    if std::fs::read(&locked).is_ok() {
        // A process that reads every file whatever its permissions cannot plant an unreadable one.
        return;
    }

    let survey = survey_of(&real, 1024 * 1024);
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o644)).expect("unlock");
    let class = class_of(&survey, "src/billing/charge.go").expect("listed");
    assert_ne!(
        class,
        SourceClass::Product,
        "an unread file is no empty product file"
    );
    assert!(
        survey.text.contains("1 file not read (the read failed)"),
        "{}",
        survey.text
    );
}

#[test]
fn a_product_file_over_the_outline_size_is_said_to_be_read_in_part() {
    let base = tempfile::tempdir().expect("temp dir");
    let real = std::fs::canonicalize(base.path()).expect("real");
    std::fs::create_dir_all(real.join("src")).expect("folder");
    std::fs::write(real.join("src/a.ts"), "export function a() {}\n").expect("a");
    let large = "export function big() { return 1; }\n".repeat(8_000);
    assert!(large.len() > 256 * 1024);
    std::fs::write(real.join("src/big.ts"), large).expect("big");

    let survey = survey_of(&real, 1024 * 1024);
    assert_eq!(class_of(&survey, "src/big.ts"), Some(SourceClass::Product));
    assert!(
        survey
            .text
            .contains("1 product file over 256 KiB read only in part"),
        "{}",
        survey.text
    );
}
