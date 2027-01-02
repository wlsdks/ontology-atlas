//! What the two programs say to each other: a few words as JSON, bytes behind them, and with them the open
//! files that go from one to the other.

use std::io::{self, IoSlice, IoSliceMut, Read as _, Write as _};
use std::mem::MaybeUninit;
use std::os::fd::{BorrowedFd, OwnedFd};
use std::os::unix::net::UnixStream;

use rustix::net::{
    RecvAncillaryBuffer, RecvAncillaryMessage, RecvFlags, SendAncillaryBuffer,
    SendAncillaryMessage, SendFlags, recvmsg, sendmsg,
};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Raised where an older program would take a message for something else. What only adds a field keeps it.
pub(crate) const VERSION: u32 = 1;
/// The terminal itself, and the lock of its run's folder.
const MOST_FILES: usize = 2;
const MOST_WORDS: usize = 1024 * 1024;
const MOST_BYTES: usize = 4 * 1024 * 1024;
const HEAD: usize = 9;

/// From the Atlas that leaves.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "is", rename_all = "camelCase")]
pub(crate) enum OfItsAtlas {
    /// With the terminal, and the lock where its run has a folder. The bytes are the settings that hold before
    /// the output, and then the output, of which some page drew the first `seen`.
    Leaves {
        id: String,
        note: Value,
        settings: usize,
        seen: usize,
    },
    /// That was the last one, and it goes once the other side answers.
    IsAll,
}

/// From an Atlas that comes back.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "is", rename_all = "camelCase")]
pub(crate) enum OfTheNext {
    Takes {
        version: u32,
    },
    /// It has all of them, and the holder lets go of its own.
    Took,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "is", rename_all = "camelCase")]
pub(crate) enum OfTheHolder {
    /// To the Atlas that leaves.
    Has { terminals: usize },
    /// That one still says what it leaves.
    Busy,
    /// So many terminals follow.
    Gives {
        version: u32,
        left_at: u64,
        terminals: usize,
    },
    /// The bytes as in [`OfItsAtlas::Leaves`]. Up to `read_to` Atlas itself had read them; nothing is missing
    /// after that place where it `is_whole`.
    Terminal {
        id: String,
        note: Value,
        settings: usize,
        seen: usize,
        read_to: usize,
        is_whole: bool,
        drew: Vec<Span>,
    },
}

/// Output came without a longer pause, in milliseconds since the Unix epoch.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Span {
    pub from: u64,
    pub to: u64,
}

pub(crate) struct Received<T> {
    pub(crate) words: T,
    pub(crate) bytes: Vec<u8>,
    pub(crate) files: Vec<OwnedFd>,
}

