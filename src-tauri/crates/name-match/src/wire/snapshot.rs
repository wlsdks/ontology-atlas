//! The open folder's names as the WebView sends them, one snapshot per revision: concepts as
//! positions and kind bytes, the documents the tree lists and the projects a palette ranks. Concept
//! `i` is position `i` of every concept array, document `j` of every document array; replies name
//! them, and the projects, by position.
//! Writer: `src/shared/lib/open-vault/encode-snapshot.ts`.
//!
//! Format, little-endian, version [`SNAPSHOT_FORMAT_VERSION`]: `u8` version, `u32` open id (0 asks
//! for a new open), `u32` concept, project id, document and project counts; one kind byte per
//! concept, then one per document; each project id; per concept its id, `u32` name count and names
//! (title first), summary, `u32` project count and positions in the project ids; per document its
//! slug, path, `u32` name count and names (title first), summary and `u32` tag count and tags; per
//! project its slug, name, English name,
//! description and category (each empty for none), its display names, tags and stack (each a `u32`
//! count and that many strings), its date in milliseconds as an `f64` (NaN for none) and a byte, 1
//! for a hub. A string is a `u32` byte length and UTF-8. A body is at most [`SNAPSHOT_BYTES_MAX`]
//! bytes. A later revision may come as a change of the one before it instead (`change.rs`).

use crate::document_filter::SearchDocument;
use crate::project_search::SearchProject;

pub const SNAPSHOT_FORMAT_VERSION: u8 = 4;

/// The largest snapshot body read. 20,000 synthetic concepts and as many documents encode to
/// 4.7 MB; 32 MiB leaves room for summaries several times longer. Decoding and preparing holds at
/// most 40 bytes for each byte of a body, whatever it lists (`tests/prepared_memory.rs`); near all
/// three caps the most measured was 0.5 GB, a million names that grow when normalised.
pub const SNAPSHOT_BYTES_MAX: usize = 32 * 1024 * 1024;
/// The most concepts and documents one body may hold together, and the most projects: ten times a
/// 20,000-file folder. A body of the size cap with only empty entries would otherwise index 2.8
/// million of them.
pub const SNAPSHOT_ENTRIES_MAX: usize = 200_000;
/// The most strings one body may hold, ids, names, summaries, slugs and paths together: each
/// becomes several allocations once prepared.
pub const SNAPSHOT_STRINGS_MAX: usize = 1_000_000;

/// A concept's kind; in a snapshot one byte, its position in [`NodeKind::ALL`] (TypeScript:
/// `NODE_KINDS`). `Other` is a kind the vault format does not name; `Unknown` a concept a relation
/// names and no file defines.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum NodeKind {
    Project,
    Domain,
    Capability,
    Element,
    Document,
    VaultReadme,
    Other,
    Unknown,
}

impl NodeKind {
    pub const ALL: [NodeKind; 8] = [
        NodeKind::Project,
        NodeKind::Domain,
        NodeKind::Capability,
        NodeKind::Element,
        NodeKind::Document,
        NodeKind::VaultReadme,
        NodeKind::Other,
        NodeKind::Unknown,
    ];

    /// The name the app gives the kind, which a search's kind filter names.
    pub fn as_str(self) -> &'static str {
        match self {
            NodeKind::Project => "project",
            NodeKind::Domain => "domain",
            NodeKind::Capability => "capability",
            NodeKind::Element => "element",
            NodeKind::Document => "document",
            NodeKind::VaultReadme => "vault-readme",
            NodeKind::Other => "other",
            NodeKind::Unknown => "unknown",
        }
    }

    /// The kind [`NodeKind::as_str`] names `name`, if any.
    pub fn from_name(name: &str) -> Option<NodeKind> {
        NodeKind::ALL.into_iter().find(|kind| kind.as_str() == name)
    }
}

