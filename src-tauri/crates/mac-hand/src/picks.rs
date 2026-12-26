use hand_rules::names::AppPicked;

use crate::permission::known;
use crate::state::{AppId, AppName, PickRow};

/// The apps the person picked.
#[derive(Debug, Default)]
pub(crate) struct Picks(Vec<AppPicked>);

impl Picks {
    pub(crate) fn rows(&self) -> Vec<PickRow> {
        self.0.iter().map(row_of).collect()
    }

    pub(crate) fn find(&self, id: &str) -> Option<&AppPicked> {
        self.0.iter().find(|picked| picked.app.id.as_str() == id)
    }
}

fn row_of(picked: &AppPicked) -> PickRow {
    let AppName { id, name } = AppName::from(picked);
    PickRow {
        id,
        name,
        permission: known(),
        last: None,
    }
}

/// Whether `id` is of an app in `picks`.
pub(crate) fn is_picked(picks: &Picks, id: &AppId) -> bool {
    picks.find(id.as_str()).is_some()
}

#[cfg(test)]
pub(crate) fn picked(id: &str, name: &str) -> Picks {
    use hand_rules::names::{AppCopy, BundleId};

    Picks(vec![AppPicked {
        app: AppCopy {
            id: BundleId::parse(id).expect("an identifier"),
            path: format!("/Applications/{name}.app").into(),
        },
        name: name.into(),
        at_ms: 0,
    }])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::HandPermission;

    #[test]
    fn an_app_is_found_by_its_identifier_and_its_permission_is_not_guessed() {
        let picks = picked("com.apple.Reminders", "미리 알림");
        assert!(picks.find("com.apple.reminders").is_some());
        assert!(picks.find("미리 알림").is_none());
        let rows = picks.rows();
        assert_eq!(rows[0].permission, HandPermission::Unknown);
        assert_eq!(rows[0].name, "미리 알림");
    }
}
