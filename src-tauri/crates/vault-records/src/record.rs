use std::io::{self, Read};

use atlas_contract::WireOutput;
use confined_files::{reads_as_newer, reads_as_newer_tag};

use crate::log::Pass;

/// One file of a vault's `.ontology-atlas/`, as the page is told it.
pub trait VaultRecord: WireOutput + Sized {
    /// Its name in that folder.
    const FILE: &'static str;
    /// What a vault without the file has.
    const ABSENT: Self;

    fn read(from: impl Read, is_out_of_time: impl FnMut() -> bool) -> io::Result<Pass<Self>>;
}

/// The format this build reads of a file that is one JSON object.
#[derive(Clone, Copy)]
pub(crate) enum OwnFormat {
    /// The number in one of its fields.
    Number { field: &'static str, own: u32 },
    /// The tag in its `schema`.
    Schema(&'static str),
}

impl OwnFormat {
    fn is_older_than(self, file: impl Read) -> io::Result<bool> {
        match self {
            Self::Number { field, own } => reads_as_newer(file, field, own),
            Self::Schema(own) => reads_as_newer_tag(file, "schema", own),
        }
    }
}

/// What a file that is one JSON object came to.
pub(crate) enum OneObject<Told> {
    /// White space alone, as it stands.
    Blank(Vec<u8>),
    Read(Told),
    /// Told past the size this build reads, too.
    Newer,
    Damaged,
}

impl<Told> OneObject<Told> {
    /// Holds at most `most` bytes. A file `parse` refuses is newer when it names a later format than `own`.
    pub(crate) fn read(
        mut from: impl Read,
        most: u64,
        own: OwnFormat,
        parse: impl FnOnce(&[u8]) -> Option<Told>,
    ) -> io::Result<Self> {
        let mut text = Vec::new();
        from.by_ref().take(most + 1).read_to_end(&mut text)?;
        if text.len() as u64 <= most {
            if text.trim_ascii().is_empty() {
                return Ok(Self::Blank(text));
            }
            if let Some(told) = parse(&text) {
                return Ok(Self::Read(told));
            }
        }
        let is_newer = own.is_older_than(text.as_slice().chain(from))?;
        Ok(if is_newer { Self::Newer } else { Self::Damaged })
    }
}
