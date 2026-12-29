use quiet_hand::never;
use serde::{Deserialize, Serialize};

use crate::names::BundleId;

/// Why an app stays shut, whatever the person or an agent asks for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ShutFor {
    /// Whatever runs a command or a script, another computer in a window among them.
    Terminal,
    Editor,
    Passwords,
    SystemSettings,
    AiApp,
    Finder,
    Browser,
    Atlas,
}

/// What a bundle says of itself in its Info.plist.
#[derive(Clone, Copy, Debug, Default)]
pub struct Declares {
    /// `http` or `https` in `CFBundleURLTypes`.
    pub opens_web_pages: bool,
    /// `public.unix-executable` or a shell script in `CFBundleDocumentTypes`.
    pub opens_scripts: bool,
    /// `LSApplicationCategoryType` is `public.app-category.developer-tools`.
    pub is_developer_tool: bool,
}

/// The apps Atlas adds to those of `quiet-hand`, whose own user may want a browser.
const ADDED: [(ShutFor, &[&str]); 3] = [
    (ShutFor::Atlas, &["dev.jinan."]),
    (ShutFor::Finder, &["com.apple.finder"]),
    (
        ShutFor::Browser,
        &[
            "app.zen-browser.",
            "com.apple.safari",
            "com.brave.browser",
            "com.duckduckgo.",
            "com.google.chrome",
            "com.kagi.",
            "com.microsoft.edgemac",
            "com.naver.whale",
            "com.operasoftware.",
            "com.vivaldi.",
            "company.thebrowser.",
            "org.chromium.",
            "org.mozilla.",
            "org.torproject.",
        ],
    ),
];

/// What the apps `quiet-hand` never presses are, by how their identifiers start. It shuts nothing itself,
/// so one that is missing here only gets the word for the rest of them, `Terminal`.
const KINDS: [(ShutFor, &[&str]); 4] = [
    (
        ShutFor::Editor,
        &[
            "com.apple.dt.xcode",
            "com.google.android.studio",
            "com.jetbrains.",
            "com.microsoft.vscode",
            "com.stablyai.orca",
            "com.sublimetext.",
            "com.trae.",
            "com.vscodium",
            "dev.kiro.",
            "dev.zed.",
        ],
    ),
    (
        ShutFor::Passwords,
        &[
            "com.1password.",
            "com.agilebits.",
            "com.apple.keychainaccess",
            "com.apple.passwords",
            "com.bitwarden.",
            "com.callpod.",
            "com.dashlane.",
            "com.keepersecurity.",
            "com.lastpass.",
            "com.markmcguill.strongbox",
            "com.nordsec.nordpass",
            "com.sibersystems.",
            "in.sinew.enpass",
            "me.proton.pass",
            "org.keepassxc.",
        ],
    ),
    (
        ShutFor::SystemSettings,
        &[
            "com.apple.activitymonitor",
            "com.apple.diskutility",
            "com.apple.localauthentication",
            "com.apple.migrateassistant",
            "com.apple.securityagent",
            "com.apple.systempreferences",
            "com.apple.voiceoverutility",
        ],
    ),
    (
        ShutFor::AiApp,
        &[
            "ai.elementlabs.",
            "ai.perplexity.",
            "app.msty.",
            "com.anthropic.",
            "com.apple.campo",
            "com.apple.siri",
            "com.electron.ollama",
            "com.exafunction.windsurf",
            "com.google.antigravity",
            "com.nousresearch.",
            "com.openai.",
            "com.todesktop.230313mzl4w4u92",
            "jan.ai.",
        ],
    ),
];

/// Apps for something else that run scripts or plugins anybody wrote, beside those `quiet-hand` knows. Each
/// identifier was read on 2026-12-27 in the app or in its public source. No such list is complete.
const ALSO_RUNS_CODE: [&str; 15] = [
    "com.calibre-ebook.",
    "com.colliderli.iina",
    "com.obsproject.obs-studio",
    "com.rstudio.desktop",
    "md.obsidian",
    "net.cozic.joplin-desktop",
    "net.kovidgoyal.calibre",
    "org.audacityteam.",
    "org.jupyter.",
    "org.kicad.",
    "org.krita",
    "org.libreoffice.",
    "org.qgis.",
    "org.videolan.vlc",
    "org.zotero.",
];

/// Whether an app the person may pick can also run any code, as Blender can. They are told before they say
/// yes, and a yes for every app is none for it.
pub fn runs_code(id: &BundleId) -> bool {
    let starts = |start: &&str| id.as_str().starts_with(start);
    quiet_hand::runs_code(id.as_str()) || ALSO_RUNS_CODE.iter().any(starts)
}