/// The names of one revision. Every concept array has one entry per concept, every document
/// array one per document, `projects` one per project the palettes list.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct GraphSnapshot {
    pub node_ids: Vec<String>,
    pub node_kinds: Vec<NodeKind>,
    /// Every name search matches, the title first.
    pub node_names: Vec<Vec<String>>,
    pub node_summaries: Vec<String>,
    /// Positions in the project ids.
    pub node_projects: Vec<Vec<u32>>,
    pub project_ids: Vec<String>,
    pub document_kinds: Vec<NodeKind>,
    pub document_slugs: Vec<String>,
    pub document_paths: Vec<String>,
    /// The title first, then every `display_<locale>` value.
    pub document_names: Vec<Vec<String>>,
    /// The description, else the definition's first sentence, else empty.
    pub document_summaries: Vec<String>,
    pub document_tags: Vec<Vec<String>>,
    pub projects: Vec<SearchProject>,
}

impl GraphSnapshot {
    pub fn node_count(&self) -> usize {
        self.node_kinds.len()
    }

    pub fn document_count(&self) -> usize {
        self.document_kinds.len()
    }
}

/// One snapshot body: the snapshot and the open it continues (0 for a new one).
#[derive(Debug)]
pub struct SnapshotMessage {
    pub open_id: u32,
    pub snapshot: GraphSnapshot,
}

/// The body is over [`SNAPSHOT_BYTES_MAX`], of another version, cut short, longer than it says,
/// names a kind, project or text that is not there, or lists a concept in more projects than there
/// are.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SnapshotMalformed;

/// Reads a snapshot body in one pass, O(bytes). A count is never trusted beyond the bytes left,
/// so a forged count cannot reserve memory the body does not carry.
pub fn decode_snapshot(body: &[u8]) -> Result<SnapshotMessage, SnapshotMalformed> {
    if body.len() > SNAPSHOT_BYTES_MAX {
        return Err(SnapshotMalformed);
    }
    let mut reader = Reader {
        rest: body,
        strings_left: SNAPSHOT_STRINGS_MAX,
    };
    if reader.u8()? != SNAPSHOT_FORMAT_VERSION {
        return Err(SnapshotMalformed);
    }
    let open_id = reader.u32()?;
    let node_count = reader.count()?;
    let project_count = reader.count()?;
    let document_count = reader.count()?;
    let listed_count = reader.count()?;
    if node_count.saturating_add(document_count) > SNAPSHOT_ENTRIES_MAX
        || listed_count > SNAPSHOT_ENTRIES_MAX
    {
        return Err(SnapshotMalformed);
    }

    let node_kinds = reader.kinds(node_count)?;
    let document_kinds = reader.kinds(document_count)?;
    let mut project_ids = reader.vec(project_count, 4);
    for _ in 0..project_count {
        project_ids.push(reader.string()?);
    }
    let mut snapshot = GraphSnapshot {
        node_ids: reader.vec(node_count, 16),
        node_kinds,
        node_names: reader.vec(node_count, 16),
        node_summaries: reader.vec(node_count, 16),
        node_projects: reader.vec(node_count, 16),
        project_ids,
        document_kinds,
        ..GraphSnapshot::default()
    };
    for _ in 0..node_count {
        let row = reader.concept(project_count)?;
        snapshot.node_ids.push(row.id);
        snapshot.node_names.push(row.names);
        snapshot.node_summaries.push(row.summary);
        snapshot.node_projects.push(row.projects);
    }
    snapshot.document_slugs = reader.vec(document_count, 12);
    snapshot.document_paths = reader.vec(document_count, 12);
    snapshot.document_names = reader.vec(document_count, 12);
    snapshot.document_summaries = reader.vec(document_count, 12);
    snapshot.document_tags = reader.vec(document_count, 12);
    for _ in 0..document_count {
        let row = reader.document()?;
        snapshot.document_slugs.push(row.slug);
        snapshot.document_paths.push(row.path);
        snapshot.document_names.push(row.names);
        snapshot.document_summaries.push(row.summary);
        snapshot.document_tags.push(row.tags);
    }
    snapshot.projects = reader.vec(listed_count, PROJECT_BYTES_MIN);
    for _ in 0..listed_count {
        snapshot.projects.push(reader.project()?);
    }
    if !reader.rest.is_empty() {
        return Err(SnapshotMalformed);
    }
    Ok(SnapshotMessage { open_id, snapshot })
}

