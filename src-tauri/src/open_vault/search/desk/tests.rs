use std::sync::Mutex;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;

use super::*;
use crate::open_vault::protocol::OpenVaultIdentity;
use crate::open_vault::snapshot::{GraphSnapshot, NodeKind, SnapshotMessage};
use crate::test_folder::TestFolder;
use crate::vault::grants::EnforcedScope;

const REFUND: &str = "---\ntitle: Refund\nsource_hash:\n  sources/refund.md: abc\n---\n## Facts\n- Refund approval restores stock. [[src:sources/refund.md#l2]]\n";
const NOTES: &str = "---\ntitle: Notes\n---\n## Facts\n- Stock counts run nightly.\n";
const SOURCE: &str = "# Refund\nRefund approval restores stock.\n";
/// A moment long after every file in a test was written, so each read is kept.
const LATER_NS: i128 = i128::MAX / 2;

struct Folder {
    folder: TestFolder,
    _scope: EnforcedScope,
}

impl Folder {
    fn new() -> Self {
        let folder = TestFolder::canonical("question-desk");
        let vault = folder.join("vault");
        std::fs::create_dir_all(vault.join("wiki")).unwrap();
        std::fs::create_dir_all(vault.join("sources")).unwrap();
        std::fs::write(vault.join("wiki/refund.md"), REFUND).unwrap();
        std::fs::write(vault.join("wiki/notes.md"), NOTES).unwrap();
        std::fs::write(vault.join("sources/refund.md"), SOURCE).unwrap();
        std::fs::write(vault.join("sources/blank.md"), "").unwrap();
        Self {
            _scope: EnforcedScope::granting(std::slice::from_ref(&vault)),
            folder,
        }
    }

    fn root(&self) -> String {
        self.folder.join("vault").to_string_lossy().to_string()
    }

    fn mtime(&self, path: &str) -> f64 {
        let modified = std::fs::metadata(self.folder.join("vault").join(path))
            .unwrap()
            .modified()
            .unwrap();
        let since = modified.duration_since(std::time::UNIX_EPOCH).unwrap();
        answer_format::number::nearest(u64::try_from(since.as_millis()).unwrap())
    }
}

fn opened(vaults: &OpenVaults) -> OpenVaultIdentity {
    let paths = ["wiki/refund.md", "wiki/notes.md", "README.md"];
    let snapshot = GraphSnapshot {
        document_kinds: vec![NodeKind::Other; paths.len()],
        document_slugs: paths
            .iter()
            .map(|path| path.trim_end_matches(".md").to_string())
            .collect(),
        document_paths: paths.iter().map(ToString::to_string).collect(),
        document_names: vec![
            vec!["Refund".into()],
            vec!["Notes".into()],
            vec!["Read me".into()],
        ],
        document_summaries: vec![String::new(); paths.len()],
        document_tags: vec![Vec::new(); paths.len()],
        ..GraphSnapshot::default()
    };
    vaults
        .accept_snapshot(
            "main",
            &SnapshotMessage {
                open_id: 0,
                snapshot,
            },
        )
        .unwrap()
}

fn request(
    folder: &Folder,
    identity: OpenVaultIdentity,
    number: u32,
    question: Option<&str>,
) -> QuestionDeskRequest {
    QuestionDeskRequest {
        stamp: RequestStamp {
            open_id: identity.open_id,
            revision: identity.revision,
            request: number,
        },
        root_path: folder.root(),
        // The two wiki pages, not the read-me.
        pages: STANDARD.encode([0b011]),
        read: None,
        sources: vec![
            DeskListedSource {
                path: "sources/refund.md".into(),
                bytes: 40.0,
                mtime: folder.mtime("sources/refund.md"),
            },
            DeskListedSource {
                path: "sources/blank.md".into(),
                bytes: 0.0,
                mtime: folder.mtime("sources/blank.md"),
            },
            DeskListedSource {
                path: "sources/gone.md".into(),
                bytes: 1.0,
                mtime: 1.0,
            },
        ],
        question: question.map(str::to_string),
        meaning: None,
    }
}

fn answered(
    vaults: &OpenVaults,
    desks: &QuestionDesks,
    asked: &QuestionDeskRequest,
    progress: &Mutex<Vec<u32>>,
) -> Result<QuestionDeskReply, OpenVaultError> {
    bounded_request(asked)?;
    let (names, cancellation) = vaults.begin_request("main", asked.stamp, asked.request_kind())?;
    let folder = desks.folder("main", &asked.root_path)?;
    answer_desk(&names, asked, &folder, &cancellation, LATER_NS, &|landed| {
        progress.lock().unwrap().push(landed.read);
    })
}

