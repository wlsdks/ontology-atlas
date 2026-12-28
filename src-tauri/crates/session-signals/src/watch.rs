use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use notify::event::ModifyKind;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};

/// What the system told, on a thread of its own.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Signal {
    /// The session of this process began, ended or changed its state.
    Changed { settings: PathBuf, process: u32 },
    /// The `sessions` folder itself came, went or was put in another's place, and nothing was told
    /// of the files in it, or the system stopped watching it. It is watched again only by a new `Watch`.
    FolderReplaced { settings: PathBuf },
    /// Notices may have been lost, of any folder.
    SomeMissed,
}

/// Tells of the sessions of some settings folders until it is dropped.
///
/// Dropping it may wait for `tell` to return, so it is dropped neither in `tell` nor while a lock is
/// held that `tell` takes. A signal may still arrive after the drop.
#[derive(Debug)]
pub struct Watch {
    _watcher: Option<RecommendedWatcher>,
    unwatched: Vec<PathBuf>,
}

/// The settings folders by where their `sessions` really lies, which two of them can share.
type Places = BTreeMap<PathBuf, Vec<PathBuf>>;

/// Where a folder really lies, behind every link, or nothing for one that is not there.
pub type LiesAt<'a> = &'a dyn Fn(&Path) -> Option<PathBuf>;

impl Watch {
    /// Watches the `sessions` folder of each of `settings`, where `held_by` says it lies: a link is
    /// followed now, and not again when it is pointed elsewhere.
    pub fn on(
        settings: &[PathBuf],
        held_by: LiesAt<'_>,
        tell: impl Fn(Signal) + Send + Sync + 'static,
    ) -> Self {
        let tell = Arc::new(tell);
        let mut places = Places::new();
        let mut wanted = Places::new();
        let mut awaited = Places::new();
        let mut unwatched = Vec::new();
        for folder in settings {
            if let Some(sessions) = held_by(&folder.join("sessions")) {
                let sharing = places.entry(sessions.clone()).or_default();
                sharing.push(folder.clone());
                wanted.entry(sessions).or_default().push(folder.clone());
            } else {
                unwatched.push(folder.clone());
                // Watched in its place, the settings folder tells when it gets one.
                if let Some(settings) = held_by(folder) {
                    let sharing = places.entry(settings.join("sessions")).or_default();
                    sharing.push(folder.clone());
                    awaited.entry(settings).or_default().push(folder.clone());
                }
            }
        }
        let tells = Arc::clone(&tell);
        let mut watcher = notify::recommended_watcher(move |event| {
            for signal in signals_of(&places, &event) {
                tells(signal);
            }
        })
        .ok();
        for (sessions, sharing) in wanted {
            let is_told_of = watcher.as_mut().is_some_and(|system| {
                let begun = system.watch(&sessions, RecursiveMode::NonRecursive);
                begun.is_ok()
            });
            if !is_told_of {
                unwatched.extend(sharing);
            }
        }
        for (settings, sharing) in awaited {
            if let Some(system) = watcher.as_mut() {
                // One that can not be watched is seen by the next look, as `could_watch_more` says.
                let _ = system.watch(&settings, RecursiveMode::NonRecursive);
            }
            // It may have come before the system began to watch.
            if held_by(&settings.join("sessions")).is_some() {
                for settings in sharing {
                    tell(Signal::FolderReplaced { settings });
                }
            }
        }
        Self {
            _watcher: watcher,
            unwatched,
        }
    }

    /// The settings folders whose sessions are not told of: most often one in which no session ever
    /// ran, so that it has no `sessions` folder yet. That it gets one is told as `FolderReplaced`.
    pub fn unwatched(&self) -> &[PathBuf] {
        &self.unwatched
    }

    /// Whether one of those has its `sessions` folder now, so that a new `Watch` may be told of it.
    pub fn could_watch_more(&self, held_by: LiesAt<'_>) -> bool {
        let mut unwatched = self.unwatched.iter();
        unwatched.any(|settings| held_by(&settings.join("sessions")).is_some())
    }
}

