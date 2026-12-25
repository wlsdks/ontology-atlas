use std::path::Path;

use crate::filters::Filters;
use crate::git::{Git, NoAnswer, fields};

/// What `git status` says of a worktree.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Listing {
    /// `None` before the first commit.
    pub(crate) head: Option<String>,
    /// Tracked files that are not as the last commit has them.
    pub(crate) uncommitted: Vec<String>,
    /// Files Git neither tracks nor ignores.
    pub(crate) new: Vec<String>,
    /// All that was printed: equal for an equal state of the index and the same names.
    pub(crate) printed: Vec<u8>,
    pub(crate) names: NewNames,
}

/// Whether the new files are among the names.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NewNames {
    #[default]
    Listed,
    /// There were too many for Git to list in time.
    LeftOut,
}

impl Listing {
    pub(crate) fn of(git: &Git, folder: &Path, filters: &Filters) -> Result<Self, NoAnswer> {
        let ask = |new_files: &str| {
            let asked = [
                "status",
                "--porcelain=v2",
                "--branch",
                "-z",
                "--no-renames",
                "--ignore-submodules=dirty",
                new_files,
            ];
            git.printed(folder, &filters.kept_off(&asked), None)
        };
        match ask("--untracked-files=all") {
            Ok(printed) => Ok(Self::parsed(printed, NewNames::Listed)),
            Err(NoAnswer::TooMuch) => {
                let printed = ask("--untracked-files=no")?;
                Ok(Self::parsed(printed, NewNames::LeftOut))
            }
            Err(refused) => Err(refused),
        }
    }

    fn parsed(printed: Vec<u8>, names: NewNames) -> Self {
        /// Fields before the name, of a changed file and of one in conflict.
        const CHANGED: usize = 8;
        const IN_CONFLICT: usize = 10;
        let mut listing = Self::default();
        for row in fields(&printed) {
            let Some((sort, rest)) = row.split_once(' ') else {
                continue;
            };
            let after = |fields: usize| rest.splitn(fields, ' ').nth(fields - 1);
            match sort {
                "#" => {
                    let head = rest.strip_prefix("branch.oid ");
                    let head = head.filter(|head| *head != "(initial)");
                    listing.head = listing.head.take().or_else(|| head.map(str::to_string));
                }
                "1" => listing
                    .uncommitted
                    .extend(after(CHANGED).map(str::to_string)),
                "u" => listing
                    .uncommitted
                    .extend(after(IN_CONFLICT).map(str::to_string)),
                // A folder is another repository, whose files are its own.
                "?" if !rest.ends_with('/') => listing.new.push(rest.to_string()),
                _ => {}
            }
        }
        Self {
            printed,
            names,
            ..listing
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_kind_of_row_gives_its_whole_name() {
        let printed = "# branch.oid abc\0# branch.head main\0\
            1 .M N... 100644 100644 100644 a b a file.ts\0\
            u UU N... 100644 100644 100644 100644 a b c in conflict.ts\0\
            ? new one.ts\0? inner/\0";
        let listing = Listing::parsed(printed.into(), NewNames::Listed);
        assert_eq!(listing.head.as_deref(), Some("abc"));
        assert_eq!(listing.uncommitted, ["a file.ts", "in conflict.ts"]);
        assert_eq!(listing.new, ["new one.ts"]);
    }
}
