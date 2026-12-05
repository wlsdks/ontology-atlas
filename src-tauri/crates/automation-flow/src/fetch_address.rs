//! The one address a file may hold: where a fetch reads from. An address that sends is a
//! credential and lives on the person's computer; an address that is read is not, but a run must
//! not be turned into a request to this computer or its network, so only a public `https` host
//! passes.

use std::net::{Ipv4Addr, Ipv6Addr};

use url::{Host, Url};

/// Whether `text` is a public `https` address with no credentials in it: not this computer
/// (`localhost`, loopback), not an unspecified, link-local, private, shared or broadcast address,
/// written in any form the URL parser accepts (`0x7f.1` is `127.0.0.1`).
pub(crate) fn is_public_https(text: &str) -> bool {
    let Ok(url) = Url::parse(text) else {
        return false;
    };
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    match url.host() {
        Some(Host::Domain(domain)) => {
            let domain = domain.trim_end_matches('.').to_ascii_lowercase();
            !(domain.is_empty() || domain == "localhost" || domain.ends_with(".localhost"))
        }
        Some(Host::Ipv4(address)) => is_public_v4(address),
        Some(Host::Ipv6(address)) => is_public_v6(address),
        None => false,
    }
}

fn is_public_v4(address: Ipv4Addr) -> bool {
    let [first, second, ..] = address.octets();
    let shared = first == 100 && (64..128).contains(&second);
    !(address.is_loopback()
        || address.is_unspecified()
        || address.is_link_local()
        || address.is_private()
        || address.is_broadcast()
        || first == 0
        || shared)
}

fn is_public_v6(address: Ipv6Addr) -> bool {
    if let Some(v4) = address.to_ipv4_mapped() {
        return is_public_v4(v4);
    }
    let first = address.segments()[0];
    let unique_local = first & 0xfe00 == 0xfc00;
    let link_local = first & 0xffc0 == 0xfe80;
    !(address.is_loopback() || address.is_unspecified() || unique_local || link_local)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_fetch_reads_only_a_public_https_address() {
        for good in [
            "https://tickets.example.com/feed",
            "https://8.8.8.8/x",
            "https://[2001:4860:4860::8888]/",
        ] {
            assert!(is_public_https(good), "{good}");
        }
        for bad in [
            "http://tickets.example.com/feed",
            "ftp://example.com/x",
            "https://user:secret@example.com/",
            "https://token@example.com/",
            "https://localhost/",
            "https://api.localhost/",
            "https://127.0.0.1/",
            "https://0x7f.1/",
            "https://2130706433/",
            "https://0.0.0.0/",
            "https://169.254.169.254/latest/meta-data",
            "https://10.0.0.1/",
            "https://172.16.4.2/",
            "https://192.168.1.1/",
            "https://100.64.0.1/",
            "https://[::1]/",
            "https://[::]/",
            "https://[fe80::1]/",
            "https://[fd00::1]/",
            "https://[::ffff:127.0.0.1]/",
            "not an address",
        ] {
            assert!(!is_public_https(bad), "{bad}");
        }
    }
}
