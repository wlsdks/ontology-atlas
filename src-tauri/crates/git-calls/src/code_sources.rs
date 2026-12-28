//! Where the code a folder's notes cite is looked for: the code folder connected for a project, as
//! `project-sources.json` records it, or the repository around the folder for a project with none.
//! Another place is never searched for a folder that is connected and cannot be read now.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use folder_answers::evidence::{AROUND, CodeSource, ConceptCodeFolder, SourceChoice};
use project_source::{BindingsRead, read_source_bindings};

use super::repo::{RepositoryTop, find_repo_root, repository_around};
use super::runner::run_git;
use granted_vault::{GrantedSource, bound_inside_a_hidden_folder};

/// The sources of one folder, [`AROUND`] first, and the one each project takes.
pub struct CodeSources {
    pub sources: Vec<CodeSource>,
    pub choice: SourceChoice,
    /// Whether the first source is a repository, and not the folder itself for want of one.
    is_in_repository: bool,
    /// Whether a project is connected to the repository around the folder: the first source does not
    /// say so itself, as it stands for the projects without a folder too.
    is_around_connected: bool,
    /// The sources of a project connected to two folders: which holds its code is the person's to say.
    in_dispute: Vec<usize>,
}

impl CodeSources {
    /// The repository around a folder, whose top is `root`.
    pub fn around(top: &RepositoryTop) -> CodeSource {
        source(top.as_path(), false, true)
    }

    /// The sources of `vault`; fails when it is in no repository, or on a computer without Git.
    pub fn of(vault: &Path) -> Result<Self, String> {
        Ok(Self::beside(vault, &repository_around(vault)?))
    }

    /// [`Self::of`], where a folder in no repository is its own first source.
    pub fn of_any(vault: &Path) -> Self {
        Self::of(vault).unwrap_or_else(|_| Self::read(vault, None))
    }

    /// `around` is the repository `vault` is in. O(the binding file) and one short Git run for each
    /// connected folder.
    pub fn beside(vault: &Path, around: &RepositoryTop) -> Self {
        Self::read(vault, Some(around))
    }

    fn read(vault: &Path, repository: Option<&RepositoryTop>) -> Self {
        let around = repository.map_or(vault, RepositoryTop::as_path);
        let is_in_repository = repository.is_some();
        let mut sources = vec![source(around, false, true)];
        let bindings = match read_source_bindings(vault) {
            BindingsRead::Missing => Vec::new(),
            BindingsRead::Ok(bindings) => bindings,
            BindingsRead::UnsafePath | BindingsRead::Malformed | BindingsRead::Newer => {
                sources.push(source(Path::new(""), true, false));
                return Self {
                    sources,
                    choice: SourceChoice::new(HashMap::new(), AROUND + 1),
                    is_in_repository,
                    is_around_connected: false,
                    in_dispute: Vec::new(),
                };
            }
        };
        let mut by_project: HashMap<String, usize> = HashMap::new();
        let mut in_dispute = Vec::new();
        let mut is_around_connected = false;
        for binding in bindings {
            let named = Path::new(&binding.root_path);
            let mut found = repository_at(named).map_or_else(
                || source(named, true, false),
                |root| source(&root, true, true),
            );
            let is_second = by_project.contains_key(&binding.project_slug);
            if is_second {
                found.reached = false;
            }
            let is_around = found.reached && Path::new(&found.root) == around;
            let same = |held: &CodeSource| held.root == found.root && held.reached == found.reached;
            is_around_connected |= is_around;
            let at = if is_around {
                AROUND
            } else if let Some(at) = sources.iter().position(same) {
                at
            } else {
                sources.push(found);
                sources.len() - 1
            };
            if is_second {
                in_dispute.push(at);
            }
            by_project.insert(binding.project_slug, at);
        }
        Self {
            sources,
            choice: SourceChoice::new(by_project, AROUND),
            is_in_repository,
            is_around_connected,
            in_dispute,
        }
    }

    /// Whether a project is connected to the repository around the folder.
    pub fn is_around_connected(&self) -> bool {
        self.is_around_connected
    }

    /// The folder that source `at` is, for a concept whose code it holds.
    pub fn folder(&self, at: usize) -> ConceptCodeFolder {
        let Some(source) = self.sources.get(at) else {
            return ConceptCodeFolder::Unconnected;
        };
        let ready = |is_compared| ConceptCodeFolder::Ready {
            root: source.root.clone(),
            is_compared,
        };
        if !source.connected {
            return if self.is_in_repository {
                ready(true)
            } else {
                ConceptCodeFolder::Unconnected
            };
        }
        // The page and an agent can write the record, so a folder it names below a hidden one is not
        // read, as the code reader does not.
        let is_readable = GrantedSource::named(&source.root)
            .is_ok_and(|folder| !bound_inside_a_hidden_folder(&folder));
        if is_readable && !self.in_dispute.contains(&at) {
            ready(source.reached && self.is_in_repository)
        } else {
            ConceptCodeFolder::Unread
        }
    }

    /// The top of the repository `named` is, when it is one of the connected folders and can be
    /// read; the page names a folder, and only the record admits it.
    pub fn connected(&self, named: &str) -> Option<PathBuf> {
        self.reached_folders()
            .find(|root| *root == Path::new(named))
            .map(Path::to_path_buf)
    }

    /// The top of each repository that can be read now: the one around the folder, if any, and the
    /// connected ones.
    pub fn repositories(&self) -> impl Iterator<Item = &Path> {
        let around = self.sources.iter().take(usize::from(self.is_in_repository));
        around
            .map(|source| Path::new(&source.root))
            .chain(self.reached_folders())
    }

    /// The connected folders that can be read now.
    pub fn reached_folders(&self) -> impl Iterator<Item = &Path> {
        self.sources
            .iter()
            .filter(|source| source.connected && source.reached)
            .map(|source| Path::new(&source.root))
    }
}

fn source(root: &Path, connected: bool, reached: bool) -> CodeSource {
    CodeSource {
        root: root.to_string_lossy().into_owned(),
        connected,
        reached,
        cited: false,
    }
}

/// The granted folder `named`, when it is the top of a repository: a folder without Git dates
/// nothing.
fn repository_at(named: &Path) -> Option<PathBuf> {
    let folder = GrantedSource::named(&named.to_string_lossy())
        .ok()?
        .into_path();
    let top = find_repo_root(&folder).ok()??;
    (top == folder).then_some(top)
}

/// Whether a commit of the repository at `top` holds `path` or could: not a file Git is told to
/// ignore, and not one of a repository inside it.
pub fn can_be_committed(top: &Path, path: &str) -> bool {
    let kinds = ["--cached", "--others", "--exclude-standard"];
    let listed = run_git(top, &[&["ls-files"], &kinds[..], &["--", path]].concat());
    listed.is_ok_and(|run| run.success && !run.stdout.is_empty())
}
