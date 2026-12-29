use atlas_contract::{Act, ByteSize, FailureClass, FailureCode, Operation, lists_codes, wire};

use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::asked_repository::ports::AskedPorts;
use agents_at_work::repository_refused::RepositoryRefused;

/// `crate::dev_server_stop` performs it: one `SIGTERM`, and up to six seconds of looks
/// at what became of the server.
pub(crate) struct ServerStop;

/// The server as its row shows it. The offer refuses one that is no longer so.
#[wire(input)]
pub(crate) struct ServerStopInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) pid: u32,
    /// The second since the epoch in which it started.
    pub(crate) start_second: u32,
    pub(crate) ports: AskedPorts,
    /// The agent session it runs for; `null` for one no agent is above.
    pub(crate) session_pid: Option<u32>,
}

/// What became of a server that got the signal.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ServerStopped {
    /// It ended and nothing of this account listens on a port it held.
    Stopped {
        /// What it held just before the signal.
        memory_bytes: Option<ByteSize>,
    },
    /// It did not end in time, and these of its ports still listen, its own or a worker's below it.
    StillRunning { ports: Vec<u16> },
    /// It closed every port and had not ended in time, as one that waits for its last visitor.
    PortClosed {
        /// What it holds then.
        memory_bytes: Option<ByteSize>,
    },
    /// It ended, and another like it, started by its session or by what keeps it running, listens on
    /// these of its ports.
    Again { ports: Vec<u16> },
    /// It ended, and another program listens on these of its ports, such as a child it left behind.
    PortHeld { ports: Vec<u16> },
    /// It ended, and the system refused the listing that tells who holds its ports now.
    EndedUnchecked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ServerStopFailure {
    Repository(RepositoryRefused),
    /// No process has the number and the start the row showed.
    Gone,
    Changed,
    ProcessesUnread,
}

#[lists_codes]
impl FailureCode for ServerStopFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Repository(refused) => refused.code(),
            Self::Gone => "server-gone",
            Self::Changed => "server-changed",
            Self::ProcessesUnread => "processes-unread",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Repository(refused) => refused.class(),
            Self::Gone | Self::Changed => FailureClass::Changed,
            Self::ProcessesUnread => FailureClass::Outside,
        }
    }
}

impl Operation for ServerStop {
    const NAME: &'static str = "server_stop";
    const SUMMARY: &'static str =
        "Asks one development server of a repository to end, and says whether it did.";
}

impl Act for ServerStop {
    type Input = ServerStopInput;
    type Shown = ();
    type Did = ServerStopped;
    type Failure = ServerStopFailure;
}
