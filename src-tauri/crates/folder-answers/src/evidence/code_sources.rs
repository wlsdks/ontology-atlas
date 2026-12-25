use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use super::{ConceptCodeFolder, ConceptsOfCodeFolder, EvidenceReply, EvidenceRows};

/// The source every note has when no code folder is connected: the repository around the folder.
pub const AROUND: usize = 0;

/// Which source holds the code of each project, counted from [`AROUND`].
#[derive(Debug, Clone, Default)]
pub struct SourceChoice {
    by_project: HashMap<String, usize>,
    /// For a project `by_project` does not name.
    other: usize,
}

impl SourceChoice {
    /// `connected` holds the projects with a code folder of their own; every other one takes
    /// `other`.
    pub fn new(connected: HashMap<String, usize>, other: usize) -> Self {
        Self {
            by_project: connected,
            other,
        }
    }

    /// The first of `projects` with a code folder of its own decides.
    fn of<'a>(&self, projects: impl IntoIterator<Item = &'a str>) -> usize {
        projects
            .into_iter()
            .find_map(|project| self.by_project.get(project).copied())
            .unwrap_or(self.other)
    }
}

/// The source of each note by its slug.
pub(super) struct NoteSources<'a> {
    by_slug: HashMap<&'a str, usize>,
    /// For a note no project contains.
    loose: usize,
}

impl NoteSources<'_> {
    pub(super) fn of(&self, slug: &str) -> usize {
        self.by_slug.get(slug).copied().unwrap_or(self.loose)
    }
}

impl EvidenceRows {
    /// A concept takes the source of the projects that contain it, a project its own. One no project
    /// contains takes the folder's only project's, for a new concept is not listed yet, and
    /// otherwise the repository around the folder. O(concepts).
    pub(super) fn note_sources(&self, choice: &SourceChoice) -> NoteSources<'_> {
        let own_name = |id: &'_ Arc<str>| id.strip_prefix("project:").map(str::to_string);
        let mut projects = self
            .concepts
            .iter()
            .filter_map(|concept| own_name(&concept.id));
        let only = projects.next().filter(|_| projects.next().is_none());
        let loose = choice.of(only.as_deref());
        let by_slug = self
            .concepts
            .iter()
            .filter(|concept| concept.has_own_document)
            .filter_map(|concept| {
                let own = own_name(&concept.id);
                let containing = concept.project_ids.iter().map(|project| &**project);
                (own.is_some() || !concept.project_ids.is_empty()).then(|| {
                    (
                        &*concept.source,
                        choice.of(own.as_deref().into_iter().chain(containing)),
                    )
                })
            })
            .collect();
        NoteSources { by_slug, loose }
    }

    /// The source of the code of the note at `slug`.
    pub fn source_of(&self, slug: &str, choice: &SourceChoice) -> usize {
        self.note_sources(choice).of(slug)
    }

    /// The folder of every note's code, as `folder` answers for each source once: the one of a note no
    /// project contains, and the notes of every other source. O(notes).
    pub fn code_folders(
        &self,
        choice: &SourceChoice,
        folder: impl Fn(usize) -> ConceptCodeFolder,
    ) -> EvidenceReply {
        let sources = self.note_sources(choice);
        let mut apart: BTreeMap<usize, Vec<String>> = BTreeMap::new();
        for (slug, &source) in &sources.by_slug {
            if source != sources.loose {
                apart.entry(source).or_default().push((*slug).to_string());
            }
        }
        let named = |(source, mut slugs): (usize, Vec<String>)| {
            slugs.sort_unstable();
            ConceptsOfCodeFolder {
                folder: folder(source),
                slugs,
            }
        };
        EvidenceReply::CodeFolders {
            usual: folder(sources.loose),
            apart: apart.into_iter().map(named).collect(),
        }
    }

    /// The source of each note's code, by its path under the folder.
    pub fn sources_by_path(&self, choice: &SourceChoice) -> HashMap<String, usize> {
        let sources = self.note_sources(choice);
        self.notes
            .iter()
            .map(|note| (note.path.to_string(), sources.of(&note.slug)))
            .collect()
    }
}
