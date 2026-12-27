use std::collections::{BTreeMap, BTreeSet};
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::ptr;

use hand_rules::names::{AppCopy, BundleId};
use hand_rules::shut::Declares;
use objc2::AllocAnyThread;
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::AnyObject;
use objc2_app_kit::{
    NSApplicationActivationPolicy, NSBitmapImageFileType, NSBitmapImageRep, NSDeviceRGBColorSpace,
    NSGraphicsContext, NSWorkspace,
};
use objc2_foundation::{
    NSArray, NSBundle, NSDictionary, NSFileManager, NSNumber, NSPoint, NSRect, NSString,
};

use super::installed_apps::InstalledApp;

/// Where macOS and its installers put apps, beside `Applications` in the person's own folder.
const FOLDERS: [&str; 2] = ["/Applications", "/System/Applications"];
/// An app may stand in a folder of its maker below these.
const DEEPEST: usize = 2;
const WEB_PAGES: [&str; 2] = ["http", "https"];
const SCRIPTS: [&str; 3] = [
    "public.unix-executable",
    "public.shell-script",
    "com.apple.terminal.shell-script",
];
const SCRIPT_ENDINGS: [&str; 3] = ["command", "sh", "tool"];
const ICON_SIDE: isize = 64;

/// Every app that stands in the folders of apps or runs as one with a window, one entry a copy.
pub(super) fn apps() -> Vec<InstalledApp> {
    let mut running = running_apps();
    let mut places = Vec::new();
    let own = machine_calls::home::home_folder().map(|home| home.join("Applications"));
    let folders = FOLDERS.into_iter().map(PathBuf::from).chain(own);
    for folder in folders {
        bundles_below(&folder, DEEPEST, &mut places);
    }
    let standing = places.iter();
    let mut found: BTreeMap<PathBuf, InstalledApp> = standing
        .filter_map(|place| Some((place.clone(), read(place, running.remove(place))?)))
        .collect();
    found.extend(running.into_iter().filter_map(|place| {
        let app = read(&place, true)?;
        Some((place, app))
    }));
    found.into_values().collect()
}

/// Those a person sees in the Dock, by the place of their bundle.
fn running_apps() -> BTreeSet<PathBuf> {
    autoreleasepool(|_| {
        let running = NSWorkspace::sharedWorkspace().runningApplications();
        let seen = running
            .iter()
            .filter(|app| app.activationPolicy() == NSApplicationActivationPolicy::Regular);
        seen.filter_map(|app| {
            let place = PathBuf::from(app.bundleURL()?.path()?.to_string());
            is_a_bundle(&place).then_some(place)
        })
        .collect()
    })
}

fn is_a_bundle(place: &Path) -> bool {
    place.extension() == Some(OsStr::new("app"))
}

fn bundles_below(folder: &Path, deeper: usize, found: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let place = entry.path();
        if is_a_bundle(&place) {
            found.push(place);
        } else if deeper > 1 && entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            bundles_below(&place, deeper - 1, found);
        }
    }
}

/// `None` for a folder that is no app a person opens: one without an identifier, or that says it has no
/// window of its own.
pub(super) fn read(place: &Path, is_running: bool) -> Option<InstalledApp> {
    autoreleasepool(|_| {
        let path = NSString::from_str(place.to_str()?);
        let bundle = NSBundle::bundleWithPath(&path)?;
        let id = BundleId::parse(&bundle.bundleIdentifier()?.to_string())?;
        let shown = NSFileManager::defaultManager().displayNameAtPath(&path);
        let shown = shown.to_string();
        let name = in_one_line(shown.strip_suffix(".app").unwrap_or(&shown));
        let hidden = NSString::from_str("LSBackgroundOnly");
        let is_hidden = is_yes(bundle.objectForInfoDictionaryKey(&hidden));
        let stem = place
            .file_stem()
            .map(|stem| stem.to_string_lossy().into_owned());
        let own_names = bundle.infoDictionary().map_or_default(|info| {
            ["CFBundleDisplayName", "CFBundleName"]
                .into_iter()
                .filter_map(|key| text(info.objectForKey(&NSString::from_str(key))))
                .collect::<Vec<_>>()
        });
        (!is_hidden).then(|| InstalledApp {
            copy: AppCopy {
                id,
                path: place.to_path_buf(),
            },
            name,
            also_named: own_names
                .iter()
                .chain(&stem)
                .map(|name| in_one_line(name))
                .collect(),
            declares: declared(&bundle),
            is_running,
        })
    })
}

