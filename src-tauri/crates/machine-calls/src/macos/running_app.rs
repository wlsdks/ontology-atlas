use std::collections::HashMap;
use std::path::{Path, PathBuf};

use objc2::rc::autoreleasepool;
use objc2_app_kit::{NSRunningApplication, NSWorkspace};

fn folder_of(app: &NSRunningApplication) -> Option<PathBuf> {
    Some(app.bundleURL()?.path()?.to_string().into())
}

pub(crate) fn identifiers() -> HashMap<PathBuf, String> {
    autoreleasepool(|_| {
        let running = NSWorkspace::sharedWorkspace().runningApplications();
        let told = running
            .iter()
            .filter_map(|app| Some((folder_of(&app)?, app.bundleIdentifier()?.to_string())));
        told.collect()
    })
}

pub(crate) fn icon(app: &Path) -> Option<Vec<u8>> {
    autoreleasepool(|_| {
        let running = NSWorkspace::sharedWorkspace().runningApplications();
        let found = running
            .iter()
            .find(|one| folder_of(one).as_deref() == Some(app))?;
        super::app_bundle::png_of(&*found.icon()?)
    })
}