fn signals_of(places: &Places, event: &notify::Result<Event>) -> Vec<Signal> {
    let event = match event {
        Ok(event) => event,
        // Windows says so of a folder whose files went a moment before it, and its watch is over.
        Err(error) => {
            let of_folders = error.paths.iter().filter_map(|path| places.get(path));
            let ended: Vec<Signal> = of_folders
                .flatten()
                .cloned()
                .map(|settings| Signal::FolderReplaced { settings })
                .collect();
            return if ended.is_empty() {
                vec![Signal::SomeMissed]
            } else {
                ended
            };
        }
    };
    if event.need_rescan() {
        return vec![Signal::SomeMissed];
    }
    // Linux tells of a file that was only opened, which the list itself may do.
    if matches!(event.kind, EventKind::Access(_)) {
        return vec![];
    }
    let is_of_a_name = matches!(
        event.kind,
        EventKind::Create(_) | EventKind::Remove(_) | EventKind::Modify(ModifyKind::Name(_))
    );
    let mut signals = Vec::new();
    for path in &event.paths {
        let as_place = places.get(path).filter(|_| is_of_a_name);
        for settings in as_place.into_iter().flatten().cloned() {
            signals.push(Signal::FolderReplaced { settings });
        }
        let sharing = path.parent().and_then(|sessions| places.get(sessions));
        if let (Some(sharing), Some(process)) = (sharing, process_of(path)) {
            for settings in sharing.iter().cloned() {
                signals.push(Signal::Changed { settings, process });
            }
        }
    }
    signals
}

/// The process whose session's own file this is, `<pid>.json`. A key beside it is no such file.
fn process_of(path: &Path) -> Option<u32> {
    let pid = path.file_name()?.to_str()?.strip_suffix(".json")?;
    let is_a_number = pid.bytes().all(|byte| byte.is_ascii_digit());
    pid.parse().ok().filter(|_| is_a_number)
}

#[cfg(test)]
mod tests {
    use notify::event::{AccessKind, CreateKind, DataChange, Flag, RemoveKind};

    use super::*;

    fn told(kind: EventKind, paths: &[&str]) -> Vec<Signal> {
        let places = Places::from([
            ("/real".into(), vec!["/own".into(), "/work".into()]),
            ("/other/sessions".into(), vec!["/other".into()]),
        ]);
        let paths = paths.iter().map(PathBuf::from).collect();
        let event = Event {
            paths,
            ..Event::new(kind)
        };
        signals_of(&places, &Ok(event))
    }

    fn changed(settings: &str, process: u32) -> Signal {
        let settings = settings.into();
        Signal::Changed { settings, process }
    }

    const WRITTEN: EventKind = EventKind::Modify(ModifyKind::Data(DataChange::Content));

    #[test]
    fn a_write_is_told_for_every_settings_folder_that_shares_the_place() {
        let paths = ["/real/7.json", "/other/sessions/8.json"];
        let expected = [
            changed("/own", 7),
            changed("/work", 7),
            changed("/other", 8),
        ];
        assert_eq!(told(WRITTEN, &paths), expected);
    }

    #[test]
    fn only_a_sessions_own_file_counts() {
        for path in [
            "/real/7.key",
            "/real/7.abc.key",
            "/real/.json",
            "/real/+7.json",
            "/real/notes.json",
            "/real/7.json/8.json",
            "/elsewhere/7.json",
            "/real",
        ] {
            assert_eq!(told(WRITTEN, &[path]), [], "{path}");
        }
    }

    #[test]
    fn a_file_that_was_only_opened_is_no_change() {
        assert_eq!(
            told(EventKind::Access(AccessKind::Any), &["/real/7.json"]),
            []
        );
    }

    #[test]
    fn a_folder_that_comes_or_goes_is_told_as_replaced() {
        for kind in [
            EventKind::Create(CreateKind::Folder),
            EventKind::Remove(RemoveKind::Folder),
        ] {
            let settings = "/other".into();
            let replaced = Signal::FolderReplaced { settings };
            assert_eq!(told(kind, &["/other/sessions"]), [replaced]);
        }
    }

    #[test]
    fn an_error_of_a_watched_folder_ends_its_watch() {
        let places = Places::from([("/real".into(), vec!["/own".into(), "/work".into()])]);
        let error = notify::Error::generic("gone").add_path("/real".into());
        let ended = ["/own", "/work"].map(|settings| Signal::FolderReplaced {
            settings: settings.into(),
        });
        assert_eq!(signals_of(&places, &Err(error)), ended);
    }

    #[test]
    fn a_lost_notice_and_an_error_of_no_folder_are_told_as_missed() {
        let lost = Event::new(EventKind::Other).set_flag(Flag::Rescan);
        for event in [Ok(lost), Err(notify::Error::generic("broken"))] {
            assert_eq!(signals_of(&Places::new(), &event), [Signal::SomeMissed]);
        }
    }
}
