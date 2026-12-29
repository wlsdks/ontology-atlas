//! Whether a server could start on a port now, told by trying to.

/// What came of the try.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PortState {
    Free,
    /// Something listens there, whoever runs it.
    Taken,
    /// The system lets this account try no port there, or no address of the ones a server takes.
    Unsure,
}

/// Binds `port` at the four addresses a development server takes, one after another, and lets each go at
/// once. It never listens, so nobody can connect and macOS asks the person nothing.
#[cfg(unix)]
pub fn state(port: u16) -> PortState {
    use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr};

    use rustix::io::Errno;

    if port == 0 {
        return PortState::Unsure;
    }
    let addresses: [SocketAddr; 4] = [
        (Ipv4Addr::LOCALHOST, port).into(),
        (Ipv4Addr::UNSPECIFIED, port).into(),
        (Ipv6Addr::LOCALHOST, port).into(),
        (Ipv6Addr::UNSPECIFIED, port).into(),
    ];
    let tries = addresses.map(binds);
    if tries.contains(&Err(Errno::ADDRINUSE)) {
        return PortState::Taken;
    }
    let is_without_ipv6 = |why: &Errno| matches!(*why, Errno::AFNOSUPPORT | Errno::ADDRNOTAVAIL);
    let has_ipv4 = tries.iter().take(2).all(Result::is_ok);
    let rest_is_fine = tries
        .iter()
        .all(|tried| tried.as_ref().err().is_none_or(is_without_ipv6));
    if has_ipv4 && rest_is_fine {
        PortState::Free
    } else {
        PortState::Unsure
    }
}

#[cfg(not(unix))]
pub fn state(_: u16) -> PortState {
    PortState::Unsure
}

#[cfg(unix)]
fn binds(address: std::net::SocketAddr) -> rustix::io::Result<()> {
    use rustix::net::{AddressFamily, SocketType, bind, socket, sockopt};

    let family = if address.is_ipv4() {
        AddressFamily::INET
    } else {
        AddressFamily::INET6
    };
    let socket = socket(family, SocketType::STREAM, None)?;
    // As servers do, or a port whose last visitor has just left reads as taken.
    sockopt::set_socket_reuseaddr(&socket, true)?;
    if address.is_ipv6() {
        sockopt::set_ipv6_v6only(&socket, true)?;
    }
    bind(&socket, &address)
}

#[cfg(all(test, unix))]
mod tests {
    use std::net::TcpListener;

    use super::*;

    /// At every address a server may choose, on a port the system picks for this test.
    #[test]
    fn a_port_is_taken_while_a_server_listens_and_free_once_it_ends() {
        for address in ["127.0.0.1:0", "0.0.0.0:0", "[::1]:0", "[::]:0"] {
            let server = TcpListener::bind(address).expect("a port");
            let port = server.local_addr().expect("bound").port();
            assert_eq!(state(port), PortState::Taken, "{address}");
            drop(server);
            assert_eq!(state(port), PortState::Free, "{address}");
        }
        assert_eq!(state(0), PortState::Unsure);
    }
}
