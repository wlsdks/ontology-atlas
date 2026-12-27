//! Which process holds the other end of a Unix socket, by the audit token the kernel gives: a later
//! process of the same number does not have it.

use std::os::fd::{AsRawFd as _, BorrowedFd};

/// `audit_token_t`: a process, its user, and a number that changes when it becomes another program.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(transparent)]
pub(crate) struct AuditToken([u32; 8]);

impl AuditToken {
    /// `audit_token_to_pid`.
    pub(crate) const fn pid(self) -> u32 {
        self.0[5]
    }

    pub(crate) fn bytes(self) -> Vec<u8> {
        self.0.into_iter().flat_map(u32::to_ne_bytes).collect()
    }
}

/// The process that used the other end of `socket` last. `None` once that process is gone.
pub(crate) fn peer_token(socket: BorrowedFd<'_>) -> Option<AuditToken> {
    let mut token = [0_u32; 8];
    let whole = libc::socklen_t::try_from(size_of_val(&token)).ok()?;
    let mut size = whole;
    // SAFETY: the buffer is one `audit_token_t`, eight plain integers, and the call is told its size.
    let status = unsafe {
        libc::getsockopt(
            socket.as_raw_fd(),
            libc::SOL_LOCAL,
            libc::LOCAL_PEERTOKEN,
            token.as_mut_ptr().cast(),
            &raw mut size,
        )
    };
    (status == 0 && size == whole).then_some(AuditToken(token))
}
