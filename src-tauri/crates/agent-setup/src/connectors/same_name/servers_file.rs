//! One file of servers at a path that a cloned repository decides: it may be missing, a link to a device
//! that never ends, or of any size.

use std::fs::File;
use std::io::{ErrorKind, Read};
use std::path::Path;

/// The person's own holds what Claude Code remembers of every project, so it may be of several MiB.
const LARGEST_BYTES: u64 = 16 * 1024 * 1024;

/// Something lies there, and what it says is not known.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Unreadable;

/// Its bytes, a link followed; `None` where there is no file. Never waits for a pipe.
pub(super) fn read(path: &Path) -> Result<Option<Vec<u8>>, Unreadable> {
    let file = match open(path) {
        Ok(file) => file,
        Err(error) if matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => {
            return Ok(None);
        }
        Err(_) => return Err(Unreadable),
    };
    if !file.metadata().is_ok_and(|found| found.is_file()) {
        return Err(Unreadable);
    }
    let mut bytes = Vec::new();
    let read = file.take(LARGEST_BYTES + 1).read_to_end(&mut bytes);
    if read.is_ok_and(|length| length as u64 <= LARGEST_BYTES) {
        Ok(Some(bytes))
    } else {
        Err(Unreadable)
    }
}

fn open(path: &Path) -> std::io::Result<File> {
    let mut options = File::options();
    options.read(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::custom_flags(&mut options, libc::O_NONBLOCK);
    options.open(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_file_that_is_not_there_says_nothing() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("servers.json");
        assert_eq!(read(&file), Ok(None));
        std::fs::write(&file, "{}").unwrap();
        assert_eq!(read(&file), Ok(Some(b"{}".to_vec())));
        assert_eq!(read(&file.join("servers.json")), Ok(None));
        assert_eq!(read(folder.path()), Err(Unreadable));
        let largest = usize::try_from(LARGEST_BYTES).unwrap();
        std::fs::write(&file, vec![b' '; largest]).unwrap();
        assert!(read(&file).is_ok());
        std::fs::write(&file, vec![b' '; largest + 1]).unwrap();
        assert_eq!(read(&file), Err(Unreadable));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_followed_to_a_file_and_to_nothing_that_never_ends() {
        let folder = tempfile::tempdir().unwrap();
        let link = |name: &str, to: &Path| {
            let link = folder.path().join(name);
            std::os::unix::fs::symlink(to, &link).unwrap();
            link
        };
        let file = folder.path().join("servers.json");
        std::fs::write(&file, "{}").unwrap();
        assert_eq!(read(&link("file", &file)), Ok(Some(b"{}".to_vec())));
        assert_eq!(
            read(&link("device", Path::new("/dev/zero"))),
            Err(Unreadable)
        );
        let pipe = folder.path().join("pipe");
        let made = std::process::Command::new("mkfifo").arg(&pipe).status();
        assert!(made.unwrap().success());
        assert_eq!(read(&link("waits", &pipe)), Err(Unreadable));
    }
}
