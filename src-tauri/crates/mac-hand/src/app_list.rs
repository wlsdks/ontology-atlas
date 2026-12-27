use atlas_contract::{Count, wire};
use hand_rules::shut::runs_code;

use crate::picks::Picks;
use crate::state::{AppId, ShutFor};
use crate::system_calls::installed_apps::InstalledApp;

/// More than a person reads through; they type a part of the name instead.
const MOST_OTHERS: usize = 60;

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct AppRow {
    id: AppId,
    name: String,
    is_picked: bool,
    /// Why it cannot be picked. `null` for an app that can.
    shut_for: Option<ShutFor>,
    /// It can be picked, and can run any code.
    runs_code: bool,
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

/// By name. One that has several copies stands here once for each.
pub(crate) fn apps_found(installed: &[InstalledApp], find: &str, picks: &Picks) -> AppsFound {
    let mut those: Vec<_> = installed
        .iter()
        .filter(|app| app.has_in_its_name(find))
        .collect();
    those.sort_by_cached_key(|app| app.name.to_lowercase());
    let row = |app: &InstalledApp| AppRow {
        id: AppId::from(&app.copy.id),
        name: app.name.clone(),
        is_picked: picks.has(&app.copy),
        shut_for: app.shut_for().map(ShutFor::from),
        runs_code: runs_code(&app.copy.id),
    };
    let (open, others): (Vec<_>, Vec<_>) = those.into_iter().partition(|app| app.is_running);
    let more = others.len().saturating_sub(MOST_OTHERS);
    AppsFound {
        open: open.into_iter().map(row).collect(),
        others: others.into_iter().take(MOST_OTHERS).map(row).collect(),
        more: u64::try_from(more).map_or_else(|_| Count::default(), Count::of),
    }
}

#[cfg(test)]
mod tests {
    use hand_rules::names::AppPicked;

    use super::*;
    use crate::planted::installed;

    #[test]
    fn an_app_is_found_by_its_name_and_told_whether_it_can_be_picked() {
        let mut reminders = installed("com.apple.reminders", "미리 알림");
        reminders.also_named = vec!["Reminders".into()];
        reminders.is_running = true;
        let mut picks = Picks::default();
        picks.add(AppPicked {
            app: reminders.copy.clone(),
            name: reminders.name.clone(),
            requirement: String::new(),
            at_ms: 0,
        });
        let apps = [
            reminders,
            installed("com.apple.Terminal", "Terminal"),
            installed("com.apple.Notes", "Notes"),
            installed("org.blenderfoundation.blender", "Blender"),
        ];
        let all = apps_found(&apps, " ", &picks);
        assert!(all.open[0].is_picked);
        let others = all
            .others
            .iter()
            .map(|row| (row.name.as_str(), row.shut_for, row.runs_code));
        let expected = [
            ("Blender", None, true),
            ("Notes", None, false),
            ("Terminal", Some(ShutFor::Terminal), false),
        ];
        assert_eq!(others.collect::<Vec<_>>(), expected);

        assert_eq!(apps_found(&apps, "note", &picks).others.len(), 1);
        assert_eq!(apps_found(&apps, "remind", &picks).open.len(), 1);
        assert_eq!(apps_found(&apps, "mail", &picks), AppsFound::default());
    }

    #[test]
    fn a_long_list_says_how_many_more_there_are() {
        let app = |n: usize| installed(&format!("org.example.a{n}"), &format!("App {n}"));
        let apps: Vec<_> = (0..MOST_OTHERS + 3).map(app).collect();
        let found = apps_found(&apps, "", &Picks::default());
        assert_eq!(
            (found.others.len(), found.more),
            (MOST_OTHERS, Count::of(3))
        );
    }
}
