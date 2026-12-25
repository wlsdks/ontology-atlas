//! Text stays as the person typed it. macOS turns straight quotes into curly ones, two dashes into a
//! long one, three dots into one character and the person's own shortcuts into their long form. An
//! agent and a Markdown file read each of those as other characters than the ones typed. The page
//! can refuse this only together with the spelling help, so the app refuses it for itself.

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2_foundation::{NSArgumentDomain, NSMutableDictionary, NSNumber, NSString, NSUserDefaults};

/// The settings `WebKit` reads, each before the person's own setting of the same thing. Spelling and
/// its correction are not among them.
const REWRITES: [&str; 3] = [
    "WebAutomaticQuoteSubstitutionEnabled",
    "WebAutomaticDashSubstitutionEnabled",
    "WebAutomaticTextReplacementEnabled",
];

/// Turns the rewriting off in this process alone: nothing is written to the person's preferences.
/// The domain of the launch arguments is the one in memory that stands above every saved setting;
/// arguments given there stay. Call it before the first webview, which reads the settings once.
pub(crate) fn keep_typed_text_as_typed() {
    let defaults = NSUserDefaults::standardUserDefaults();
    // SAFETY: a constant string Foundation sets before any code of the app runs.
    let domain = unsafe { NSArgumentDomain };
    let settings: Retained<NSMutableDictionary<NSString, AnyObject>> =
        NSMutableDictionary::dictionaryWithDictionary(&defaults.volatileDomainForName(domain));
    let off = NSNumber::new_bool(false);
    for rewrite in REWRITES {
        settings.insert(&*NSString::from_str(rewrite), &*off);
    }
    // Setting a volatile domain that stands already is refused.
    defaults.removeVolatileDomainForName(domain);
    // SAFETY: the dictionary has string keys and property-list values, as a defaults domain needs.
    unsafe { defaults.setVolatileDomain_forName(&settings, domain) };
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A saved setting of the person's stands below, and none is written.
    #[test]
    fn stands_above_saved_settings_and_saves_nothing() {
        let defaults = NSUserDefaults::standardUserDefaults();
        let saved = |name: &str| {
            let own = NSString::from_str(&std::env::current_exe().map_or_else(
                |_| String::new(),
                |path| {
                    path.file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned()
                },
            ));
            defaults
                .persistentDomainForName(&own)
                .is_some_and(|domain| domain.objectForKey(&NSString::from_str(name)).is_some())
        };
        keep_typed_text_as_typed();
        // Twice, since a domain that stands already is refused.
        keep_typed_text_as_typed();
        // SAFETY: as above.
        let domain = defaults.volatileDomainForName(unsafe { NSArgumentDomain });
        for rewrite in REWRITES {
            let key = NSString::from_str(rewrite);
            assert!(domain.objectForKey(&key).is_some(), "{rewrite} is not set");
            assert!(!defaults.boolForKey(&key), "{rewrite} is on");
            assert!(!saved(rewrite), "{rewrite} was saved");
        }
    }
}
