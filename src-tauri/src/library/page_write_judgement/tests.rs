use std::fs;
use std::path::Path;

use serde_json::json;

use super::{HeldPageView, PageJudgementError, PageWriteRequest, judge};
use crate::test_folder::TestFolder;

const GOOD: &str = "---\ntitle: Plan\ncreated_by: human\ncompiled_at: 2026-01-01T00:00:00Z\nsources:\n  - sources/plan.pdf\nsource_hash:\n  sources/plan.pdf: abc\nstatus: draft\nsummary: A plan.\n---\n\n## Summary\n\nx\n\n## Facts\n\n- A claim. [[src:sources/plan.pdf#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n";

fn folder(files: &[(&str, &str)]) -> TestFolder {
    let folder = TestFolder::canonical("page-judgement");
    for (path, text) in files {
        let at = folder.join(path);
        fs::create_dir_all(at.parent().unwrap()).unwrap();
        fs::write(at, text).unwrap();
    }
    folder
}

fn request(root: &Path, page: &str, input: &serde_json::Value) -> PageWriteRequest {
    let root_path = root.to_string_lossy().to_string();
    PageWriteRequest {
        file_path: Some(format!("{root_path}/{page}")),
        root_path,
        tool_kind: Some("edit".to_string()),
        raw_input: input.as_object().cloned().unwrap(),
        held: None,
    }
}

fn codes(request: &PageWriteRequest) -> Vec<String> {
    judge(request)
        .unwrap()
        .unwrap()
        .problems
        .into_iter()
        .map(|problem| problem.code)
        .collect()
}

#[test]
fn a_page_that_fits_and_cites_a_source_on_disk_is_ok() {
    let vault = folder(&[("sources/plan.pdf", "pdf")]);
    let verdict = judge(&request(
        &vault,
        "wiki/plan.md",
        &json!({ "content": GOOD }),
    ))
    .unwrap()
    .unwrap();
    assert!(verdict.ok, "{:?}", verdict.problems);
    assert_eq!(verdict.path, "wiki/plan.md");
    assert_eq!(verdict.text, GOOD);
    assert_eq!(verdict.before, None);
}

#[test]
fn a_cited_source_deleted_from_the_folder_is_reported() {
    let vault = folder(&[("wiki/other.md", "x")]);
    let asked = request(&vault, "wiki/plan.md", &json!({ "content": GOOD }));
    assert_eq!(codes(&asked), ["citation-target-missing"]);
}

#[test]
fn an_edit_is_applied_to_the_page_on_disk_at_the_request() {
    let vault = folder(&[("sources/plan.pdf", "pdf"), ("wiki/plan.md", GOOD)]);
    let asked = request(
        &vault,
        "wiki/plan.md",
        &json!({ "old_string": " [[src:sources/plan.pdf#p1]]", "new_string": "." }),
    );
    assert_eq!(codes(&asked), ["uncited-fact"]);
    assert_eq!(
        judge(&asked).unwrap().unwrap().before.as_deref(),
        Some(GOOD)
    );

    let missing = request(
        &vault,
        "wiki/gone.md",
        &json!({ "old_string": "a", "new_string": "b" }),
    );
    assert!(judge(&missing).unwrap().is_none());
}

#[test]
fn describes_names_are_judged_against_the_documents_on_disk() {
    let vault = folder(&[
        ("sources/plan.pdf", "pdf"),
        (
            "capabilities/login.md",
            "---\nkind: capability\ntitle: Login\n---\n",
        ),
        ("wiki/plan.md", GOOD),
    ]);
    let linked = |slug: &str| {
        GOOD.replace(
            "status: draft",
            &format!("status: draft\ndescribes:\n  - {slug}"),
        )
    };
    let fits = request(
        &vault,
        "wiki/next.md",
        &json!({ "content": linked("capabilities/login") }),
    );
    assert!(codes(&fits).is_empty());
    for slug in ["capabilities/gone", "wiki/plan"] {
        let asked = request(&vault, "wiki/next.md", &json!({ "content": linked(slug) }));
        assert_eq!(codes(&asked), ["describes-target-missing"], "{slug}");
    }
    fs::write(
        vault.join("capabilities/gone.md"),
        "---\nkind: capability\ntitle: Gone\n---\n",
    )
    .unwrap();
    let later = request(
        &vault,
        "wiki/next.md",
        &json!({ "content": linked("capabilities/gone") }),
    );
    assert!(codes(&later).is_empty(), "a concept written since is seen");
}

