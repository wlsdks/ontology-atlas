use std::path::PathBuf;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;

use super::{
    DOCUMENT_BODIES_MAX, DocumentBodiesRequest, RankDocumentsReply, RankDocumentsRequest,
    bounded_request, rank_documents,
};
use crate::open_vault::OpenVaults;
use crate::open_vault::protocol::{OpenVaultError, OpenVaultIdentity, RequestKind, RequestStamp};
use crate::open_vault::search::NAME_QUERY_BYTES_MAX;
use crate::open_vault::snapshot::{GraphSnapshot, NodeKind, SnapshotMessage};
use crate::test_folder::TestFolder;
use crate::vault::grants::EnforcedScope;

/// Documents as path, title and summary; the slug is the path without `.md`.
fn snapshot(documents: &[(&str, &str, &str)]) -> GraphSnapshot {
    GraphSnapshot {
        document_kinds: vec![NodeKind::Other; documents.len()],
        document_slugs: documents
            .iter()
            .map(|(path, _, _)| path.trim_end_matches(".md").to_string())
            .collect(),
        document_paths: documents
            .iter()
            .map(|(path, _, _)| path.to_string())
            .collect(),
        document_names: documents
            .iter()
            .map(|(_, title, _)| vec![title.to_string()])
            .collect(),
        document_summaries: documents
            .iter()
            .map(|(_, _, summary)| summary.to_string())
            .collect(),
        document_tags: vec![Vec::new(); documents.len()],
        ..GraphSnapshot::default()
    }
}

fn opened(vaults: &OpenVaults, graph: GraphSnapshot) -> OpenVaultIdentity {
    vaults
        .accept_snapshot(
            "main",
            &SnapshotMessage {
                open_id: 0,
                snapshot: graph,
            },
        )
        .unwrap()
}

fn request(identity: OpenVaultIdentity, number: u32, query: &str) -> RankDocumentsRequest {
    RankDocumentsRequest {
        stamp: RequestStamp {
            open_id: identity.open_id,
            revision: identity.revision,
            request: number,
        },
        query: query.into(),
        limit: 15,
        kept: None,
        bodies: None,
    }
}

fn ask(
    vaults: &OpenVaults,
    asked: &RankDocumentsRequest,
) -> Result<RankDocumentsReply, OpenVaultError> {
    bounded_request(asked)?;
    let (names, cancellation) = vaults.begin_request("main", asked.stamp, asked.request_kind())?;
    rank_documents(&names, asked, &cancellation)
}

fn paths(reply: &RankDocumentsReply, graph: &GraphSnapshot) -> Vec<String> {
    reply
        .rows
        .iter()
        .map(|row| graph.document_paths[row.document as usize].clone())
        .collect()
}

const NOTES: [(&str, &str, &str); 4] = [
    ("notes/ledger.md", "Ledger", "Closes the books"),
    ("notes/order.md", "Order notes", ""),
    ("guides/month.md", "Month end", "How the ledger is settled"),
    (".hidden/notes.md", "Hidden", ""),
];

/// A folder holding the files of [`NOTES`], one of them a link out of it, granted to this thread.
struct GrantedFolder {
    folder: TestFolder,
    vault: PathBuf,
    _scope: EnforcedScope,
}

fn granted_folder() -> GrantedFolder {
    let folder = TestFolder::canonical("documents-palette");
    let vault = folder.join("vault");
    for (path, body) in [
        (
            "notes/ledger.md",
            "---\ntitle: Ledger\n---\nThe ledger close runs at midnight.",
        ),
        ("notes/order.md", "Orders reach the ledger close."),
        (".hidden/notes.md", "ledger close in a dot folder"),
    ] {
        let file = vault.join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, body).unwrap();
    }
    let outside = folder.join("outside.md");
    std::fs::write(&outside, "ledger close outside the folder").unwrap();
    std::fs::create_dir_all(vault.join("guides")).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(&outside, vault.join("guides/month.md")).unwrap();
    let scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    GrantedFolder {
        folder,
        vault,
        _scope: scope,
    }
}

#[test]
fn names_answer_without_reading_any_file() {
    let vaults = OpenVaults::default();
    let graph = snapshot(&NOTES);
    let identity = opened(&vaults, graph.clone());

    let reply = ask(&vaults, &request(identity, 1, "ledger")).unwrap();

    assert_eq!(
        paths(&reply, &graph),
        ["notes/ledger.md", "guides/month.md"]
    );
    // The title at its start and the slug.
    assert_eq!(reply.rows[0].score, 125.0);
    assert!(reply.rows.iter().all(|row| row.body.is_none()));
}

