//! The window shows the app's own pages and nothing else. A link to another site is opened by the
//! system browser (`open_external_url`), and the updater and the agent programs' sign-in pages never
//! use this window.
//!
//! The limit: this rule sees only an address Rust can parse. `tauri-runtime-wry` 2.11.4 lets one it
//! cannot parse through without asking.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::{Manager, Runtime, Url};

/// Where Tauri serves the bundled pages (`AppManager::get_app_url`): WebView2 takes no custom scheme.
const BUNDLED_PAGES: &str = if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};

/// Refuses, for every way a page can be left, an address that is not the app's own.
pub(crate) fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("own-pages")
        .on_navigation(|webview, url| {
            let dev_server = webview
                .config()
                .build
                .dev_url
                .as_ref()
                .filter(|_| tauri::is_dev());
            let own = is_own_page(url, dev_server);
            if !own {
                // The scheme alone: the address may carry what a document or an agent wrote.
                log::warn!(
                    "the window stays: a {}: address is not an app page",
                    url.scheme()
                );
            }
            own
        })
        .build()
}

/// `dev_server` is the page server of `tauri dev`, absent from a built app.
fn is_own_page(url: &Url, dev_server: Option<&Url>) -> bool {
    if url.scheme() == "blob" {
        // WebKitGTK asks here before it saves a file the page made, such as an exported report; the
        // other webviews settle a saved file before this question.
        return cfg!(target_os = "linux")
            && Url::parse(url.path()).is_ok_and(|made_by| is_own_page(&made_by, dev_server));
    }
    let bundled = Url::parse(BUNDLED_PAGES).expect("a constant address");
    same_server(url, &bundled) || dev_server.is_some_and(|server| same_server(url, server))
}

/// Compared part by part: `Url::origin` is opaque, equal to nothing, for a scheme like `tauri:`.
fn same_server(url: &Url, server: &Url) -> bool {
    url.scheme() == server.scheme()
        && url.host_str() == server.host_str()
        && url.port_or_known_default() == server.port_or_known_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::plugin::Plugin;

    fn parsed(url: &str) -> Url {
        url.parse().expect("a test address")
    }

    #[test]
    fn every_page_of_the_app_is_allowed() {
        for path in [
            "",
            "/",
            "/ko/topology/?p=capabilities/map#main",
            "/en/mcp/?tab=connectors&install=e30",
        ] {
            let url = parsed(&format!("{BUNDLED_PAGES}{path}"));
            assert!(is_own_page(&url, None), "{url} was refused");
        }
    }

    #[test]
    fn no_other_address_is_allowed() {
        for url in [
            "https://ontologyatlas.com/en/",
            "https://example.com/",
            "https://tauri.localhost.example.com/",
            "tauri://localhost.example.com/",
            "tauri://elsewhere/",
            "tauri://localhost:8080/",
            "http://tauri.localhost:8080/",
            "http://localhost/",
            "http://127.0.0.1:3000/ko/",
            "ontology-atlas://mcp?install=e30",
            "file:///etc/hosts",
            "data:text/html,page",
            "javascript:void(0)",
            "about:blank",
            "mailto:someone@example.com",
            "blob:https://example.com/0f2d",
        ] {
            assert!(!is_own_page(&parsed(url), None), "{url} was allowed");
        }
    }

    #[test]
    fn the_dev_server_is_a_page_of_a_dev_build_only() {
        let server = parsed("http://127.0.0.1:3000");
        let page = parsed("http://127.0.0.1:3000/ko/topology/");
        assert!(is_own_page(&page, Some(&server)));
        assert!(!is_own_page(&page, None));
        assert!(!is_own_page(
            &parsed("http://127.0.0.1:3001/"),
            Some(&server)
        ));
        assert!(!is_own_page(
            &parsed("https://127.0.0.1:3000/"),
            Some(&server)
        ));
    }

    /// Only WebKitGTK puts a saved file through this question.
    #[test]
    fn a_file_the_page_made_is_saved_where_the_webview_asks() {
        let made = parsed(&format!("blob:{BUNDLED_PAGES}/0f2d"));
        assert_eq!(is_own_page(&made, None), cfg!(target_os = "linux"));
    }

    /// The hook as Tauri calls it for a window's navigation.
    #[test]
    fn the_windows_navigation_is_answered_by_this_rule() {
        let app = tauri::test::mock_app();
        let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        let mut plugin = plugin::<tauri::test::MockRuntime>();
        assert!(plugin.on_navigation(window.as_ref(), &parsed(&format!("{BUNDLED_PAGES}/ko/"))));
        assert!(!plugin.on_navigation(window.as_ref(), &parsed("https://example.com/")));
    }

    /// `run` needs a live event loop, so the registration is pinned in its code.
    #[test]
    fn the_app_registers_the_rule() {
        assert!(include_str!("../lib.rs").contains(".plugin(app_shell::own_pages::plugin())"));
    }
}
