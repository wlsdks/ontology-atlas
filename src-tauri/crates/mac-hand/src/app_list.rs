use atlas_contract::{Count, wire};
use hand_rules::shut::shut_for;

use crate::picks::{Picks, is_picked};
use crate::state::{AppId, ShutFor};
use crate::system_calls::installed_apps::InstalledApp;

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct AppRow {
    id: AppId,
    name: String,
    is_picked: bool,
    /// Why it cannot be picked. `null` for an app that can.
    shut_for: Option<ShutFor>,
}

/// The apps of this computer whose name has what the person looks for.
#[wire(output)]
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct AppsFound {
    /// Those that run.
    open: Vec<AppRow>,
    others: Vec<AppRow>,
    /// How many more there are than these.
    more: Count,
}

pub(crate) fn apps_found(installed: Vec<InstalledApp>, find: &str, picks: &Picks) -> AppsFound {
    let wanted = find.trim().to_lowercase();
    let mut found = AppsFound::default();
    for app in installed {
        if !app.name.to_lowercase().contains(&wanted) {
            continue;
        }
        let id = AppId::from(&app.copy.id);
        let row = AppRow {
            is_picked: is_picked(picks, &id),
            shut_for: shut_for(&app.copy.id, app.declares).map(ShutFor::from),
            id,
            name: app.name,
        };
        if app.is_running {
            found.open.push(row);
        } else {
            found.others.push(row);
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use hand_rules::names::{AppCopy, BundleId};
    use hand_rules::shut::Declares;

    use super::*;
    use crate::picks::picked;

    fn installed(id: &str, name: &str, is_running: bool) -> InstalledApp {
        InstalledApp {
            copy: AppCopy {
                id: BundleId::parse(id).expect("an identifier"),
                path: format!("/Applications/{name}.app").into(),
            },
            name: name.into(),
            declares: Declares::default(),
            is_running,
        }
    }

    #[test]
    fn an_app_is_found_by_its_name_and_told_whether_it_can_be_picked() {
        let apps = vec![
            installed("com.apple.reminders", "미리 알림", true),
            installed("com.apple.Terminal", "Terminal", false),
            installed("com.apple.Notes", "Notes", false),
        ];
        let picks = picked("com.apple.reminders", "미리 알림");
        let all = apps_found(apps.clone(), " ", &picks);
        assert_eq!((all.open.len(), all.others.len()), (1, 2));
        assert!(all.open[0].is_picked);
        assert_eq!(all.others[0].shut_for, Some(ShutFor::Terminal));

        let found = apps_found(apps, "note", &picks);
        assert!(found.open.is_empty());
        assert_eq!(found.others[0].name, "Notes");
        assert_eq!(found.others[0].shut_for, None);
    }
}
