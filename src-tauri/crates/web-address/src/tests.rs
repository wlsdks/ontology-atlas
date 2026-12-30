use super::{KeyboardTurn, StandingAddress, WebAddress, may_go, to_show};

#[test]
fn a_typed_address_is_read_as_a_browser_would() {
    for (typed, asked) in [
        ("https://example.com/a?b=c#d", "https://example.com/a?b=c#d"),
        ("HTTP://Example.com", "http://example.com/"),
        ("  example.com  ", "https://example.com/"),
        ("example.com/docs?q=1", "https://example.com/docs?q=1"),
        ("example.com:443/x", "https://example.com/x"),
        ("example.com:8443", "http://example.com:8443/"),
        ("localhost", "http://localhost/"),
        ("localhost:3000/ko", "http://localhost:3000/ko"),
        ("app.localhost:3000", "http://app.localhost:3000/"),
        ("127.0.0.1:5173", "http://127.0.0.1:5173/"),
        ("192.168.0.4", "http://192.168.0.4/"),
        ("[::1]:3000", "http://[::1]:3000/"),
        ("3000", "http://localhost:3000/"),
        (":3000/cart?id=1", "http://localhost:3000/cart?id=1"),
        (":5173", "http://localhost:5173/"),
        ("devbox:3000", "http://devbox:3000/"),
        ("한글.kr", "https://xn--bj0bj06e.kr/"),
    ] {
        let read = WebAddress::typed(typed).map(|address| address.to_string());
        assert_eq!(read.as_deref(), Ok(asked), "{typed}");
    }
}

#[test]
fn what_is_no_web_page_is_refused() {
    for typed in [
        "",
        "   ",
        "hello",
        "how do I test",
        "0",
        "70000",
        "javascript:alert(1)",
        "JavaScript://example.com/%0aalert(1)",
        "data:text/html,x",
        "file:///etc/hosts",
        "tauri://localhost/index.html",
        "ipc://localhost/secret",
        "asset://localhost/x",
        "ontology-atlas://mcp?install=e30",
        "about:blank",
        "mailto:a@b.example",
        "ftp://example.com",
        "http://",
        "https://shop.example@other.example/",
        "shop.example@other.example",
        "example.com:port",
        "example.com\nother.example",
    ] {
        assert!(WebAddress::typed(typed).is_err(), "{typed:?} was taken");
    }
    assert!(WebAddress::typed(&format!("example.com/{}", "a".repeat(9000))).is_err());
}

#[test]
fn a_page_goes_to_the_web_and_to_no_other_scheme() {
    for goes in [
        "https://example.com/",
        "http://localhost:3000/",
        "about:blank",
        "about:srcdoc",
    ] {
        assert!(may_go(goes), "{goes}");
    }
    for stays in [
        "tauri://localhost/",
        "ipc://localhost/secret",
        "asset://localhost/%2Fetc%2Fhosts",
        "ontology-atlas://mcp?install=e30",
        "file:///etc/hosts",
        "mailto:a@b.example",
        "javascript:alert(1)",
        "data:text/html,x",
        "blob:https://example.com/1",
        "about:config",
        "",
    ] {
        assert!(!may_go(stays), "{stays}");
    }
}

#[test]
fn a_name_in_front_of_the_host_is_never_shown() {
    for (url, shown) in [
        ("https://bank.example@evil.test/", "https://evil.test/"),
        (
            "https://www.bank.example:443@evil.test/login?a=b@c",
            "https://evil.test/login?a=b@c",
        ),
        (
            "http://name:word@127.0.0.1:3000/x",
            "http://127.0.0.1:3000/x",
        ),
        ("https://:word@evil.test/", "https://evil.test/"),
        (
            "https://example.com/@someone",
            "https://example.com/@someone",
        ),
        ("about:blank", "about:blank"),
        ("blob:https://example.com/1", "blob:https://example.com/1"),
        ("no address", ""),
    ] {
        assert_eq!(to_show(url), shown, "{url}");
    }
}

#[test]
fn a_page_that_has_not_come_lends_its_name_to_none() {
    let mut standing = StandingAddress::default();
    assert_eq!(standing.read(), None);
    standing.asks();
    standing.begins();
    assert_eq!(standing.read(), None);
    standing.comes("https://evil.test/");
    standing.rests("https://evil.test/#later");
    assert_eq!(standing.read(), Some("https://evil.test/#later"));
    // The page goes to one that never answers: what WebKit names meanwhile reaches neither `comes` nor `rests`.
    standing.begins();
    assert_eq!(standing.read(), Some("https://evil.test/#later"));
    standing.comes("https://bank.example/");
    assert_eq!(standing.read(), Some("https://bank.example/"));
}

#[test]
fn a_page_that_comes_while_atlas_asks_for_another_is_left_without_a_name() {
    let mut standing = StandingAddress::default();
    standing.begins();
    standing.comes("https://evil.test/");
    standing.begins();
    standing.asks();
    standing.comes("https://bank.example/");
    assert_eq!(standing.read(), Some(""));
    standing.begins();
    standing.comes("https://bank.example/");
    assert_eq!(standing.read(), Some("https://bank.example/"));
}

#[test]
fn a_hidden_page_never_has_the_keyboard() {
    let mut turn = KeyboardTurn::default();
    assert!(!turn.asks(), "it is not shown yet");
    assert!(turn.shows());
    assert!(!turn.shows(), "it is given once");
    assert!(turn.asks());
    turn.hides();
    assert!(!turn.asks());
    turn.hides();
    assert!(!turn.shows(), "the person went elsewhere meanwhile");
}
