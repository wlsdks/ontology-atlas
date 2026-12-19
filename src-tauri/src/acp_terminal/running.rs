//! One started command: its output kept up to a limit from the end, how it ended, and the process
//! group it leads, which ends whole on kill, release, or once its leader exits.

use std::io::Read;
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};

use tokio::sync::watch;

use super::{Owner, TerminalExit, TerminalOutput};
use crate::child_process::signal::{Signal, signal_group};

pub(super) struct Terminal {
    pub(super) owner: Owner,
    pid: u32,
    output: Arc<Mutex<Kept>>,
    exit: watch::Receiver<Option<TerminalExit>>,
    temp: Option<PathBuf>,
}

/// The last `limit` bytes of everything printed, and whether anything was dropped.
#[derive(Default)]
pub(super) struct Kept {
    bytes: Vec<u8>,
    limit: usize,
    truncated: bool,
}

impl Kept {
    pub(super) fn new(limit: usize) -> Self {
        Self {
            bytes: Vec::new(),
            limit,
            truncated: false,
        }
    }

    pub(super) fn push(&mut self, chunk: &[u8]) {
        self.bytes.extend_from_slice(chunk);
        if self.bytes.len() > self.limit {
            let drop = self.bytes.len() - self.limit;
            self.bytes.drain(..drop);
            self.truncated = true;
        }
    }

    /// The kept text, starting at a character boundary when the front was cut.
    pub(super) fn text(&self) -> (String, bool) {
        let start = if self.truncated {
            self.bytes
                .iter()
                .position(|byte| byte & 0b1100_0000 != 0b1000_0000)
                .unwrap_or(self.bytes.len())
        } else {
            0
        };
        let kept = self.bytes.get(start..).unwrap_or_default();
        (String::from_utf8_lossy(kept).into_owned(), self.truncated)
    }
}

fn exit_of(status: std::process::ExitStatus) -> TerminalExit {
    TerminalExit {
        exit_code: status.code(),
        signal: status.signal().map(|signal| match signal {
            9 => "SIGKILL".to_string(),
            15 => "SIGTERM".to_string(),
            other => format!("SIG{other}"),
        }),
    }
}

impl Terminal {
    pub(super) fn spawn(
        owner: Owner,
        mut command: Command,
        limit: usize,
        temp: Option<PathBuf>,
    ) -> Result<Self, String> {
        let mut child = match command.process_group(0).spawn() {
            Ok(child) => child,
            Err(err) => {
                if let Some(temp) = &temp {
                    let _ = std::fs::remove_dir_all(temp);
                }
                return Err(format!("spawn-failed:{err}"));
            }
        };
        let pid = child.id();
        let output = Arc::new(Mutex::new(Kept::new(limit)));
        let mut readers = Vec::new();
        let streams: [Option<Box<dyn Read + Send>>; 2] = [
            child
                .stdout
                .take()
                .map(|s| Box::new(s) as Box<dyn Read + Send>),
            child
                .stderr
                .take()
                .map(|s| Box::new(s) as Box<dyn Read + Send>),
        ];
        for mut stream in streams.into_iter().flatten() {
            let output = output.clone();
            readers.push(std::thread::spawn(move || {
                let mut chunk = [0u8; 8192];
                while let Ok(read) = stream.read(&mut chunk) {
                    if read == 0 {
                        break;
                    }
                    if let (Ok(mut kept), Some(read)) = (output.lock(), chunk.get(..read)) {
                        kept.push(read);
                    }
                }
            }));
        }
        let (ended, exit) = watch::channel(None);
        std::thread::spawn(move || {
            let status = child.wait();
            // Whatever the command left running would hold its output open; it ends with it.
            let _ = signal_group(pid, Signal::KILL);
            for reader in readers {
                let _ = reader.join();
            }
            let exit = match status {
                Ok(status) => exit_of(status),
                Err(_) => TerminalExit {
                    exit_code: None,
                    signal: None,
                },
            };
            let _ = ended.send(Some(exit));
        });
        Ok(Self {
            owner,
            pid,
            output,
            exit,
            temp,
        })
    }

    fn ended(&self) -> Option<TerminalExit> {
        self.exit.borrow().clone()
    }

    pub(super) fn output(&self) -> TerminalOutput {
        let (output, truncated) = self
            .output
            .lock()
            .map(|kept| kept.text())
            .unwrap_or_default();
        TerminalOutput {
            output,
            truncated,
            exit_status: self.ended(),
        }
    }

    pub(super) async fn wait(&self) -> Result<TerminalExit, String> {
        let mut exit = self.exit.clone();
        let ended = exit
            .wait_for(Option::is_some)
            .await
            .map_err(|_| "terminal-lost".to_string())?;
        Ok(ended.clone().unwrap_or(TerminalExit {
            exit_code: None,
            signal: None,
        }))
    }

    /// Ends the command's whole group; a command already ended is left alone, since its group id
    /// may name someone else's process by now.
    pub(super) fn kill(&self) {
        if self.ended().is_none() {
            let _ = signal_group(self.pid, Signal::KILL);
        }
    }

    pub(super) fn temp_parent(&self) -> Option<PathBuf> {
        self.temp.as_deref()?.parent().map(PathBuf::from)
    }

    /// Kills the command and removes its temporary folder.
    pub(super) fn release(&self) {
        self.kill();
        if let Some(temp) = &self.temp {
            let _ = std::fs::remove_dir_all(temp);
        }
    }
}
