//! Which concept owns a file: the one whose `path`, or a contained element's `path`, shares the
//! file's slice folder; deepest match, then name order. None means the folder is off the map.
//!
//! Not built yet: every file is off the map in its own folder.

/// A concept on the map and one path it, or an element it contains, names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConceptPath {
    pub concept_id: String,
    /// Repository-relative, `/`-separated.
    pub path: String,
}

/// The place a file's workarounds count toward.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Owner {
    /// Null when no concept covers the folder.
    pub concept_id: Option<String>,
    /// The repository-relative folder the place stands for.
    pub folder: String,
}

/// The owner of one repository-relative file among the concepts' paths.
pub fn owner(file: &str, _concepts: &[ConceptPath]) -> Owner {
    let folder = file.rsplit_once('/').map_or("", |(folder, _)| folder);
    Owner {
        concept_id: None,
        folder: folder.to_string(),
    }
}
