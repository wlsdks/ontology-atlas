//! A cite into a file the check does not open (a script, a stylesheet, a file over 256 KiB) is
//! not read, so it is neither a cite of lines that hold a condition nor one of lines that hold
//! none: the finding and the figure say it was not read.

#![expect(
    clippy::disallowed_methods,
    reason = "a test plants the repository and the vault the measure reads"
)]

use std::path::Path;

use build_depth::{measure_against_survey, rule_cite_findings};
use confined_files::{DiskSource, ScanRoots, VaultRoot};
use repository_survey::{SurveyAsked, SurveyCache, SurveyFiles};
use source_reads::ReadsUnder;
use vault_document::{DocumentCache, LoadedVault};

fn write(root: &Path, name: &str, text: &str) {
    let file = root.join(name);
    std::fs::create_dir_all(file.parent().expect("a parent")).expect("folder");
    std::fs::write(file, text).expect("write");
}

const BACKUP: &str = "#!/bin/sh\nif [ -z \"$TARGET\" ]; then\n  exit 1\nfi\n";

fn capability(slug_title: &str, path: &str, cite: &str) -> String {
    format!(
        "---\nkind: capability\ntitle: {slug_title}\npath: {path}\n---\nRuns {slug_title}.\n\nIt refuses to run when no target is set ({cite}).\n"
    )
}

#[test]
fn a_cite_into_a_file_the_check_does_not_open_is_said_to_be_not_read() {
    let scene = tempfile::tempdir().expect("temp dir");
    let base = scene.path().canonicalize().expect("real");
    let (repository, vault) = (base.join("repo"), base.join("vault"));
    write(
        &repository,
        "package.json",
        r#"{ "name": "ops", "bin": { "ops": "src/cli.ts" } }"#,
    );
    write(
        &repository,
        "src/cli.ts",
        "export function cli() { return 1; }\n",
    );
    write(&repository, "scripts/backup.sh", BACKUP);
    let large = format!(
        "export function big(x: number) {{\n  if (x > 1) throw new Error('x');\n}}\n{}",
        "// padding\n".repeat(30_000)
    );
    write(&repository, "src/big.ts", &large);
    write(
        &vault,
        "capabilities/nightly-backup.md",
        &capability(
            "nightly backup",
            "scripts/backup.sh",
            "scripts/backup.sh:L2-L4",
        ),
    );
    write(
        &vault,
        "capabilities/big-check.md",
        &capability("big check", "src/big.ts", "src/big.ts:L2-L2"),
    );
    write(
        &vault,
        "projects/ops.md",
        "---\nkind: project\ntitle: Ops\n---\nOps.\n",
    );
    let roots = ScanRoots::new(repository.clone(), repository.clone()).expect("roots");
    let root = roots.allow(&repository, "rootPath").expect("allowed");
    let source = DiskSource::new(&root, 1024 * 1024);
    let loaded = LoadedVault::load(
        &VaultRoot::open(&vault).expect("vault root"),
        &DocumentCache::new(),
    )
    .expect("vault");

    let findings = rule_cite_findings(loaded.documents(), Some(&source));
    assert_eq!(findings.len(), 2, "{findings:?}");
    for (slug, issue) in &findings {
        let message = issue.message.as_deref().unwrap_or_default();
        assert!(message.contains("were not read"), "{slug}: {message}");
        assert!(
            !message.contains("cites no lines that hold its condition"),
            "{slug}: a correct cite is not called wrong: {message}"
        );
    }

    let files = SurveyFiles::new(&source);
    let asked = SurveyAsked {
        label: "repo".to_string(),
        ignore: Vec::new(),
        vault_exclusion: None,
    };
    let survey = SurveyCache::default().survey(&root, &files, &asked);
    let measured =
        measure_against_survey(loaded.documents(), &survey, &ReadsUnder::default(), &source);
    let coverage = serde_json::to_value(measured.coverage.expect("abilities were found").page(0))
        .expect("serializes");
    assert_eq!(
        coverage["reads"],
        serde_json::json!({ "capabilities": 2, "read": 0, "unread": 0, "notRead": 2 }),
        "a cite of lines the check never opened is counted as not read, never as a cite of no lines"
    );
}