/// Five empty strings, three empty lists, the date and the hub byte.
pub(super) const PROJECT_BYTES_MIN: usize = 5 * 4 + 3 * 4 + 8 + 1;
/// The version, the open id and the four counts.
pub(super) const SNAPSHOT_HEAD_BYTES: usize = 1 + 5 * 4;

/// One concept's row, but for its kind byte.
pub(super) struct ConceptRow {
    pub id: String,
    pub names: Vec<String>,
    pub summary: String,
    /// Positions in the project ids.
    pub projects: Vec<u32>,
}

/// Reads a body front to back, never past its end.
pub(super) struct Reader<'a> {
    pub rest: &'a [u8],
    /// The strings the body may still hold.
    pub strings_left: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, length: usize) -> Result<&'a [u8], SnapshotMalformed> {
        let (taken, rest) = self
            .rest
            .split_at_checked(length)
            .ok_or(SnapshotMalformed)?;
        self.rest = rest;
        Ok(taken)
    }

    pub(super) fn u8(&mut self) -> Result<u8, SnapshotMalformed> {
        Ok(u8::from_le_bytes(self.array()?))
    }

    pub(super) fn u32(&mut self) -> Result<u32, SnapshotMalformed> {
        Ok(u32::from_le_bytes(self.array()?))
    }

    fn array<const N: usize>(&mut self) -> Result<[u8; N], SnapshotMalformed> {
        self.take(N)?.try_into().map_err(|_| SnapshotMalformed)
    }

    pub(super) fn count(&mut self) -> Result<usize, SnapshotMalformed> {
        usize::try_from(self.u32()?).map_err(|_| SnapshotMalformed)
    }

    /// A position below `limit`, as the `u32` it was written as.
    fn position(&mut self, limit: usize) -> Result<u32, SnapshotMalformed> {
        let position = self.u32()?;
        match usize::try_from(position) {
            Ok(index) if index < limit => Ok(position),
            _ => Err(SnapshotMalformed),
        }
    }

    pub(super) fn string(&mut self) -> Result<String, SnapshotMalformed> {
        self.strings_left = self.strings_left.checked_sub(1).ok_or(SnapshotMalformed)?;
        let length = self.count()?;
        let bytes = self.take(length)?;
        String::from_utf8(bytes.to_vec()).map_err(|_| SnapshotMalformed)
    }

    /// A `u32` count and that many strings.
    fn strings(&mut self) -> Result<Vec<String>, SnapshotMalformed> {
        let count = self.count()?;
        let mut strings = self.vec(count, 4);
        for _ in 0..count {
            strings.push(self.string()?);
        }
        Ok(strings)
    }

    /// `None` for an empty string.
    fn text(&mut self) -> Result<Option<String>, SnapshotMalformed> {
        Ok(Some(self.string()?).filter(|text| !text.is_empty()))
    }

    /// A concept in some of `project_count` projects, after its kind.
    pub(super) fn concept(
        &mut self,
        project_count: usize,
    ) -> Result<ConceptRow, SnapshotMalformed> {
        let id = self.string()?;
        let names = self.strings()?;
        let summary = self.string()?;
        let membership = self.count()?;
        if membership > project_count {
            return Err(SnapshotMalformed);
        }
        let mut projects = self.vec(membership, 4);
        for _ in 0..membership {
            projects.push(self.position(project_count)?);
        }
        Ok(ConceptRow {
            id,
            names,
            summary,
            projects,
        })
    }

    /// A document after its kind.
    pub(super) fn document(&mut self) -> Result<SearchDocument, SnapshotMalformed> {
        Ok(SearchDocument {
            slug: self.string()?,
            path: self.string()?,
            names: self.strings()?,
            summary: self.string()?,
            tags: self.strings()?,
        })
    }

    pub(super) fn project(&mut self) -> Result<SearchProject, SnapshotMalformed> {
        let slug = self.string()?;
        let name = self.string()?;
        let name_en = self.text()?;
        let description = self.text()?;
        let category = self.text()?;
        let display_names = self.strings()?;
        let tags = self.strings()?;
        let stack = self.strings()?;
        let updated_at_ms = f64::from_le_bytes(self.array()?);
        let is_hub = match self.u8()? {
            0 => false,
            1 => true,
            _ => return Err(SnapshotMalformed),
        };
        Ok(SearchProject {
            slug,
            name,
            name_en,
            display_names,
            description,
            tags,
            stack,
            category,
            updated_at_ms: updated_at_ms.is_finite().then_some(updated_at_ms),
            is_hub,
        })
    }

    fn kinds(&mut self, count: usize) -> Result<Vec<NodeKind>, SnapshotMalformed> {
        self.take(count)?.iter().copied().map(kind_of).collect()
    }

    pub(super) fn kind(&mut self) -> Result<NodeKind, SnapshotMalformed> {
        kind_of(self.u8()?)
    }

    /// Room for `count` items of at least `item_bytes` each, capped by what the body still holds.
    pub(super) fn vec<T>(&self, count: usize, item_bytes: usize) -> Vec<T> {
        Vec::with_capacity(count.min(self.rest.len() / item_bytes.max(1)))
    }
}