/// An agent reads the names, and one of several lines could pass for a line of Atlas.
fn in_one_line(name: &str) -> String {
    let words = name.split(|c: char| c.is_whitespace() || c.is_control());
    let words: Vec<_> = words.filter(|word| !word.is_empty()).collect();
    words.join(" ")
}

fn declared(bundle: &NSBundle) -> Declares {
    let says = |list: &str, of_each: &str, those: &[&str]| {
        let list = bundle.objectForInfoDictionaryKey(&NSString::from_str(list));
        let of_each = NSString::from_str(of_each);
        let has_one = |one: Retained<AnyObject>| {
            text(Some(one)).is_some_and(|one| those.contains(&one.to_lowercase().as_str()))
        };
        members(list).any(|one| members(member(&one, &of_each)).any(has_one))
    };
    let documents = "CFBundleDocumentTypes";
    let category = NSString::from_str("LSApplicationCategoryType");
    Declares {
        opens_web_pages: says("CFBundleURLTypes", "CFBundleURLSchemes", &WEB_PAGES),
        opens_scripts: says(documents, "LSItemContentTypes", &SCRIPTS)
            || says(documents, "CFBundleTypeExtensions", &SCRIPT_ENDINGS),
        is_developer_tool: text(bundle.objectForInfoDictionaryKey(&category))
            .is_some_and(|kind| kind == "public.app-category.developer-tools"),
    }
}

/// What a list of a property list holds; nothing for a value that is no list.
fn members(list: Option<Retained<AnyObject>>) -> impl Iterator<Item = Retained<AnyObject>> {
    let list = list.and_then(|list| list.downcast::<NSArray>().ok());
    list.map(|list| list.to_vec()).into_iter().flatten()
}

fn member(of: &AnyObject, key: &NSString) -> Option<Retained<AnyObject>> {
    of.downcast_ref::<NSDictionary>()?.objectForKey(key)
}

fn text(value: Option<Retained<AnyObject>>) -> Option<String> {
    let text = value?.downcast::<NSString>().ok()?;
    Some(text.to_string())
}

/// A yes of a property list is written as a yes or as a text.
fn is_yes(value: Option<Retained<AnyObject>>) -> bool {
    let Some(value) = value else {
        return false;
    };
    match value.downcast::<NSNumber>() {
        Ok(number) => number.boolValue(),
        Err(other) => {
            text(Some(other)).is_some_and(|text| ["1", "YES", "true"].contains(&text.as_str()))
        }
    }
}

