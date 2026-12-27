//! Atlas may be started by a stranger with the stranger's socket as one of Atlas's standard
//! descriptors, so that a line Atlas writes there makes the kernel name Atlas the last to use that
//! socket; a peer-token check on the other end would then read Atlas, not the stranger. Before Atlas
//! writes anything, each standard descriptor that is a socket is pointed at `/dev/null`.

use std::os::fd::{AsFd as _, BorrowedFd, FromRawFd as _, IntoRawFd as _, OwnedFd, RawFd};

use rustix::fs::{FileType, Mode, OFlags, fstat, open};
use rustix::io::dup2;

/// Standard input, output and error.
pub fn replace_inherited_sockets() {
    for fd in [0, 1, 2] {
        replace_if_socket(fd);
    }
}

fn is_socket(fd: BorrowedFd<'_>) -> bool {
    fstat(fd).is_ok_and(|stat| FileType::from_raw_mode(stat.st_mode) == FileType::Socket)
}

/// Points `fd` at `/dev/null` when it is a socket, keeping its number open and a non-socket untouched.
fn replace_if_socket(fd: RawFd) {
    // SAFETY: one of this process's standard descriptors, borrowed only to read its kind.
    if !is_socket(unsafe { BorrowedFd::borrow_raw(fd) }) {
        return;
    }
    let Ok(devnull) = open("/dev/null", OFlags::RDWR, Mode::empty()) else {
        return;
    };
    // SAFETY: `fd` is a standard descriptor of this process; `into_raw_fd` below keeps its number open,
    // now pointing at `/dev/null` whether or not `dup2` succeeded.
    let mut target = unsafe { OwnedFd::from_raw_fd(fd) };
    let _ = dup2(devnull.as_fd(), &mut target);
    let _ = target.into_raw_fd();
}

#[cfg(test)]
mod tests {
    use std::io::{Read as _, Write as _};
    use std::os::fd::AsRawFd as _;
    use std::os::unix::net::UnixStream;

    use super::*;

    #[test]
    fn a_socket_on_a_standard_descriptor_is_pointed_at_dev_null() {
        let (mut here, there) = UnixStream::pair().expect("a pair");
        let fd = there.as_raw_fd();
        assert!(is_socket(there.as_fd()));
        replace_if_socket(fd);
        // SAFETY: `there` still owns the number, now pointing at /dev/null.
        let now = unsafe { BorrowedFd::borrow_raw(fd) };
        assert!(!is_socket(now), "it no longer leads to the socket");

        // Atlas logs with a plain write, which /dev/null takes; the stranger's end sees its peer gone
        // (the socket end was closed), so the read is an end of file, never Atlas's line.
        rustix::io::write(now, b"a line\n").expect("writing to /dev/null is fine");
        here.set_nonblocking(true).expect("non-blocking");
        let delivered = here.read(&mut [0; 8]).unwrap_or(0);
        assert_eq!(
            delivered, 0,
            "a line of Atlas reached a socket it was handed"
        );
        drop(there);
    }

    #[test]
    fn a_descriptor_that_is_no_socket_is_left_as_it_is() {
        let file = tempfile::tempfile().expect("a temporary file");
        assert!(!is_socket(file.as_fd()));
        replace_if_socket(file.as_raw_fd());
        let mut file = file;
        file.write_all(b"kept").expect("the file still takes it");
    }
}