#[test]
fn a_question_reads_its_pages_and_sources_in_rust_and_answers_rows() {
    let folder = Folder::new();
    let vaults = OpenVaults::default();
    let desks = QuestionDesks::default();
    let identity = opened(&vaults);
    let progress = Mutex::new(Vec::new());
    let read = answered(
        &vaults,
        &desks,
        &request(&folder, identity, 1, None),
        &progress,
    )
    .unwrap();
    assert_eq!(read.found, None);
    assert_eq!(
        (
            read.planned_sources,
            read.unreadable_sources,
            read.changed_sources
        ),
        (3, 2, 0)
    );
    assert_eq!(
        desks.folder("main", &folder.root()).unwrap().kept_counts(),
        (2, 2)
    );
    assert_eq!(progress.lock().unwrap().last(), Some(&3));

    let reply = answered(
        &vaults,
        &desks,
        &request(&folder, identity, 2, Some("refund stock")),
        &progress,
    )
    .unwrap();
    let found = reply.found.unwrap();
    assert_eq!(found.read_pages, 2);
    assert_eq!(found.terms, ["refund", "stock"]);
    let DeskLead::Claim {
        key,
        claim,
        reason,
        pieces,
    } = &found.leads[0]
    else {
        panic!("a claim first: {:?}", found.leads)
    };
    assert_eq!(key, "claim:wiki/refund:2");
    assert_eq!(pieces, &["refund", "stock"]);
    assert_eq!(
        (claim.page_title.as_str(), claim.line, *reason),
        ("Refund", 2, DeskLeadReason::Words)
    );
    assert_eq!(
        claim
            .recorded_hashes
            .get("sources/refund.md")
            .map(String::as_str),
        Some("abc")
    );
    assert_eq!(
        serde_json::to_value(&found.leads[0]).unwrap()["kind"],
        "claim"
    );
}

#[test]
fn a_source_whose_time_differs_from_the_listing_is_left_out_as_changed() {
    let folder = Folder::new();
    let vaults = OpenVaults::default();
    let desks = QuestionDesks::default();
    let identity = opened(&vaults);
    let mut asked = request(&folder, identity, 1, Some("refund"));
    asked.sources[0].mtime -= 1000.0;
    let reply = answered(&vaults, &desks, &asked, &Mutex::new(Vec::new())).unwrap();
    assert_eq!(reply.changed_sources, 1);
    let found = reply.found.unwrap();
    assert!(
        found
            .leads
            .iter()
            .all(|lead| matches!(lead, DeskLead::Claim { .. }))
    );
}

#[test]
fn a_page_the_library_has_not_read_is_left_out_and_not_counted() {
    let folder = Folder::new();
    let vaults = OpenVaults::default();
    let desks = QuestionDesks::default();
    let identity = opened(&vaults);
    let mut asked = request(&folder, identity, 1, Some("refund"));
    asked.read = Some(STANDARD.encode([0b010]));
    let found = answered(&vaults, &desks, &asked, &Mutex::new(Vec::new()))
        .unwrap()
        .found
        .unwrap();
    assert_eq!(found.read_pages, 1);
    assert!(
        found
            .leads
            .iter()
            .all(|lead| !matches!(lead, DeskLead::Claim { .. }))
    );
}

#[test]
fn a_request_past_a_bound_or_with_the_wrong_bits_is_refused_before_any_read() {
    let folder = Folder::new();
    let vaults = OpenVaults::default();
    let desks = QuestionDesks::default();
    let identity = opened(&vaults);
    let progress = Mutex::new(Vec::new());
    let mut long = request(
        &folder,
        identity,
        1,
        Some(&"a".repeat(NAME_QUERY_BYTES_MAX as usize + 1)),
    );
    assert_eq!(
        answered(&vaults, &desks, &long, &progress),
        Err(OpenVaultError::SearchMalformed)
    );
    long.question = Some("refund".into());
    long.meaning = Some(vec![
        DeskMeaningPassage {
            path: "a".into(),
            line_start: 1.0,
            line_end: 1.0,
            score: 1.0
        };
        DESK_MEANING_MAX as usize + 1
    ]);
    assert_eq!(
        answered(&vaults, &desks, &long, &progress),
        Err(OpenVaultError::SearchMalformed)
    );
    let mut bits = request(&folder, identity, 2, Some("refund"));
    bits.pages = STANDARD.encode([1, 0]);
    assert_eq!(
        answered(&vaults, &desks, &bits, &progress),
        Err(OpenVaultError::SearchMalformed)
    );
    assert!(progress.lock().unwrap().is_empty());
}

/// Refused as an open of the same folder is: `vault-root-not-granted`, and `read-failed` for a
/// folder that is not there.
#[test]
fn a_folder_without_a_grant_is_refused() {
    let folder = Folder::new();
    let vaults = OpenVaults::default();
    let desks = QuestionDesks::default();
    let identity = opened(&vaults);
    let mut asked = request(&folder, identity, 1, Some("refund"));
    asked.root_path = folder.folder.to_string_lossy().to_string();
    assert_eq!(
        answered(&vaults, &desks, &asked, &Mutex::new(Vec::new())),
        Err(OpenVaultError::VaultRootNotGranted)
    );
    let mut missing = request(&folder, identity, 2, Some("refund"));
    missing.root_path = folder
        .folder
        .join("elsewhere")
        .to_string_lossy()
        .to_string();
    assert_eq!(
        answered(&vaults, &desks, &missing, &Mutex::new(Vec::new())),
        Err(OpenVaultError::VaultRootNotGranted)
    );
}

#[test]
fn a_newer_question_cancels_an_older_one_but_not_a_read() {
    let folder = Folder::new();
    let vaults = OpenVaults::default();
    let identity = opened(&vaults);
    let stamp = |request| RequestStamp {
        open_id: identity.open_id,
        revision: identity.revision,
        request,
    };
    let (_, older) = vaults
        .begin_request("main", stamp(1), RequestKind::Desk)
        .unwrap();
    let (_, read) = vaults
        .begin_request("main", stamp(1), RequestKind::DeskRead)
        .unwrap();
    vaults
        .begin_request("main", stamp(2), RequestKind::Desk)
        .unwrap();
    assert!(older.is_cancelled());
    assert!(!read.is_cancelled());
    let _ = folder;
}
