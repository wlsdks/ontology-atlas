//! The revision of a vault file: the first 16 lowercase hex characters of the SHA-256 of its exact
//! bytes. A full read answers it beside the text it names and a write sends it back as
//! `expected_revision`, so the write can tell whether the file still holds what the agent read. It is
//! compared only with the same file's bytes, so 64 bits are enough.

use std::fmt;

use serde::{Serialize, Serializer};

use crate::served_versions::{BytesDigest, digest_of};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Revision([u8; 8]);

impl Revision {
    /// The revision of a file that holds `bytes`.
    pub fn of(bytes: &[u8]) -> Self {
        Self::from(digest_of(bytes))
    }

    /// The revision `text` writes, or `None` when it is not one as a read answers it.
    pub fn parse(text: &str) -> Option<Self> {
        let well_formed = text.len() == 16
            && text
                .bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'));
        if !well_formed {
            return None;
        }
        u64::from_str_radix(text, 16)
            .ok()
            .map(|number| Self(number.to_be_bytes()))
    }
}

impl From<BytesDigest> for Revision {
    #[expect(
        clippy::many_single_char_names,
        reason = "the names follow the notation of the formula the code computes"
    )]
    fn from(digest: BytesDigest) -> Self {
        let [a, b, c, d, e, f, g, h, ..] = digest;
        Self([a, b, c, d, e, f, g, h])
    }
}

impl fmt::Display for Revision {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{:016x}", u64::from_be_bytes(self.0))
    }
}

impl Serialize for Revision {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_revision_is_the_first_sixteen_hex_characters_of_the_sha_256_and_reads_back() {
        // SHA-256 of nothing (FIPS 180-4 examples), and of "abc".
        assert_eq!(Revision::of(b"").to_string(), "e3b0c44298fc1c14");
        assert_eq!(Revision::of(b"abc").to_string(), "ba7816bf8f01cfea");
        let leading_zero = Revision([0, 1, 2, 3, 4, 5, 6, 7]);
        assert_eq!(leading_zero.to_string(), "0001020304050607");
        assert_eq!(Revision::parse("0001020304050607"), Some(leading_zero));
    }

    #[test]
    fn text_that_no_read_answered_is_not_a_revision() {
        for text in [
            "",
            "e3b0c44298fc1c1",
            "e3b0c44298fc1c149",
            "E3B0C44298FC1C14",
            "+3b0c44298fc1c14",
            "g3b0c44298fc1c14",
        ] {
            assert_eq!(Revision::parse(text), None, "{text:?}");
        }
    }
}