/// `None` is an app the person may pick. What a bundle declares can shut it and never open it.
pub fn shut_for(id: &BundleId, declares: Declares) -> Option<ShutFor> {
    if let Some(added) = kind_in(&ADDED, id) {
        return Some(added);
    }
    if never(id.as_str()) {
        return Some(kind_in(&KINDS, id).unwrap_or(ShutFor::Terminal));
    }
    if declares.opens_scripts {
        Some(ShutFor::Terminal)
    } else if declares.opens_web_pages {
        Some(ShutFor::Browser)
    } else {
        declares.is_developer_tool.then_some(ShutFor::Editor)
    }
}

fn kind_in(kinds: &[(ShutFor, &[&str])], id: &BundleId) -> Option<ShutFor> {
    let starts = |start: &&str| id.as_str().starts_with(start);
    kinds
        .iter()
        .find(|(_, those)| those.iter().any(starts))
        .map(|(kind, _)| *kind)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shut(id: &str, declares: Declares) -> Option<ShutFor> {
        shut_for(&BundleId::parse(id).expect("an identifier"), declares)
    }

    #[test]
    fn each_kind_of_never_app_is_shut_and_says_what_it_is() {
        for (id, kind) in [
            ("com.apple.Terminal", ShutFor::Terminal),
            ("com.raycast.macos", ShutFor::Terminal),
            ("org.python.IDLE", ShutFor::Terminal),
            ("com.apple.ActivityMonitor", ShutFor::SystemSettings),
            ("com.apple.ScreenSharing", ShutFor::Terminal),
            ("com.apple.apps.launcher", ShutFor::Terminal),
            ("com.microsoft.VSCode", ShutFor::Editor),
            ("com.1password.1password", ShutFor::Passwords),
            ("com.keepersecurity.keeper", ShutFor::Passwords),
            ("dev.kiro.desktop", ShutFor::Editor),
            ("ai.perplexity.mac", ShutFor::AiApp),
            ("com.apple.systempreferences", ShutFor::SystemSettings),
            ("com.anthropic.claudefordesktop", ShutFor::AiApp),
            ("com.apple.finder", ShutFor::Finder),
            ("com.apple.SafariTechnologyPreview", ShutFor::Browser),
            ("com.google.Chrome", ShutFor::Browser),
            ("org.mozilla.firefox", ShutFor::Browser),
            ("dev.jinan.ontology-atlas", ShutFor::Atlas),
            ("dev.jinan.ontology-atlas.hand", ShutFor::Atlas),
            ("dev.jinan.another", ShutFor::Atlas),
        ] {
            assert_eq!(shut(id, Declares::default()), Some(kind), "{id}");
        }
    }

    #[test]
    fn an_app_a_person_may_pick_is_open() {
        for id in [
            "com.apple.reminders",
            "com.apple.Notes",
            "org.blenderfoundation.blender",
            "dev.jinanother.app",
        ] {
            assert_eq!(shut(id, Declares::default()), None, "{id}");
        }
    }

    #[test]
    fn apps_with_scripts_or_plugins_are_known_to_run_code_and_notes_is_not() {
        let runs = |id| runs_code(&BundleId::parse(id).expect("an identifier"));
        for id in [
            "org.blenderfoundation.blender",
            "md.obsidian",
            "org.libreoffice.script",
            "com.obsproject.obs-studio",
            "org.qgis.qgis3",
            "org.zotero.zotero",
        ] {
            assert!(runs(id), "{id}");
            assert_eq!(shut(id, Declares::default()), None, "{id} can be picked");
        }
        assert!(!runs("com.apple.Notes"));
    }

    #[test]
    fn an_unknown_app_is_shut_by_what_its_bundle_says_of_itself() {
        let of = |opens_web_pages, opens_scripts, is_developer_tool| {
            let declares = Declares {
                opens_web_pages,
                opens_scripts,
                is_developer_tool,
            };
            shut("org.example.app", declares)
        };
        assert_eq!(of(true, false, false), Some(ShutFor::Browser));
        assert_eq!(of(false, true, false), Some(ShutFor::Terminal));
        assert_eq!(of(false, false, true), Some(ShutFor::Editor));
        assert_eq!(of(true, true, true), Some(ShutFor::Terminal));
    }

    #[test]
    fn every_kind_named_here_is_of_an_app_the_crate_never_presses() {
        for id in KINDS.iter().flat_map(|(_, those)| *those) {
            assert!(never(id), "{id}");
        }
    }
}
