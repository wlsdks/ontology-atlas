use hand_rules::names::AppCopy;
use hand_rules::shut::Declares;

/// One app of this computer, as its bundle tells it.
#[derive(Clone, Debug)]
pub struct InstalledApp {
    pub copy: AppCopy,
    pub name: String,
    pub declares: Declares,
    pub is_running: bool,
}

/// Every app of this computer. None is looked for yet.
pub(crate) const fn installed_apps() -> Vec<InstalledApp> {
    Vec::new()
}
