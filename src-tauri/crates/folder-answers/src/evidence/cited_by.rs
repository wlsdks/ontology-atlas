use std::collections::{HashMap, HashSet};

use open_folder::DocumentRow;

use super::{CodeFacts, EvidenceReply, EvidenceRows, position};

/// For each of `paths`, the capabilities that cite it or a folder it lies in; with `project`, only
/// the ones that project's note names, itself or by their domain. A commit names a file as it was
/// then, so one that `code` says commits moved is cited under every name it had. O(notes + path
/// length).
pub fn cited_by(
    rows: &EvidenceRows,
    code: &[CodeFacts],
    paths: &[String],
    project: Option<&str>,
) -> EvidenceReply {
    let cited = rows.cited_paths();
    let scope = project.map(|project| ProjectScope::of(rows, project));
    let mut citing: HashMap<String, Vec<u32>> = HashMap::new();
    for (at, note) in rows.notes.iter().enumerate() {
        if !has_kind(note, "capability") || scope.as_ref().is_some_and(|scope| !scope.holds(note)) {
            continue;
        }
        let written = cited.cited_by(&note.slug, &note.frontmatter);
        let later = |path: &String| {
            let names = code.iter().flat_map(|code| code.later_names(path));
            names.cloned().collect::<Vec<_>>()
        };
        let later: Vec<String> = written.iter().flat_map(later).collect();
        for path in written.iter().chain(&later) {
            let path = path.strip_prefix("./").unwrap_or(path);
            let path = path.strip_suffix('/').unwrap_or(path);
            if path.is_empty() {
                continue;
            }
            let capabilities = citing.entry(path.to_string()).or_default();
            // Two spellings of one path in one note.
            if capabilities.last() != Some(&position(at)) {
                capabilities.push(position(at));
            }
        }
    }
    let of_path = |path: &String| {
        let mut found: Vec<u32> = Vec::new();
        for named in std::iter::once(&**path).chain(folders_over(path).rev()) {
            let Some(capabilities) = citing.get(named) else {
                continue;
            };
            for capability in capabilities {
                if !found.contains(capability) {
                    found.push(*capability);
                }
            }
        }
        found
    };
    EvidenceReply::CitedBy {
        capabilities: paths.iter().map(of_path).collect(),
    }
}

/// The folders that hold `path`, the deepest first; the top of its repository is none of them. The one
/// walk by which a file belongs to a concept, whether a capability cites it here or a concept's own
/// `path:` holds it (`file_concepts.rs`).
pub(super) fn folders_over(path: &str) -> impl DoubleEndedIterator<Item = &str> {
    let named = |(slash, _): (usize, _)| path.get(..slash).filter(|folder| !folder.is_empty());
    path.rmatch_indices('/').filter_map(named)
}

fn has_kind(note: &DocumentRow, kind: &str) -> bool {
    note.frontmatter.text("kind") == Some(kind)
}

/// The domains and capabilities a project's note names.
struct ProjectScope<'a> {
    domains: HashSet<&'a str>,
    capabilities: HashSet<&'a str>,
}

impl<'a> ProjectScope<'a> {
    fn of(rows: &'a EvidenceRows, project: &str) -> Self {
        let owner = rows.notes.iter().find(|note| &*note.slug == project);
        let named = |key: &str| -> HashSet<&'a str> {
            owner
                .and_then(|note| note.frontmatter.list(key))
                .unwrap_or_default()
                .iter()
                .map(String::as_str)
                .collect()
        };
        let (mut domains, mut capabilities) = (named("domains"), named("capabilities"));
        let contained = named("contains");
        for note in &rows.notes {
            if !contained.contains(&*note.slug) {
                continue;
            }
            if has_kind(note, "domain") {
                domains.insert(&note.slug);
            } else if has_kind(note, "capability") {
                capabilities.insert(&note.slug);
            }
        }
        Self {
            domains,
            capabilities,
        }
    }

    fn holds(&self, note: &DocumentRow) -> bool {
        self.capabilities.contains(&*note.slug)
            || note
                .frontmatter
                .text("domain")
                .is_some_and(|domain| self.domains.contains(domain))
    }
}
