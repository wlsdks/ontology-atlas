//! The pictures a person pasted into a message box. An agent reads a picture only from a file, so each lies in a
//! folder that this account alone can open, for as long as Atlas runs.

use std::fs::File;
use std::io::{self, Write as _};
use std::path::PathBuf;

use crate::own_folder::{OwnFolder, new_file};

pub(crate) const FOLDER_PREFIX: &str = "atlas-pictures-";

/// More than an agent's model takes, so that agent makes it smaller itself.
pub const LARGEST_PICTURE: usize = 10 * 1024 * 1024;

/// One that was kept.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeptPicture {
    pub file: PathBuf,
    /// No other one has it while Atlas runs.
    pub number: u32,
}

pub(crate) struct Pictures {
    /// Tells the next start of Atlas that the folder is in use.
    _locked: File,
    kept: u32,
    /// Is removed as this is dropped.
    folder: OwnFolder,
}

impl Pictures {
    pub(crate) fn new() -> io::Result<Self> {
        let folder = OwnFolder::new(FOLDER_PREFIX)?;
        let locked = new_file(&folder.path().join(crate::hand_over::IN_USE))?;
        locked.lock()?;
        Ok(Self {
            _locked: locked,
            kept: 0,
            folder,
        })
    }

    /// An agent that goes on may read one yet. The next start of Atlas clears them, as nobody has the lock by then.
    #[cfg(unix)]
    pub(crate) fn stay(self) {
        self.folder.stays();
    }

    pub(crate) fn keep(&mut self, picture: &[u8]) -> io::Result<KeptPicture> {
        let ends_in = kind_of(picture).ok_or(io::ErrorKind::InvalidData)?;
        if picture.len() > LARGEST_PICTURE {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        // One that was not written whole keeps its number.
        self.kept += 1;
        let number = self.kept;
        let file = self
            .folder
            .path()
            .join(format!("picture-{number}.{ends_in}"));
        new_file(&file)?.write_all(picture)?;
        Ok(KeptPicture { file, number })
    }
}

/// By its first bytes, of the kinds that agents read.
fn kind_of(picture: &[u8]) -> Option<&'static str> {
    match picture {
        [0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n', ..] => Some("png"),
        [0xff, 0xd8, 0xff, ..] => Some("jpg"),
        [b'G', b'I', b'F', b'8', b'7' | b'9', b'a', ..] => Some("gif"),
        [
            b'R',
            b'I',
            b'F',
            b'F',
            _,
            _,
            _,
            _,
            b'W',
            b'E',
            b'B',
            b'P',
            ..,
        ] => Some("webp"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::hand_over::clear_left;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nthe rest";

    #[test]
    fn a_picture_lies_in_a_folder_that_goes_with_atlas_and_nothing_else_is_taken() {
        let mut pictures = Pictures::new().unwrap();
        let first = pictures.keep(PNG).unwrap();
        let second = pictures.keep(b"\xff\xd8\xff\xe0").unwrap();
        assert_eq!((first.number, second.number), (1, 2));
        assert!(second.file.ends_with("picture-2.jpg"));
        assert_eq!(fs::read(&first.file).unwrap(), PNG);
        let refused = |picture: &[u8], pictures: &mut Pictures| pictures.keep(picture).unwrap_err();
        let no_picture = refused(b"<svg onload=x>", &mut pictures).kind();
        assert_eq!(no_picture, io::ErrorKind::InvalidData);
        let large = [PNG, &vec![0; LARGEST_PICTURE]].concat();
        let too_large = refused(&large, &mut pictures).kind();
        assert_eq!(too_large, io::ErrorKind::FileTooLarge);

        let folder = pictures.folder.path().to_owned();
        clear_left(folder.parent().unwrap());
        assert!(first.file.exists(), "another Atlas starts");
        drop(pictures);
        assert!(!folder.exists());
    }

    #[cfg(unix)]
    #[test]
    fn only_this_account_reads_a_picture_and_what_a_crash_left_goes() {
        use std::os::unix::fs::PermissionsExt as _;

        let mut pictures = Pictures::new().unwrap();
        let file = pictures.keep(PNG).unwrap().file;
        let mode = |path| fs::metadata(path).unwrap().permissions().mode() & 0o777;
        let folder = file.parent().unwrap();
        assert_eq!((mode(folder), mode(&file)), (0o700, 0o600));

        let temporary = folder.parent().unwrap();
        let left = temporary.join(format!("{FOLDER_PREFIX}left-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&left).unwrap();
        fs::write(left.join(crate::hand_over::IN_USE), "").unwrap();
        clear_left(temporary);
        assert!(!left.exists());
    }
}
