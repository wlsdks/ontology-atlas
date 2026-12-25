use std::path::{Path, PathBuf};

use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};

/// What the system told, on a thread of its own.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Signal {
    /// A session of this settings folder began, ended or changed its state.
    Changed(PathBuf),
    /// Notices may have been lost, of any folder.
    SomeMissed,
}

/// Tells of the sessions of some settings folders until it is dropped.
#[derive(Debug)]
pub struct Watch {
    _watcher: Option<RecommendedWatcher>,
    unwatched: Vec<PathBuf>,
}

impl Watch {
    /// Watches the `sessions` folder of each of `settings`.
    pub fn on(settings: &[PathBuf], tell: impl Fn(Signal) + Send + 'static) -> Self {
        let places: Vec<(PathBuf, PathBuf)> = settings
            .iter()
            .map(|folder| (folder.join("sessions"), folder.clone()))
            .collect();
        let wanted = places.clone();
        let pass_on = move |event: notify::Result<Event>| match event {
            Ok(event) if !event.need_rescan() => {
                for (sessions, folder) in &places {
                    if event.paths.iter().any(|path| is_session_in(sessions, path)) {
                        tell(Signal::Changed(folder.clone()));
                    }
                }
            }
            _ => tell(Signal::SomeMissed),
        };
        let mut watcher = notify::recommended_watcher(pass_on).ok();
        let mut is_told_of = |sessions: &Path| {
            watcher.as_mut().is_some_and(|system| {
                let begun = system.watch(sessions, RecursiveMode::NonRecursive);
                begun.is_ok()
            })
        };
        let unwatched = wanted
            .into_iter()
            .filter(|(sessions, _)| !is_told_of(sessions))
            .map(|(_, folder)| folder)
            .collect();
        Self {
            _watcher: watcher,
            unwatched,
        }
    }

    /// The settings folders of which nothing will be told: most often one in which no session ever
    /// ran, so that it has no `sessions` folder yet.
    pub fn unwatched(&self) -> &[PathBuf] {
        &self.unwatched
    }
}

/// Whether `path` is a session's own file in `sessions`: a process number and `.json`.
fn is_session_in(sessions: &Path, path: &Path) -> bool {
    let pid = path.file_name().and_then(|name| name.to_str());
    let pid = pid.and_then(|name| name.strip_suffix(".json"));
    path.parent() == Some(sessions)
        && pid.is_some_and(|pid| !pid.is_empty() && pid.bytes().all(|byte| byte.is_ascii_digit()))
}
