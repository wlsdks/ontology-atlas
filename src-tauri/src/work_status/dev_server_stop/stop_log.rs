//! `server-stop.log` in the app's data folder: one line a stop, written before the signal and
//! completed with its result. A line holds the time, the ports and the kind of program; never a
//! path, a name or a pid. The last 1,000 lines stay.

use std::fs::OpenOptions;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::ServerStop;
use crate::work_status::load::attribute::ToolGroup;

const FILE_NAME: &str = "server-stop.log";
pub(super) const KEPT_LINES: usize = 1_000;

#[derive(Serialize)]
pub(super) struct Line {
    /// Seconds since the epoch.
    at: u64,
    ports: Vec<u16>,
    kind: ToolGroup,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<&'static str>,
}

pub(super) struct StopLog {
    path: PathBuf,
}

impl StopLog {
    pub(super) fn in_folder(folder: &Path) -> Self {
        Self {
            path: folder.join(FILE_NAME),
        }
    }

    pub(super) fn begin(&self, ports: &[u16], kind: ToolGroup) -> std::io::Result<Line> {
        let line = Line {
            at: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |since| since.as_secs()),
            ports: ports.to_vec(),
            kind,
            result: None,
        };
        let mut lines = self.lines()?;
        lines.push(serde_json::to_string(&line)?);
        self.write(&lines)?;
        Ok(line)
    }

    /// `line` must be the last one begun.
    pub(super) fn finish(&self, line: Line, answer: ServerStop) -> std::io::Result<()> {
        let result = match answer {
            ServerStop::Stopped { .. } => "stopped",
            ServerStop::StillRunning => "stillRunning",
            ServerStop::Again => "again",
            ServerStop::Changed => "changed",
            ServerStop::EndedUnchecked => "endedUnchecked",
            ServerStop::SentUnchecked => "sentUnchecked",
        };
        let mut lines = self.lines()?;
        lines.pop();
        lines.push(serde_json::to_string(&Line {
            result: Some(result),
            ..line
        })?);
        self.write(&lines)
    }

    fn lines(&self) -> std::io::Result<Vec<String>> {
        match std::fs::read(&self.path) {
            Ok(bytes) => Ok(String::from_utf8_lossy(&bytes)
                .lines()
                .map(str::to_string)
                .collect()),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(vec![]),
            Err(error) => Err(error),
        }
    }

    /// Replaces the file with the last `KEPT_LINES` of `lines`, whole or not at all.
    fn write(&self, lines: &[String]) -> std::io::Result<()> {
        let kept = lines
            .get(lines.len().saturating_sub(KEPT_LINES)..)
            .unwrap_or_default();
        if let Some(folder) = self.path.parent() {
            std::fs::create_dir_all(folder)?;
        }
        let next = self.path.with_extension("log.next");
        let mut options = OpenOptions::new();
        options.create(true).write(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&next)?;
        file.write_all((kept.join("\n") + "\n").as_bytes())?;
        file.sync_data()?;
        std::fs::rename(&next, &self.path)
    }
}
