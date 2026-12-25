//! What the conversation is told while npx downloads its adapter for the first time.

use super::AcpSessions;
use agent_setup::launch::AcpLaunch;
use agent_setup::launch::npx_cache::{self, NpxCachePreflight, NpxEntryHealth};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Manager};

const LOOK_EVERY: Duration = Duration::from_secs(1);

/// A download nobody sees the end of is not watched for ever.
const LOOKS: u32 = 20 * 60;

const BYTES_PER_MB: u64 = 1024 * 1024;

pub(super) struct FirstRun {
    notice: String,
    /// None when only a repair failed, which leaves nothing to measure.
    download: Option<Download>,
}

#[derive(Clone)]
struct Download {
    entry: PathBuf,
    package: String,
}

enum Look {
    Done,
    Megabytes(u64),
}

impl Download {
    fn look(&self) -> Look {
        if npx_cache::npx_entry_health(&self.entry, &self.package) == NpxEntryHealth::Usable {
            return Look::Done;
        }
        Look::Megabytes(npx_cache::dir_size_bytes(&self.entry) / BYTES_PER_MB)
    }
}

impl FirstRun {
    pub(super) fn of(
        npx: &NpxCachePreflight,
        launch: &AcpLaunch,
        home: Option<&Path>,
    ) -> Option<Self> {
        let download = || {
            Some(Download {
                entry: npx_cache::npx_cache_entry_for_launch(launch, home)?,
                package: npx_cache::npx_launch_package(launch)?.to_string(),
            })
        };
        let (notice, download) = match npx {
            NpxCachePreflight::FirstDownload => ("npx-first-run-download".to_string(), download()),
            NpxCachePreflight::HealedBrokenEntry { reason } => (
                format!("npx-first-run-download:healed:{reason}"),
                download(),
            ),
            // The reason, so the screen can explain the repeat failure.
            NpxCachePreflight::HealFailed { reason, error } => {
                (format!("npx-cache-heal-failed:{reason}:{error}"), None)
            }
            NpxCachePreflight::NotNpx
            | NpxCachePreflight::CacheUnknown
            | NpxCachePreflight::CacheReady => return None,
        };
        Some(Self { notice, download })
    }

    /// Tells what happens until the download is done or the session is gone.
    pub(super) async fn tell(self, app: AppHandle, session_id: String, tell: impl Fn(String)) {
        tell(self.notice);
        let Some(download) = self.download else {
            return;
        };
        for _ in 0..LOOKS {
            tokio::time::sleep(LOOK_EVERY).await;
            let is_running = app
                .try_state::<AcpSessions>()
                .is_some_and(|sessions| sessions.contains(&session_id));
            if !is_running {
                return;
            }
            let looked = download.clone();
            match tauri::async_runtime::spawn_blocking(move || looked.look()).await {
                Ok(Look::Done) => return tell("npx-download-done".to_string()),
                Ok(Look::Megabytes(mb)) => tell(format!("npx-download-progress:{mb}")),
                Err(_) => return,
            }
        }
    }
}