fn kind_of(byte: u8) -> Result<NodeKind, SnapshotMalformed> {
    NodeKind::ALL
        .get(usize::from(byte))
        .copied()
        .ok_or(SnapshotMalformed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn header(node_count: u32, project_count: u32, document_count: u32) -> Vec<u8> {
        header_with(node_count, project_count, document_count, 0)
    }

    fn header_with(nodes: u32, project_ids: u32, documents: u32, projects: u32) -> Vec<u8> {
        let mut body = vec![SNAPSHOT_FORMAT_VERSION];
        body.extend(0u32.to_le_bytes());
        for count in [nodes, project_ids, documents, projects] {
            body.extend(count.to_le_bytes());
        }
        body
    }

    fn string(body: &mut Vec<u8>, text: &str) {
        body.extend(u32::try_from(text.len()).unwrap().to_le_bytes());
        body.extend(text.as_bytes());
    }

    /// One concept of kind `unknown` named "Missing" in no project, one domain document, and one
    /// hub project with a tag and no date.
    fn small_body() -> Vec<u8> {
        let mut body = header_with(1, 0, 1, 1);
        body.push(NodeKind::Unknown as u8);
        body.push(NodeKind::Domain as u8);
        string(&mut body, "unknown:missing");
        body.extend(1u32.to_le_bytes());
        string(&mut body, "Missing");
        string(&mut body, "");
        body.extend(0u32.to_le_bytes());
        string(&mut body, "notes/a");
        string(&mut body, "notes/a.md");
        body.extend(1u32.to_le_bytes());
        string(&mut body, "A");
        string(&mut body, "About a");
        body.extend(1u32.to_le_bytes());
        string(&mut body, "notes");
        for text in ["shop", "Shop", "", "Sells", ""] {
            string(&mut body, text);
        }
        body.extend(0u32.to_le_bytes());
        body.extend(1u32.to_le_bytes());
        string(&mut body, "retail");
        body.extend(0u32.to_le_bytes());
        body.extend(f64::NAN.to_le_bytes());
        body.push(1);
        body
    }

    #[test]
    fn reads_concepts_of_kind_unknown_the_documents_and_the_projects() {
        let message = decode_snapshot(&small_body()).unwrap();
        assert_eq!(message.snapshot.node_kinds, [NodeKind::Unknown]);
        assert_eq!(message.snapshot.document_paths, ["notes/a.md"]);
        assert_eq!(message.snapshot.document_names, [vec!["A".to_string()]]);
        assert_eq!(message.snapshot.document_summaries, ["About a"]);
        assert_eq!(message.snapshot.document_tags, [vec!["notes".to_string()]]);
        assert_eq!(message.snapshot.document_kinds, [NodeKind::Domain]);
        assert_eq!(
            message.snapshot.projects,
            [SearchProject {
                slug: "shop".into(),
                name: "Shop".into(),
                description: Some("Sells".into()),
                tags: vec!["retail".into()],
                is_hub: true,
                ..SearchProject::default()
            }]
        );
    }

    #[test]
    fn a_kind_byte_is_its_position_in_the_table_and_unknown_is_seven() {
        for (position, kind) in NodeKind::ALL.iter().enumerate() {
            assert_eq!(*kind as usize, position);
        }
        assert_eq!(NodeKind::Unknown as u8, 7);
    }

    #[test]
    fn refuses_every_cut_short_body_trailing_bytes_and_another_version() {
        let body = small_body();
        for length in 0..body.len() {
            assert_eq!(
                decode_snapshot(&body[..length]).err(),
                Some(SnapshotMalformed),
                "a body cut at {length} bytes was read"
            );
        }
        let mut trailing = body.clone();
        trailing.push(0);
        let mut version = body.clone();
        version[0] = 1;
        let mut kind = body.clone();
        kind[21] = NodeKind::ALL.len() as u8;
        let mut hub = body.clone();
        *hub.last_mut().unwrap() = 2;
        for malformed in [trailing, version, kind, hub] {
            assert_eq!(decode_snapshot(&malformed).err(), Some(SnapshotMalformed));
        }
    }

    #[test]
    fn refuses_a_membership_in_a_project_that_is_not_there() {
        let mut body = header(1, 0, 0);
        body.push(NodeKind::Domain as u8);
        string(&mut body, "domain:a");
        body.extend(0u32.to_le_bytes());
        string(&mut body, "");
        body.extend(1u32.to_le_bytes());
        body.extend(0u32.to_le_bytes());
        assert_eq!(decode_snapshot(&body).err(), Some(SnapshotMalformed));
    }

    /// The writer lists each project of a concept once, so a longer list is no snapshot of a folder.
    #[test]
    fn refuses_a_concept_in_more_projects_than_there_are() {
        let in_projects = |members: &[u32]| {
            let mut body = header(1, 2, 0);
            body.push(NodeKind::Domain as u8);
            string(&mut body, "shop");
            string(&mut body, "ledger");
            string(&mut body, "domain:a");
            body.extend(0u32.to_le_bytes());
            string(&mut body, "");
            body.extend(u32::try_from(members.len()).unwrap().to_le_bytes());
            for member in members {
                body.extend(member.to_le_bytes());
            }
            body
        };
        assert!(decode_snapshot(&in_projects(&[1, 0])).is_ok());
        assert_eq!(
            decode_snapshot(&in_projects(&[0, 1, 0])).err(),
            Some(SnapshotMalformed)
        );
    }

    /// Each forged count claims `u32::MAX` items; the reader reserves room for what the bytes
    /// left can hold and refuses the body when they run out.
    #[test]
    fn a_forged_count_reserves_nothing_the_body_lacks() {
        let forged_headers = [
            header(u32::MAX, u32::MAX, u32::MAX),
            header(0, 0, u32::MAX),
            header(0, u32::MAX, 0),
            header_with(0, 0, 0, u32::MAX),
        ];
        for body in forged_headers {
            assert_eq!(decode_snapshot(&body).err(), Some(SnapshotMalformed));
        }
        let mut names = header(0, 0, 1);
        names.push(NodeKind::Document as u8);
        string(&mut names, "notes/a");
        string(&mut names, "notes/a.md");
        names.extend(u32::MAX.to_le_bytes());
        assert_eq!(decode_snapshot(&names).err(), Some(SnapshotMalformed));
        let reader = Reader {
            rest: &[0u8; 64],
            strings_left: 0,
        };
        assert!(reader.vec::<String>(usize::MAX, 4).capacity() <= 16);
    }

    #[test]
    fn refuses_a_body_over_the_size_limit_before_reading_it() {
        let mut body = header(0, 0, 0);
        assert!(decode_snapshot(&body).is_ok());
        // A well-formed body padded past the cap with one long summary is refused unread.
        body = header(1, 0, 0);
        body.push(NodeKind::Domain as u8);
        string(&mut body, "domain:a");
        body.extend(0u32.to_le_bytes());
        let summary = "a".repeat(SNAPSHOT_BYTES_MAX);
        string(&mut body, &summary);
        body.extend(0u32.to_le_bytes());
        assert!(body.len() > SNAPSHOT_BYTES_MAX);
        assert_eq!(decode_snapshot(&body).err(), Some(SnapshotMalformed));
        let fits = body.len() - SNAPSHOT_BYTES_MAX;
        let mut within = header(1, 0, 0);
        within.push(NodeKind::Domain as u8);
        string(&mut within, "domain:a");
        within.extend(0u32.to_le_bytes());
        string(&mut within, &summary[fits..]);
        within.extend(0u32.to_le_bytes());
        assert_eq!(within.len(), SNAPSHOT_BYTES_MAX);
        assert!(decode_snapshot(&within).is_ok());
    }

    /// Empty documents of 21 bytes each: one past the cap is refused before any is read, the cap
    /// itself is read.
    #[test]
    fn refuses_more_concepts_documents_and_projects_than_the_cap() {
        let documents = |count: usize| {
            let concepts = 1;
            let mut body = header(
                u32::try_from(concepts).unwrap(),
                0,
                u32::try_from(count - concepts).unwrap(),
            );
            body.push(NodeKind::Domain as u8);
            body.extend([0u8; 16]);
            body.extend(std::iter::repeat_n(0u8, 21 * (count - concepts)));
            body
        };
        let projects = |count: usize| {
            let mut body = header_with(0, 0, 0, u32::try_from(count).unwrap());
            body.extend(std::iter::repeat_n(0u8, PROJECT_BYTES_MIN * count));
            body
        };
        assert_eq!(
            decode_snapshot(&projects(SNAPSHOT_ENTRIES_MAX + 1)).err(),
            Some(SnapshotMalformed)
        );
        assert!(decode_snapshot(&documents(SNAPSHOT_ENTRIES_MAX)).is_ok());
        assert_eq!(
            decode_snapshot(&documents(SNAPSHOT_ENTRIES_MAX + 1)).err(),
            Some(SnapshotMalformed)
        );
    }

    /// One concept whose names are empty strings, 4 bytes each: a body within the byte cap that
    /// holds one string past the string cap is refused.
    #[test]
    fn refuses_more_strings_than_the_cap() {
        let names = |strings: usize| {
            // The id and the summary are strings too.
            let count = strings - 2;
            let mut body = header(1, 0, 0);
            body.push(NodeKind::Domain as u8);
            body.extend(0u32.to_le_bytes());
            body.extend(u32::try_from(count).unwrap().to_le_bytes());
            body.extend(std::iter::repeat_n(0u8, 4 * count));
            body.extend([0u8; 8]);
            body
        };
        assert!(decode_snapshot(&names(SNAPSHOT_STRINGS_MAX)).is_ok());
        let over = names(SNAPSHOT_STRINGS_MAX + 1);
        assert!(over.len() <= SNAPSHOT_BYTES_MAX);
        assert_eq!(decode_snapshot(&over).err(), Some(SnapshotMalformed));
    }

    #[test]
    fn an_empty_folder_is_a_snapshot_of_nothing() {
        let mut body = vec![SNAPSHOT_FORMAT_VERSION];
        body.extend(7u32.to_le_bytes());
        body.extend([0u8; 16]);
        let message = decode_snapshot(&body).unwrap();
        assert_eq!(message.open_id, 7);
        assert_eq!(message.snapshot, GraphSnapshot::default());
    }
}
