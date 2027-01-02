//! The two pages over the taskbar and what a press in one says. They hold no rule, get finished words as
//! data and load nothing but what stands here.

use tauri::Url;
use tauri::http::{Response, StatusCode, header};

pub(super) const SCHEME: &str = "taskbar";
/// Of every window that shows one.
const LABELS: &str = "taskbar-";
pub(super) const PANEL_LABEL: &str = "taskbar-panel";

/// Nothing from elsewhere, and no way to call Atlas: a press is read off an address it never goes to.
const ONLY_ITS_OWN: &str =
    "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'";

const HTML: &str = "text/html";
const CSS: &str = "text/css";
const SCRIPT: &str = "text/javascript";

macro_rules! sheet {
    ($path:literal) => {
        (
            "image/png",
            include_bytes!(concat!("../../../../assets/brand/moru/", $path)).as_slice(),
        )
    };
}

fn file(path: &str) -> Option<(&'static str, &'static [u8])> {
    let text = |kind, text: &'static str| Some((kind, text.as_bytes()));
    match path {
        "/moru.html" => text(HTML, include_str!("page/moru.html")),
        "/panel.html" => text(HTML, include_str!("page/panel.html")),
        "/shared.css" => text(CSS, include_str!("page/shared.css")),
        "/moru.css" => text(CSS, include_str!("page/moru.css")),
        "/panel.css" => text(CSS, include_str!("page/panel.css")),
        "/figure.js" => text(SCRIPT, include_str!("page/figure.js")),
        "/clip-times.js" => text(SCRIPT, include_str!("page/clip-times.js")),
        "/moru.js" => text(SCRIPT, include_str!("page/moru.js")),
        "/panel.js" => text(SCRIPT, include_str!("page/panel.js")),
        "/peeks.png" => Some(sheet!("entrances/moru-peeks.png")),
        "/heads-up.png" => Some(sheet!("sprites/128/authored/moru-heads-up.png")),
        "/proud.png" => Some(sheet!("sprites/128/authored/moru-proud.png")),
        "/cut-off.png" => Some(sheet!("sprites/128/authored/moru-cut-off.png")),
        "/nod-off.png" => Some(sheet!("sprites/128/authored/moru-nod-off.png")),
        _ => None,
    }
}

pub(super) fn answer(path: &str) -> Response<Vec<u8>> {
    let (status, kind, bytes) = file(path).map_or(
        (StatusCode::NOT_FOUND, "text/plain", [].as_slice()),
        |(kind, bytes)| (StatusCode::OK, kind, bytes),
    );
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, kind)
        .header(header::CONTENT_SECURITY_POLICY, ONLY_ITS_OWN)
        .body(bytes.to_vec())
        .unwrap_or_default()
}

/// Whether the window of that label shows one of these pages at that address, or is pressed there.
pub(in crate::app_shell) fn is_own(label: &str, url: &Url) -> bool {
    let (scheme, host) = if cfg!(windows) {
        // WebView2 takes no scheme of an app, so `wry` serves it as a host.
        ("http", "taskbar.localhost")
    } else {
        (SCHEME, "localhost")
    };
    label.starts_with(LABELS) && url.scheme() == scheme && url.host_str() == Some(host)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Press {
    /// What Moru is out for.
    Open,
    /// He may go.
    Leave,
    PointsAt(bool),
    /// By its terminal.
    Task(String),
    Atlas,
    Quit,
    Close,
}

impl Press {
    pub(super) fn read(url: &Url) -> Option<Self> {
        let pressed = url.path().strip_prefix("/press/")?;
        Some(match pressed {
            "open" => Self::Open,
            "leave" => Self::Leave,
            "over" => Self::PointsAt(true),
            "away" => Self::PointsAt(false),
            "atlas" => Self::Atlas,
            "quit" => Self::Quit,
            "close" => Self::Close,
            "task" => Self::Task(url.query_pairs().next()?.1.into_owned()),
            _ => return None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(path: &str) -> Url {
        let server = if cfg!(windows) {
            "http://taskbar.localhost"
        } else {
            "taskbar://localhost"
        };
        format!("{server}{path}").parse().expect("a test address")
    }

    #[test]
    fn each_file_a_page_names_is_served_and_nothing_else() {
        for page in ["/moru.html", "/panel.html"] {
            let text = String::from_utf8(answer(page).into_body()).unwrap();
            let named = text
                .split('"')
                .filter(|part| [".js", ".css"].iter().any(|end| part.ends_with(end)));
            for name in named {
                assert!(file(&format!("/{name}")).is_some(), "{page} names {name}");
            }
        }
        for clip in ["peeks", "heads-up", "proud", "cut-off", "nod-off"] {
            assert!(file(&format!("/{clip}.png")).is_some(), "{clip}");
            assert!(include_str!("page/clip-times.js").contains(&format!("'{clip}'")));
        }
        assert_eq!(answer("/index.html").status(), StatusCode::NOT_FOUND);
    }

    #[test]
    fn a_press_is_read_off_its_address() {
        assert_eq!(Press::read(&at("/press/open")), Some(Press::Open));
        assert_eq!(
            Press::read(&at("/press/task?id=a%2Fb%20c")),
            Some(Press::Task("a/b c".into()))
        );
        assert_eq!(Press::read(&at("/press/other")), None);
        assert_eq!(Press::read(&at("/moru.html")), None);
    }

    #[test]
    fn only_the_windows_over_the_taskbar_show_these_pages() {
        assert!(is_own(PANEL_LABEL, &at("/panel.html")));
        assert!(!is_own("main", &at("/panel.html")));
        let elsewhere = "https://example.com/panel.html".parse().unwrap();
        assert!(!is_own(PANEL_LABEL, &elsewhere));
    }
}
