//! The TypeScript copy of the open-folder messages is generated from the Rust types by `ts-rs`
//! and committed; this test fails while the two differ. Regenerate with
//! `OPEN_VAULT_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml open_vault::bindings`.

use std::path::Path;

use open_folder::{
    ConceptRow, DocumentRow, FolderCensus, FolderFailure, FolderMessage, FrontmatterDiagnostic,
    FrontmatterValue, KeyedSplice, MapPosition, NotMappedAreas, ProjectRow as FolderProjectRow,
    ProjectTimeline, RelationRow, RelationType, RowsPart, SavedTime, SourceFileRow, Splice,
    TreeRow, TreeRowType, WalkNotice,
};
use ts_rs::{Config, TS};

use super::protocol::{OpenVaultError, OpenVaultIdentity, RequestKind, RequestStamp};
use super::search::desk::{
    DESK_LISTED_SOURCES_MAX, DESK_MEANING_MAX, DeskCitation, DeskClaim, DeskFound, DeskLead,
    DeskLeadReason, DeskListedSource, DeskMeaningPassage, DeskProgress, DeskSourceHit,
    QuestionDeskReply, QuestionDeskRequest,
};
use super::search::{
    DOCUMENT_BODIES_MAX, DocumentBodiesRequest, DocumentMark, DocumentSnippet, RankDocumentsReply,
    RankDocumentsRequest, RankedDocumentRow,
};
use super::search::{
    NameFilterList, NameFilterRequest, ProjectRow, ProjectSource, RankProjectsReply,
    RankProjectsRequest, SEARCH_LIMIT_MAX, SearchEvidence, SearchField, SearchReply, SearchRequest,
    SearchRow, SimilarTitleFound, SimilarTitleReply, SimilarTitleRequest,
};
use super::snapshot::typescript::{GraphSnapshotJson, NodeKindName, ProjectCard};
use super::snapshot::{
    NodeKind, SNAPSHOT_BYTES_MAX, SNAPSHOT_CHANGE_VERSION, SNAPSHOT_FORMAT_VERSION,
};

const BINDINGS: &str = "src/shared/lib/open-vault/open-vault-protocol.ts";
const WRITE_ENV: &str = "OPEN_VAULT_WRITE_BINDINGS";

fn declaration<T: TS>(config: &Config) -> String {
    format!(
        "{}export {}\n",
        T::docs().unwrap_or_default(),
        T::decl(config)
    )
}

fn kind_table<K: serde::Serialize>(name: &str, kind_type: &str, kinds: &[K]) -> String {
    let names: Vec<String> = kinds
        .iter()
        .map(|kind| serde_json::to_string(kind).unwrap())
        .collect();
    format!(
        "/** A kind's byte in a snapshot is its position here. */\nexport const {name}: readonly {kind_type}[] = [{}];\n",
        names.join(", ")
    )
}

fn generated_bindings() -> String {
    let config = Config::new();
    [
        format!(
            "// Generated from `src-tauri/src/open_vault/` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml open_vault::bindings`.\n"
        ),
        declaration::<OpenVaultIdentity>(&config),
        declaration::<RequestStamp>(&config),
        declaration::<RequestKind>(&config),
        declaration::<OpenVaultError>(&config),
        declaration::<NodeKindName>(&config),
        declaration::<ProjectCard>(&config),
        declaration::<GraphSnapshotJson>(&config),
        format!("export const SNAPSHOT_FORMAT_VERSION = {SNAPSHOT_FORMAT_VERSION};\n"),
        format!(
            "/** The first byte of a change, which no whole snapshot starts with. */\nexport const SNAPSHOT_CHANGE_VERSION = {SNAPSHOT_CHANGE_VERSION};\n"
        ),
        format!("export const SNAPSHOT_BYTES_MAX = {SNAPSHOT_BYTES_MAX};\n"),
        kind_table("NODE_KINDS", "NodeKind", &NodeKind::ALL.map(NodeKind::as_str)),
        declaration::<SearchRequest>(&config),
        declaration::<SearchField>(&config),
        declaration::<SearchEvidence>(&config),
        declaration::<SearchRow>(&config),
        declaration::<SearchReply>(&config),
        format!("export const SEARCH_LIMIT_MAX = {SEARCH_LIMIT_MAX};\n"),
        declaration::<NameFilterList>(&config),
        declaration::<NameFilterRequest>(&config),
        declaration::<SimilarTitleRequest>(&config),
        declaration::<SimilarTitleFound>(&config),
        declaration::<SimilarTitleReply>(&config),
        declaration::<RankProjectsRequest>(&config),
        declaration::<ProjectSource>(&config),
        declaration::<ProjectRow>(&config),
        declaration::<RankProjectsReply>(&config),
        declaration::<FolderMessage>(&config),
        declaration::<FolderFailure>(&config),
        declaration::<RowsPart>(&config),
        declaration::<Splice<TreeRow>>(&config),
        declaration::<KeyedSplice<TreeRow>>(&config),
        declaration::<SavedTime>(&config),
        declaration::<DocumentRow>(&config),
        declaration::<FrontmatterValue>(&config),
        declaration::<FrontmatterDiagnostic>(&config),
        declaration::<NotMappedAreas>(&config),
        declaration::<ConceptRow>(&config),
        declaration::<RelationRow>(&config),
        declaration::<RelationType>(&config),
        declaration::<FolderCensus>(&config),
        declaration::<FolderProjectRow>(&config),
        declaration::<ProjectTimeline>(&config),
        declaration::<MapPosition>(&config),
        declaration::<SourceFileRow>(&config),
        declaration::<TreeRow>(&config),
        declaration::<TreeRowType>(&config),
        declaration::<WalkNotice>(&config),
        declaration::<DocumentBodiesRequest>(&config),
        declaration::<RankDocumentsRequest>(&config),
        declaration::<DocumentMark>(&config),
        declaration::<DocumentSnippet>(&config),
        declaration::<RankedDocumentRow>(&config),
        declaration::<RankDocumentsReply>(&config),
        format!("export const DOCUMENT_BODIES_MAX = {DOCUMENT_BODIES_MAX};\n"),
        declaration::<DeskListedSource>(&config),
        declaration::<DeskMeaningPassage>(&config),
        declaration::<QuestionDeskRequest>(&config),
        declaration::<DeskProgress>(&config),
        declaration::<DeskCitation>(&config),
        declaration::<DeskClaim>(&config),
        declaration::<DeskSourceHit>(&config),
        declaration::<DeskLeadReason>(&config),
        declaration::<DeskLead>(&config),
        declaration::<DeskFound>(&config),
        declaration::<QuestionDeskReply>(&config),
        format!("export const DESK_MEANING_MAX = {DESK_MEANING_MAX};\n"),
        format!("export const DESK_LISTED_SOURCES_MAX = {DESK_LISTED_SOURCES_MAX};\n"),
    ]
    .join("\n")
    .lines()
    .map(|line| format!("{}\n", line.trim_end()))
    .collect()
}

#[test]
fn the_committed_typescript_bindings_match_the_rust_types() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join(BINDINGS);
    let generated = generated_bindings();
    if std::env::var_os(WRITE_ENV).is_some() {
        std::fs::write(&path, &generated).unwrap();
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml open_vault::bindings`"
    );
}