/// The text is read in Rust, inside the granted folder only: a dot folder and a link that leaves
/// the folder rank by their names alone, and the page sends positions, never paths.
#[test]
fn bodies_are_read_inside_the_granted_folder_only() {
    let granted = granted_folder();
    let vaults = OpenVaults::default();
    let graph = snapshot(&NOTES);
    let identity = opened(&vaults, graph.clone());
    let mut asked = request(identity, 1, "ledger close");
    asked.bodies = Some(DocumentBodiesRequest {
        root_path: granted.vault.to_string_lossy().into_owned(),
        documents: vec![0, 1, 2, 3],
    });

    let reply = ask(&vaults, &asked).unwrap();

    assert_eq!(paths(&reply, &graph), ["notes/ledger.md", "notes/order.md"]);
    let order = reply.rows[1].body.as_ref().unwrap();
    assert_eq!(order.text, "Orders reach the ledger close.");
    assert_eq!((order.mark.start, order.mark.end), (17, 29));
    let ledger = reply.rows[0].body.as_ref().unwrap();
    assert_eq!(ledger.text, "The ledger close runs at midnight.");
}

/// Refused as an open of the same folder is: `vault-root-not-granted`, and `read-failed` for a
/// folder that is not there.
#[test]
fn a_folder_without_a_grant_is_refused() {
    let granted = granted_folder();
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, snapshot(&NOTES));
    let mut asked = request(identity, 1, "ledger");
    asked.bodies = Some(DocumentBodiesRequest {
        root_path: granted.folder.to_string_lossy().into_owned(),
        documents: vec![0],
    });
    assert_eq!(
        ask(&vaults, &asked),
        Err(OpenVaultError::VaultRootNotGranted)
    );

    let mut missing = request(identity, 2, "ledger");
    missing.bodies = Some(DocumentBodiesRequest {
        root_path: granted
            .folder
            .join("elsewhere")
            .to_string_lossy()
            .into_owned(),
        documents: vec![0],
    });
    assert_eq!(
        ask(&vaults, &missing),
        Err(OpenVaultError::VaultRootNotGranted)
    );
}

#[test]
fn each_limit_is_refused_before_any_work() {
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, snapshot(&NOTES));
    let long = request(identity, 1, &"a".repeat(NAME_QUERY_BYTES_MAX as usize + 1));
    let mut bodies = request(identity, 3, "a");
    bodies.bodies = Some(DocumentBodiesRequest {
        root_path: String::new(),
        documents: (0..=DOCUMENT_BODIES_MAX).collect(),
    });
    let mut short_bits = request(identity, 4, "a");
    short_bits.kept = Some(STANDARD.encode([0b1111, 0]));

    for refused in [long, bodies, short_bits] {
        assert_eq!(ask(&vaults, &refused), Err(OpenVaultError::SearchMalformed));
    }
}

#[test]
fn only_the_kept_documents_are_ranked() {
    let vaults = OpenVaults::default();
    let graph = snapshot(&NOTES);
    let identity = opened(&vaults, graph.clone());
    let mut asked = request(identity, 1, "ledger");
    asked.kept = Some(STANDARD.encode([0b0100]));

    assert_eq!(
        paths(&ask(&vaults, &asked).unwrap(), &graph),
        ["guides/month.md"]
    );
}

/// Names and bodies are numbered apart, so the bodies of an older keystroke never cancel the
/// names of a newer one, and a newer request of a kind cancels the older one of that kind.
#[test]
fn names_and_bodies_cancel_only_their_own_kind() {
    let vaults = OpenVaults::default();
    let identity = opened(&vaults, snapshot(&NOTES));
    let stamp = |request| RequestStamp {
        open_id: identity.open_id,
        revision: identity.revision,
        request,
    };
    let (_, older_names) = vaults
        .begin_request("main", stamp(1), RequestKind::Documents)
        .unwrap();
    let (_, bodies) = vaults
        .begin_request("main", stamp(2), RequestKind::DocumentBodies)
        .unwrap();
    assert!(!older_names.is_cancelled());
    vaults
        .begin_request("main", stamp(3), RequestKind::Documents)
        .unwrap();
    assert!(older_names.is_cancelled());
    assert!(!bodies.is_cancelled());
}
