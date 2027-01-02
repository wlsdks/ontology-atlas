//! A repository held in memory, answering as the app's reads of a connected one do: the crate's
//! own tests and the program behind the browser tests scan one.

use std::collections::BTreeMap;

use crate::projection::project;
use crate::read_scope::{ReadClass, is_denied_name, list_class, read_class};
use crate::source::{AgentFileSource, EntryKind, FolderEntry, Refusal, SourceText};

#[derive(Debug, Clone, Default)]
pub struct FileTree {
    /// Each file's text as it would stand on disk, by its path.
    pub files: BTreeMap<String, String>,
    /// Paths that answer with a code instead, as a file the app may not open does.
    pub refused: BTreeMap<String, String>,
}

impl FileTree {
    /// What stands below `path`, as paths relative to it. O(log files) to start, then one step each.
    fn below<'a>(&'a self, path: &str) -> impl Iterator<Item = &'a str> + use<'a> {
        let prefix = if path.is_empty() {
            String::new()
        } else {
            format!("{path}/")
        };
        self.files
            .range(prefix.clone()..)
            .map_while(move |(file, _)| file.strip_prefix(prefix.as_str()))
    }

    fn is_folder(&self, path: &str) -> bool {
        path.is_empty() || self.below(path).next().is_some()
    }

    fn check(&self, path: &str, refused_class: Option<&str>) -> Result<(), Refusal> {
        let code = self.refused.get(path).map(String::as_str).or(refused_class);
        code.map_or(Ok(()), |code| Err(Refusal(code.to_string())))
    }
}

impl AgentFileSource for FileTree {
    fn list(&self, path: &str) -> Result<Vec<FolderEntry>, Refusal> {
        self.check(path, list_class(path).refusal())?;
        if self.files.contains_key(path) {
            return Err(Refusal("harness-not-a-directory".to_string()));
        }
        if !self.is_folder(path) {
            return Err(Refusal("harness-path-missing".to_string()));
        }
        let mut entries = BTreeMap::new();
        for below in self.below(path) {
            let (name, kind) = match below.split_once('/') {
                Some((name, _)) => (name, EntryKind::Directory),
                None => (below, EntryKind::File),
            };
            if !is_denied_name(name) {
                entries.insert(name, kind);
            }
        }
        Ok(entries
            .into_iter()
            .map(|(name, kind)| FolderEntry {
                name: name.to_string(),
                kind,
            })
            .collect())
    }

    fn read(&self, path: &str) -> Result<SourceText, Refusal> {
        let class = read_class(path);
        self.check(path, class.refusal())?;
        let Some(text) = self.files.get(path) else {
            let code = if self.is_folder(path) {
                "harness-not-a-file"
            } else {
                "harness-path-missing"
            };
            return Err(Refusal(code.to_string()));
        };
        Ok(SourceText {
            text: project(class, text),
            bytes: text.len() as u64,
        })
    }

    fn exists(&self, path: &str) -> Option<bool> {
        let named = !matches!(read_class(path), ReadClass::Denied | ReadClass::Invalid);
        Some(named && (self.files.contains_key(path) || self.is_folder(path)))
    }
}
