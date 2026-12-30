use super::{WebAddress, may_go};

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
