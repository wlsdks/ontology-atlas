use std::io::{self, Read};

use atlas_contract::WireOutput;
use confined_files::reads_as_newer;

use crate::fields::Fields;
use crate::log::Pass;

/// One file of a vault's `.ontology-atlas/`, as the page is told it.
pub trait VaultRecord: WireOutput + Sized {
    /// Its name in that folder.
    const FILE: &'static str;
    /// What a vault without the file has.
    const ABSENT: Self;

    fn read(from: impl Read, is_out_of_time: impl FnMut() -> bool) -> io::Result<Pass<Self>>;
}

/// What a file that is one JSON object came to.
pub(crate) enum OneObject<Told> {
    Blank,
    Read(Told),
    /// Told past the size this build reads, too.
    Newer,
    Damaged,
}

impl<Told> OneObject<Told> {
    /// Holds at most `most` bytes. A file `parse` refuses is newer when its `v` is over `format`.
    pub(crate) fn read(
        mut from: impl Read,
        most: usize,
        format: u32,
        parse: impl FnOnce(Fields) -> Option<Told>,
    ) -> io::Result<Self> {
        let mut text = Vec::new();
        from.by_ref().take(most as u64 + 1).read_to_end(&mut text)?;
        if text.len() <= most {
            if text.trim_ascii().is_empty() {
                return Ok(Self::Blank);
            }
            if let Some(told) = Fields::read(&text).and_then(parse) {
                return Ok(Self::Read(told));
            }
        }
        let is_newer = reads_as_newer(text.as_slice().chain(from), "v", format)?;
        Ok(if is_newer { Self::Newer } else { Self::Damaged })
    }
}