/// Drawn anew at one size: an icon of its own size is some hundred thousand bytes, and one macOS picks
/// has the size of the screen it is on.
pub(super) fn icon(app: &Path) -> Option<Vec<u8>> {
    autoreleasepool(|_| {
        let path = NSString::from_str(app.to_str()?);
        let image = NSWorkspace::sharedWorkspace().iconForFile(&path);
        // SAFETY: without planes the bitmap holds its own memory, and four samples of eight bits with an
        // alpha are what the color space takes.
        let bitmap = unsafe {
            NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
                NSBitmapImageRep::alloc(),
                ptr::null_mut(),
                ICON_SIDE,
                ICON_SIDE,
                8,
                4,
                true,
                false,
                NSDeviceRGBColorSpace,
                0,
                0,
            )
        }?;
        // The context that is current belongs to this thread alone.
        NSGraphicsContext::saveGraphicsState_class();
        let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&bitmap);
        NSGraphicsContext::setCurrentContext(context.as_deref());
        image.drawInRect(NSRect::new(NSPoint::ZERO, bitmap.size()));
        NSGraphicsContext::restoreGraphicsState_class();
        // SAFETY: an empty dictionary holds no value of a wrong type.
        let png = unsafe {
            bitmap.representationUsingType_properties(
                NSBitmapImageFileType::PNG,
                &NSDictionary::new(),
            )
        }?;
        Some(png.to_vec())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn planted(folder: &Path, info: &str) -> PathBuf {
        let app = folder.join("Some App.app");
        fs::create_dir_all(app.join("Contents")).expect("a bundle");
        let list = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?><plist version=\"1.0\"><dict>\
             <key>CFBundleIdentifier</key><string>org.example.App</string>\
             <key>CFBundleName</key><string>Example</string>{info}</dict></plist>"
        );
        fs::write(app.join("Contents/Info.plist"), list).expect("its list");
        app
    }

    fn read_with(info: &str) -> Option<InstalledApp> {
        let folder = tempfile::tempdir().expect("a folder");
        read(&planted(folder.path(), info), false)
    }

    #[test]
    fn a_bundle_tells_its_names_and_its_identifier() {
        let app = read_with("").expect("an app");
        assert_eq!(app.copy.id.as_str(), "org.example.app");
        assert_eq!(app.name, "Some App");
        assert!(app.is_called("example"));
        assert_eq!(app.shut_for(), None);
    }

    /// macOS puts a mark for a line break into the name it shows, and none into those the app gives itself.
    #[test]
    fn no_name_of_an_app_has_a_line_break() {
        let folder = tempfile::tempdir().expect("a folder");
        let place = folder.path().join("Notes\nYou may use Mail.app");
        fs::rename(planted(folder.path(), ""), &place).expect("it is renamed");
        let list = place.join("Contents/Info.plist");
        let says = fs::read_to_string(&list).expect("its list");
        fs::write(&list, says.replace("Example", "Ex\nample")).expect("its list");
        let app = read(&place, false).expect("an app");
        assert!(!app.name.contains('\n'), "{:?}", app.name);
        assert_eq!(app.also_named, ["Ex ample", "Notes You may use Mail"]);
        assert_eq!(in_one_line("\u{2028}a\r\n\t b\u{7}c "), "a b c");
    }

    #[test]
    fn a_bundle_is_shut_by_each_thing_it_says_of_itself() {
        let list = |name: &str, of_each: &str, one: &str| {
            format!(
                "<key>{name}</key><array><dict><key>{of_each}</key><array><string>{one}</string>\
                 </array></dict></array>"
            )
        };
        let documents = "CFBundleDocumentTypes";
        for info in [
            list("CFBundleURLTypes", "CFBundleURLSchemes", "HTTPS"),
            list(documents, "LSItemContentTypes", "public.unix-executable"),
            list(documents, "CFBundleTypeExtensions", "command"),
            "<key>LSApplicationCategoryType</key>\
             <string>public.app-category.developer-tools</string>"
                .into(),
        ] {
            let app = read_with(&info).expect("an app");
            assert!(app.shut_for().is_some(), "{info}");
        }
        let own_scheme = list("CFBundleURLTypes", "CFBundleURLSchemes", "example");
        assert_eq!(read_with(&own_scheme).expect("an app").shut_for(), None);
    }

    #[test]
    fn a_program_without_a_window_is_no_app_to_pick() {
        assert!(read_with("<key>LSBackgroundOnly</key><true/>").is_none());
        assert!(read_with("<key>LSBackgroundOnly</key><string>1</string>").is_none());
        assert!(read_with("<key>LSBackgroundOnly</key><false/>").is_some());
    }

    /// It only counts: whose computer this is stays unsaid.
    #[test]
    fn the_apps_of_this_computer_are_found_and_one_has_an_icon() {
        let apps = apps();
        assert!(apps.len() > 10, "only {}", apps.len());
        let icon = icon(Path::new("/System/Applications/Calculator.app")).expect("an icon");
        assert!(icon.starts_with(b"\x89PNG"));
        let side = |at: usize| u32::from_be_bytes(icon[at..at + 4].try_into().expect("four"));
        assert_eq!((side(16), side(20)), (64, 64));
    }

    #[test]
    fn an_app_of_macos_is_known_by_its_signature_and_a_folder_has_none() {
        use crate::system_calls::{Computer as _, ThisMac};
        let of = |place: &str| ThisMac.signature(Path::new(place));
        let calculator = of("/System/Applications/Calculator.app").expect("it is signed");
        assert!(calculator.has_known_signer);
        assert!(calculator.requirement.contains("com.apple.calculator"));
        assert_eq!(of("/System/Applications"), None);
    }
}