pub(crate) fn say(
    to: &UnixStream,
    words: &impl Serialize,
    bytes: &[u8],
    files: &[BorrowedFd<'_>],
) -> io::Result<()> {
    let words = serde_json::to_vec(words)?;
    if words.len() > MOST_WORDS || bytes.len() > MOST_BYTES || files.len() > MOST_FILES {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let length = |of: &[u8]| u32::try_from(of.len()).map_err(io::Error::other);
    let mut head = Vec::with_capacity(HEAD);
    head.extend(length(&words)?.to_le_bytes());
    head.extend(length(bytes)?.to_le_bytes());
    head.push(u8::try_from(files.len()).map_err(io::Error::other)?);
    let sent = send_head(to, &head, files)?;
    let mut to = to;
    to.write_all(head.get(sent..).unwrap_or_default())?;
    to.write_all(&words)?;
    to.write_all(bytes)
}

/// The files go with the first byte that is taken.
fn send_head(to: &UnixStream, head: &[u8], files: &[BorrowedFd<'_>]) -> io::Result<usize> {
    let mut space = [MaybeUninit::uninit(); rustix::cmsg_space!(ScmRights(MOST_FILES))];
    let mut beside = SendAncillaryBuffer::new(&mut space);
    if !files.is_empty() && !beside.push(SendAncillaryMessage::ScmRights(files)) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    loop {
        match sendmsg(to, &[IoSlice::new(head)], &mut beside, SendFlags::empty()) {
            Err(rustix::io::Errno::INTR) => {}
            sent => return Ok(sent?),
        }
    }
}

/// An end before the first byte is [`io::ErrorKind::UnexpectedEof`], as one in the middle is.
pub(crate) fn hear<T: DeserializeOwned>(mut from: &UnixStream) -> io::Result<Received<T>> {
    let mut head = [0; HEAD];
    let (read, files) = receive_head(from, &mut head)?;
    from.read_exact(head.get_mut(read..).unwrap_or_default())?;
    let ([words, bytes], [count]) = head.as_chunks::<4>() else {
        return Err(io::ErrorKind::InvalidData.into());
    };
    let length = |of: &[u8; 4]| usize::try_from(u32::from_le_bytes(*of)).map_err(io::Error::other);
    let (words, bytes) = (length(words)?, length(bytes)?);
    if words > MOST_WORDS || bytes > MOST_BYTES || usize::from(*count) != files.len() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut text = vec![0; words];
    from.read_exact(&mut text)?;
    let mut rest = vec![0; bytes];
    from.read_exact(&mut rest)?;
    Ok(Received {
        words: serde_json::from_slice(&text)?,
        bytes: rest,
        files,
    })
}

fn receive_head(from: &UnixStream, head: &mut [u8]) -> io::Result<(usize, Vec<OwnedFd>)> {
    let mut space = [MaybeUninit::uninit(); rustix::cmsg_space!(ScmRights(MOST_FILES))];
    let mut beside = RecvAncillaryBuffer::new(&mut space);
    let received = loop {
        let mut into = [IoSliceMut::new(head)];
        match recvmsg(from, &mut into, &mut beside, RecvFlags::empty()) {
            Err(rustix::io::Errno::INTR) => {}
            received => break received?,
        }
    };
    let mut files = Vec::new();
    for message in beside.drain() {
        if let RecvAncillaryMessage::ScmRights(came) = message {
            files.extend(came);
        }
    }
    for file in &files {
        rustix::io::fcntl_setfd(file, rustix::io::FdFlags::CLOEXEC)?;
    }
    if received.bytes == 0 {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok((received.bytes, files))
}

#[cfg(test)]
mod tests {
    use std::fs::File;
    use std::os::fd::AsFd as _;

    use super::*;

    #[test]
    fn a_file_arrives_open_beside_words_and_bytes() {
        let (ours, theirs) = UnixStream::pair().unwrap();
        let mut file = tempfile::tempfile().unwrap();
        file.write_all(b"held").unwrap();
        let leaves = OfItsAtlas::Leaves {
            id: "one".to_owned(),
            note: serde_json::json!({ "folder": "/shop" }),
            settings: 0,
            seen: 5,
        };
        say(&ours, &leaves, b"bytes", &[file.as_fd()]).unwrap();
        say(&ours, &OfItsAtlas::IsAll, b"", &[]).unwrap();
        drop(ours);

        let first = hear::<OfItsAtlas>(&theirs).unwrap();
        assert!(matches!(first.words, OfItsAtlas::Leaves { .. }));
        assert_eq!(first.bytes, b"bytes");
        let [came] = <[OwnedFd; 1]>::try_from(first.files).unwrap();
        assert_eq!(File::from(came).metadata().unwrap().len(), 4);
        let second = hear::<OfItsAtlas>(&theirs).unwrap();
        assert!(matches!(second.words, OfItsAtlas::IsAll) && second.files.is_empty());
        let over = hear::<OfItsAtlas>(&theirs).err().map(|error| error.kind());
        assert_eq!(over, Some(io::ErrorKind::UnexpectedEof));
    }

    #[test]
    fn a_length_past_the_bound_is_refused_before_it_is_read() {
        let (mut ours, theirs) = UnixStream::pair().unwrap();
        ours.write_all(&[0xff; HEAD]).unwrap();
        let refused = hear::<OfItsAtlas>(&theirs).err().map(|error| error.kind());
        assert_eq!(refused, Some(io::ErrorKind::InvalidData));
    }
}