#[test]
fn a_pass_judges_against_its_own_view_of_the_page_and_sources() {
    let vault = folder(&[("wiki/plan.md", "on disk")]);
    let mut asked = request(&vault, "wiki/plan.md", &json!({ "content": GOOD }));
    asked.held = Some(HeldPageView {
        page: Some("held".to_string()),
        sources: vec!["sources/plan.pdf".to_string()],
    });
    let verdict = judge(&asked).unwrap().unwrap();
    assert!(verdict.ok, "{:?}", verdict.problems);
    assert_eq!(verdict.before.as_deref(), Some("held"));
}

#[test]
fn a_read_a_file_outside_the_wiki_and_an_unknowable_edit_give_no_verdict() {
    let vault = folder(&[]);
    let mut read = request(&vault, "wiki/plan.md", &json!({ "content": GOOD }));
    read.tool_kind = Some("read".to_string());
    assert!(judge(&read).unwrap().is_none());
    let note = request(&vault, "capabilities/x.md", &json!({ "content": GOOD }));
    assert!(judge(&note).unwrap().is_none());
    let mut elsewhere = request(&vault, "wiki/plan.md", &json!({ "content": GOOD }));
    elsewhere.file_path = Some("/elsewhere/wiki/plan.md".to_string());
    assert!(judge(&elsewhere).unwrap().is_none());
    let nothing = request(&vault, "wiki/plan.md", &json!({ "content": 3 }));
    assert!(judge(&nothing).unwrap().is_none());
}

#[test]
fn an_edit_that_spells_the_path_another_way_is_judged_on_the_same_page() {
    let vault = folder(&[("sources/plan.pdf", "pdf"), ("wiki/plan.md", GOOD)]);
    let input = json!({ "old_string": "A claim.", "new_string": "A sharper claim." });
    for page in ["/wiki/plan.md", "./wiki/plan.md", "wiki//./plan.md"] {
        let verdict = judge(&request(&vault, page, &input)).unwrap().unwrap();
        assert!(verdict.ok, "{page}: {:?}", verdict.problems);
        assert_eq!(verdict.path, "wiki/plan.md");
        assert_eq!(verdict.before.as_deref(), Some(GOOD));
    }
    let climbs = request(&vault, "wiki/../plan.md", &json!({ "content": GOOD }));
    assert!(judge(&climbs).unwrap().is_none());
}

#[test]
fn a_file_ending_in_capitals_is_read_by_its_own_name() {
    let vault = folder(&[("sources/plan.pdf", "pdf"), ("wiki/plan.MD", GOOD)]);
    let input = json!({ "old_string": "A claim.", "new_string": "A sharper claim." });
    let verdict = judge(&request(&vault, "wiki/plan.MD", &input))
        .unwrap()
        .unwrap();
    assert_eq!(verdict.path, "wiki/plan.MD");
    assert_eq!(verdict.before.as_deref(), Some(GOOD));
}

/// Both answers are the disk's: a macOS or Windows disk opens `Wiki/` as `wiki/`, a Linux one keeps
/// two folders.
#[test]
fn a_folder_in_another_letter_case_is_the_wiki_only_where_the_disk_opens_it_as_one() {
    let vault = folder(&[("sources/plan.pdf", "pdf"), ("wiki/plan.md", GOOD)]);
    let asked = request(&vault, "Wiki/plan.md", &json!({ "content": GOOD }));
    if vault.join("Wiki").exists() {
        assert_eq!(judge(&asked).unwrap().unwrap().path, "wiki/plan.md");
    } else {
        let refused = Err(PageJudgementError::NotTheWikiFolder);
        assert_eq!(judge(&asked).map(|_| ()), refused);
        fs::create_dir(vault.join("Wiki")).unwrap();
        assert_eq!(judge(&asked).map(|_| ()), refused);
    }
    let empty = folder(&[]);
    let first = request(&empty, "Wiki/plan.md", &json!({ "content": GOOD }));
    assert!(judge(&first).unwrap().is_none(), "nothing there to compare");
}

#[test]
fn a_folder_the_person_did_not_grant_is_refused_before_anything_is_read() {
    let vault = folder(&[("sources/plan.pdf", "pdf")]);
    let other = TestFolder::canonical("page-judgement-granted");
    let scope = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&*other));
    let asked = request(&vault, "wiki/plan.md", &json!({ "content": GOOD }));
    assert_eq!(
        judge(&asked).unwrap_err(),
        PageJudgementError::VaultRootNotGranted
    );
    drop(scope);
}

#[test]
fn a_page_that_is_not_text_is_unreadable_rather_than_new() {
    let vault = folder(&[]);
    fs::create_dir_all(vault.join("wiki")).unwrap();
    fs::write(vault.join("wiki/plan.md"), [0xff, 0xfe, 0x00]).unwrap();
    let asked = request(
        &vault,
        "wiki/plan.md",
        &json!({ "old_string": "a", "new_string": "b" }),
    );
    assert_eq!(
        judge(&asked).unwrap_err(),
        PageJudgementError::PageUnreadable
    );
}
