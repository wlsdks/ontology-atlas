//! Starting an app by its place, through LaunchServices, so that it is no child of Atlas and answers for
//! itself.

use std::path::Path;
use std::sync::mpsc::{SyncSender, sync_channel};
use std::time::Duration;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2_app_kit::{NSRunningApplication, NSWorkspace, NSWorkspaceOpenConfiguration};
use objc2_foundation::{NSArray, NSError, NSString, NSURL};

/// macOS answers once the app has started; one on a slow disk takes this long.
const STARTS_WITHIN: Duration = Duration::from_secs(30);

/// It opens the same list on every macOS that Atlas runs on, whatever that macOS calls it.
const PERMISSION_PAGE: &str =
    "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Accessibility";

pub(super) fn open_permission_page() -> bool {
    NSURL::URLWithString(&NSString::from_str(PERMISSION_PAGE))
        .is_some_and(|page| NSWorkspace::sharedWorkspace().openURL(&page))
}

pub(super) fn open_behind(app: &Path) -> bool {
    open(app, &configuration()).is_some()
}

/// A program that was started for Atlas alone.
#[derive(Debug)]
pub(crate) struct Opened(Retained<NSRunningApplication>);

impl Opened {
    pub(crate) fn pid(&self) -> Option<u32> {
        u32::try_from(self.0.processIdentifier()).ok()
    }

    pub(crate) fn has_ended(&self) -> bool {
        self.0.isTerminated()
    }

    pub(crate) fn end_now(&self) {
        self.0.forceTerminate();
    }
}

/// A new instance of its own, also where another Atlas has one running, which only `argument` tells apart.
pub(crate) fn open_for_atlas_alone(app: &Path, argument: &str) -> Option<Opened> {
    let configuration = configuration();
    configuration.setCreatesNewApplicationInstance(true);
    configuration.setAllowsRunningApplicationSubstitution(false);
    configuration.setArguments(&NSArray::from_retained_slice(&[NSString::from_str(
        argument,
    )]));
    open(app, &configuration).map(Opened)
}

fn configuration() -> Retained<NSWorkspaceOpenConfiguration> {
    let configuration = NSWorkspaceOpenConfiguration::configuration();
    configuration.setActivates(false);
    configuration.setAddsToRecentItems(false);
    configuration.setPromptsUserIfNeeded(false);
    configuration
}

fn open(
    app: &Path,
    configuration: &NSWorkspaceOpenConfiguration,
) -> Option<Retained<NSRunningApplication>> {
    let (tells, told): (SyncSender<Option<Retained<NSRunningApplication>>>, _) = sync_channel(1);
    let answered = RcBlock::new(move |app: *mut NSRunningApplication, _: *mut NSError| {
        // SAFETY: AppKit hands over null or an app that lives as long as this call; it is retained here.
        let app = unsafe { Retained::retain(app) };
        let _ = tells.try_send(app);
    });
    let place = NSURL::fileURLWithPath(&NSString::from_str(app.to_str()?));
    NSWorkspace::sharedWorkspace().openApplicationAtURL_configuration_completionHandler(
        &place,
        configuration,
        Some(&answered),
    );
    told.recv_timeout(STARTS_WITHIN).ok().flatten()
}
