use super::*;

/// `https:/evil.example/x://good.example/` read as text names `good.example`.
#[test]
fn a_line_names_the_host_an_address_connects_to_however_it_is_spelled() {
    for elsewhere in [
        "https:/evil.example/x://good.example/",
        "https:///evil.example/a",
        "https:evil.example/x://good.example/",
        "https:\\\\evil.example\\x://good.example/",
        "https://EVIL.example:443/a",
    ] {
        assert_eq!(host_of(elsewhere), "evil.example", "{elsewhere}");
        let read = Address::read(elsewhere).unwrap();
        assert_eq!(read.host(), "evil.example", "{elsewhere}");
        assert_eq!(read.url().host_str(), Some("evil.example"), "{elsewhere}");
    }
    assert_eq!(host_of("http://[::1]:11434/v1"), "[::1]:11434");
    assert_eq!(host_of("no address"), "");
}

#[test]
fn a_body_goes_in_the_clear_only_to_this_computer_and_never_with_a_password() {
    for (address, code) in [
        ("http://good.example/", "endpoint-plaintext-blocked"),
        ("http:/good.example/", "endpoint-plaintext-blocked"),
        ("http://192.168.0.4:11434/", "endpoint-plaintext-blocked"),
        ("ftp://localhost/", "endpoint-scheme-unsupported"),
        (
            "https://good.example@evil.example/",
            "endpoint-credentials-in-url",
        ),
        (
            "https://id:word@good.example/",
            "endpoint-credentials-in-url",
        ),
        ("good.example", "endpoint-invalid-characters"),
    ] {
        assert_eq!(
            Address::read(address).err(),
            Some(code.to_string()),
            "{address}"
        );
    }
    for this_computer in [
        "http://localhost:11434/v1",
        "http://127.0.0.1:1",
        "http://[::1]:8080",
    ] {
        assert!(Address::read(this_computer).is_ok(), "{this_computer}");
    }
}
