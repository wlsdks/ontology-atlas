//! The filters of `gitattributes`, none of which runs here.
//!
//! Git passes a file through its clean filter whenever it compares the file, also for `status`.
//! `hardened-git` replaces those a repository names and leaves the person's own, as `git lfs` is.
//! This read starts neither: each name any config gives is told again as an empty command, which Git
//! does not start. A file with such a filter is then compared as it stands on disk, which says
//! nothing true of its lines, so they are not counted.

use std::collections::BTreeSet;
use std::path::Path;

use crate::git::{Git, NoAnswer, fields};

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Filters(BTreeSet<String>);

impl Filters {
    /// Every filter that a config of the person or of the worktree in `folder` names. Refused where
    /// `-c` cannot spell one.
    pub fn named_in(git: &Git, folder: &Path) -> Result<Self, NoAnswer> {
        const NONE_IS_NAMED: Option<i32> = Some(1);
        let asked = [
            "config",
            "-z",
            "--name-only",
            "--get-regexp",
            r"^filter\..*\.(clean|smudge|process|required)$",
        ];
        let named = match git.ended(folder, &asked, None)? {
            (Some(0), named) => named,
            (NONE_IS_NAMED, _) => return Ok(Self::default()),
            _ => return Err(NoAnswer::Refused),
        };
        if std::str::from_utf8(&named).is_err() || named.contains(&b'=') {
            return Err(NoAnswer::Refused);
        }
        let name = |key: String| {
            let (name, _) = key.strip_prefix("filter.")?.rsplit_once('.')?;
            Some(name.to_string())
        };
        Ok(Self(fields(&named).filter_map(name).collect()))
    }

    pub fn holds(&self, name: &str) -> bool {
        self.0.contains(name)
    }

    /// What stands before the verb of a run that starts none of them.
    pub fn off(&self) -> Vec<String> {
        let settings = self.0.iter().flat_map(|name| {
            ["clean=", "smudge=", "process=", "required=false"]
                .map(|setting| format!("filter.{name}.{setting}"))
        });
        settings
            .flat_map(|setting| ["-c".to_string(), setting])
            .collect()
    }

    /// `args` as a run that starts none of them.
    pub fn kept_off(&self, args: &[&str]) -> Vec<String> {
        let args = args.iter().map(ToString::to_string);
        self.off().into_iter().chain(args).collect()
    }
}
