//! The two texts of a file: what Git keeps of it, and what stands on the disk.

use std::fmt;
use std::path::Path;

use atlas_contract::ByteSize;
use confined_files::{FileStamp, PlainParts, ProbeFolder, RepositoryFileRefusal};
use task_changes::{Git, NoAnswer, NotRead};

use crate::answer::{Shows, Withheld};

/// The most bytes of one side.
pub const MOST_BYTES: u64 = 8 * 1024 * 1024;
/// How far Git looks for a NUL, by which it calls a file binary.
const BINARY_WITHIN: usize = 8000;

/// Why a look at the file gave no rows.
#[derive(Debug)]
pub(crate) enum NoRows {
    /// The answer itself.
    Shown(Shows),
    /// It was another file by the time it was read. Another look may do.
    Moved,
    /// Git or the disk refused. Another look may do, and what stays refused is unreadable.
    Refused,
    Late,
}

impl From<NoAnswer> for NoRows {
    fn from(why: NoAnswer) -> Self {
        match why {
            NoAnswer::TooMuch => Self::Late,
            NoAnswer::Refused => Self::Refused,
        }
    }
}

impl From<Withheld> for NoRows {
    fn from(why: Withheld) -> Self {
        Self::Shown(Shows::Withheld { why })
    }
}

impl NoRows {
    /// After the last look.
    pub(crate) fn not_read(&self) -> Option<NotRead> {
        match self {
            Self::Refused => Some(NotRead::Unreadable),
            Self::Late => Some(NotRead::Late),
            Self::Shown(_) | Self::Moved => None,
        }
    }
}

fn too_large() -> NoRows {
    NoRows::Shown(Shows::TooLarge {
        limit_bytes: ByteSize::of(MOST_BYTES),
    })
}

#[derive(Default)]
pub(crate) struct Side(Vec<u8>);

impl fmt::Debug for Side {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} bytes", self.0.len())
    }
}

impl Side {
    pub(crate) fn of(text: Vec<u8>) -> Self {
        Self(text)
    }

    pub(crate) fn bytes(&self) -> &[u8] {
        &self.0
    }

    /// Each with its end.
    pub(crate) fn lines(&self) -> impl Iterator<Item = &[u8]> {
        self.0.split_inclusive(|byte| *byte == b'\n')
    }

    pub(crate) fn is_binary(&self) -> bool {
        self.0.iter().take(BINARY_WITHIN).any(|byte| *byte == 0)
    }

    pub(crate) fn is_utf8(&self) -> bool {
        std::str::from_utf8(&self.0).is_ok()
    }

    /// The file `name` as the commit `since` has it.
    pub(crate) fn before(
        git: &Git,
        folder: &Path,
        since: &str,
        name: &str,
    ) -> Result<Self, NoRows> {
        let asked = ["ls-tree", "-z", "-l", "--full-tree", since, "--", name];
        let listed = git.printed(folder, &asked, None)?;
        let listed = String::from_utf8(listed).map_err(|_| NoRows::Refused)?;
        let (facts, listed_name) = listed
            .trim_end_matches('\0')
            .split_once('\t')
            .ok_or(NoRows::Moved)?;
        if listed_name != name {
            return Err(NoRows::Refused);
        }
        let facts: Vec<&str> = facts.split_ascii_whitespace().collect();
        let &[mode, _, blob, size] = facts.as_slice() else {
            return Err(NoRows::Refused);
        };
        match mode {
            "100644" | "100755" => {}
            "120000" => return Err(Withheld::Link.into()),
            _ => return Err(Withheld::NotAFile.into()),
        }
        if size.parse::<u64>().map_err(|_| NoRows::Refused)? > MOST_BYTES {
            return Err(too_large());
        }
        let text = git.printed(folder, &["cat-file", "blob", blob], None)?;
        Ok(Self::of(text))
    }

    /// The file `name` on the disk, by the rule `name_withheld` for each spelling of its path.
    pub(crate) fn now(
        folder: &Path,
        name: &str,
        name_withheld: &dyn Fn(&str) -> bool,
    ) -> Result<(Self, FileStamp), NoRows> {
        let parts: Vec<&str> = name.split('/').collect();
        let parts = PlainParts::new(&parts).map_err(|_| Withheld::UnclearName)?;
        let folder = ProbeFolder::open(folder).map_err(|_| NoRows::Refused)?;
        match folder.read_judged_file(&parts, MOST_BYTES, name_withheld) {
            Ok(file) => Ok((Self::of(file.bytes), file.stamp)),
            Err(RepositoryFileRefusal::ThroughLink) => Err(Withheld::Link.into()),
            Err(RepositoryFileRefusal::NotRegular) => Err(Withheld::NotAFile.into()),
            Err(RepositoryFileRefusal::HiddenOrCredential) => Err(Withheld::SecretName.into()),
            Err(RepositoryFileRefusal::TooLarge) => Err(too_large()),
            Err(RepositoryFileRefusal::NotFound | RepositoryFileRefusal::Changed) => {
                Err(NoRows::Moved)
            }
            Err(RepositoryFileRefusal::Unreadable) => Err(NoRows::Refused),
        }
    }
}
