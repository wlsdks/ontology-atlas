//! The product files of a repository and what each declares, from the walk the breadth map uses
//! (no link, no hidden or credential file, no ignored folder), so a symbol read can say which
//! file a callee is in and where its callers are. Taken from the survey the server keeps, or walked
//! once for a call when there is none; the declarations are the ones the survey's single read of each file produced.

use std::borrow::Cow;
use std::collections::HashMap;
use std::path::PathBuf;

use confined_files::{DiskSource, SourceFiles, SourceRoot};
use repository_survey::{
    CollectOptions, Collection, SurveyFiles, SurveyedFile, collect_source_units, git_ignored_paths,
};

use crate::file_outline::{OutlineDeclaration, OutlineKind, is_line_scanned};
use crate::kept_declarations::kept_line_scanned_declarations;
use crate::opened_file::MAX_FILE_BYTES;

/// A survey reads a file this large as code; a larger one is data.
const SURVEY_FILE_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeclarationRow {
    pub path: String,
    pub line: usize,
    pub kind: OutlineKind,
    pub name: String,
}

pub struct ProductFile {
    pub path: String,
    pub declarations: Vec<DeclarationRow>,
}

pub struct ProductIndex {
    pub files: Vec<ProductFile>,
    /// The walk stopped at its file limit, so files are missing here.
    pub is_partial: bool,
    root: SourceRoot,
}

/// The code declarations of a product file. The survey already read the file's syntax tree, so its
/// declarations are taken as they are; only a language the survey has no tree for (Ruby, C#, PHP) is
/// read again here, by its line scanner, and kept by the file's stamp.
fn declarations_of(file: &SurveyedFile, root: &SourceRoot) -> Vec<DeclarationRow> {
    let declared: Vec<OutlineDeclaration> = if is_line_scanned(&file.path) {
        kept_line_scanned_declarations(root, &file.path).to_vec()
    } else {
        file.reading
            .iter()
            .flat_map(|read| &read.declarations)
            .cloned()
            .map(OutlineDeclaration::from)
            .collect()
    };
    declared
        .into_iter()
        .filter(|declaration| declaration.kind.is_code())
        .map(|declaration| DeclarationRow {
            path: file.path.clone(),
            line: declaration.line,
            kind: declaration.kind,
            name: declaration.name,
        })
        .collect()
}

impl ProductIndex {
    pub fn walk(
        root: &SourceRoot,
        extra_ignore: &[String],
        vault_exclusion: Option<String>,
    ) -> Self {
        let survey_disk = DiskSource::new(root, SURVEY_FILE_BYTES);
        let collection = collect_source_units(
            &SurveyFiles::new(&survey_disk),
            &CollectOptions {
                ignore: extra_ignore,
                vault_exclusion,
                git_ignored: &git_ignored_paths(root.as_path()),
                earlier_files: &HashMap::new(),
            },
        );
        Self::of(&collection, root)
    }

    pub fn of(collection: &Collection, root: &SourceRoot) -> Self {
        let files = collection
            .product_files_listed()
            .map(|file| ProductFile {
                path: file.path.clone(),
                declarations: declarations_of(file, root),
            })
            .collect();
        Self {
            files,
            is_partial: collection.truncated,
            root: root.clone(),
        }
    }

    /// The text of one product file, empty past the size a read opens or when unreadable.
    pub fn text_of(&self, path: &str) -> String {
        let absolute = absolute_below(&self.root, path);
        DiskSource::new(&self.root, MAX_FILE_BYTES)
            .read_text(&absolute)
            .map_or_else(|_| String::new(), Cow::into_owned)
    }
}

/// `path`, `/`-separated below `root`, as the disk names it.
pub fn absolute_below(root: &SourceRoot, path: &str) -> PathBuf {
    path.split('/')
        .fold(root.as_path().to_path_buf(), |folder, part| {
            folder.join(part)
        })
}
