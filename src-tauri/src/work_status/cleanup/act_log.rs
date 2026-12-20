//! One line per cleanup act, written before the act and again with its result: time, action,
//! branch and head sha. Never a path. The last 1,000 lines stay.

use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};

const KEPT_LINES: usize = 1_000;
/// Trimmed only past this size, so a run rewrites the file at most now and then.
const TRIM_AFTER_BYTES: u64 = 256 * 1024;

#[derive(serde::Serialize)]
struct Line<'a> {
    at: u64,
    action: &'a str,
    branch: Option<&'a str>,
    sha: &'a str,
    result: &'a str,
}

pub(super) struct ActLog {
    path: PathBuf,
}

impl ActLog {
    pub(super) fn at(path: &Path) -> Self {
        Self {
            path: path.to_path_buf(),
        }
    }

    /// Appends one line; an act whose line cannot be written does not run.
    pub(super) fn write(
        &self,
        action: &str,
        branch: Option<&str>,
        sha: &str,
        result: &str,
    ) -> std::io::Result<()> {
        let at = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|elapsed| elapsed.as_secs())
            .unwrap_or(0);
        let mut text = serde_json::to_string(&Line {
            at,
            action,
            branch,
            sha,
            result,
        })
        .map_err(std::io::Error::other)?;
        text.push('\n');
        if let Some(folder) = self.path.parent() {
            std::fs::create_dir_all(folder)?;
        }
        let mut options = OpenOptions::new();
        options.create(true).append(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&self.path)?;
        file.write_all(text.as_bytes())?;
        file.sync_data()?;
        if file.metadata()?.len() > TRIM_AFTER_BYTES {
            self.trim()?;
        }
        Ok(())
    }

    fn trim(&self) -> std::io::Result<()> {
        let text = std::fs::read_to_string(&self.path)?;
        let lines: Vec<&str> = text.lines().collect();
        let kept = lines
            .get(lines.len().saturating_sub(KEPT_LINES)..)
            .unwrap_or_default()
            .join("\n")
            + "\n";
        let next = self.path.with_extension("log.next");
        std::fs::write(&next, kept)?;
        std::fs::rename(next, &self.path)
    }
}
