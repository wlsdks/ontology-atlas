//! Whether the program at the other end of a socket is the other half of this Atlas: Atlas Hand asks it
//! of Atlas and Atlas of Atlas Hand, and so do Atlas and the program that holds its terminals while it is
//! closed, by this one function in every build.
//!
//! The other half has the signing certificate this program has, the identifier of its side, and the
//! hardened runtime. A program without a certificate, signed ad hoc or not at all, has nobody it can
//! know so, and is served by nobody. No path and no process id is asked.

use std::os::fd::AsFd;

use crate::macos::code_signature::{CodeSignature, own_signature, signature_of};
use crate::macos::peer_token::{AuditToken, peer_token};

/// The identifier Atlas is signed with. A walk or a trial names its own as it is built.
pub const ATLAS: &str = match option_env!("ATLAS_APP_IDENTIFIER") {
    Some(named) => named,
    None => "dev.jinan.ontology-atlas",
};

/// What the name of the group ends in; `scripts/lib/macos-artifact/hand-signing.mjs` signs with the same.
const OF_THE_CHOICES: &str = ".hand-choices";

/// What the program is signed as that answers agents, and holds their terminals while Atlas is closed.
const HOLDER: &str = "ontology-atlas-mcp";

/// The programs that talk to each other.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Atlas,
    /// Its identifier is Atlas's with `.hand` behind it.
    Hand,
    Holder,
}

impl Side {
    fn is_named(self, identifier: &str) -> bool {
        match self {
            Self::Atlas => identifier == ATLAS,
            Self::Hand => identifier.strip_suffix(".hand") == Some(ATLAS),
            Self::Holder => identifier == HOLDER,
        }
    }
}

/// Where this program may keep what only a program of the same signer may change.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum OwnGroup {
    /// The group of the data protection keychain its signature lets it into.
    Named(String),
    /// It is known to be signed without any.
    Without,
    /// Its signature or its entitlements cannot be read, or they name another group.
    NotTold,
}

/// Of the running program itself: no file, variable or argument is asked, so nobody who starts it can say
/// otherwise.
pub fn own_group() -> OwnGroup {
    own_signature().map_or(OwnGroup::NotTold, |own| group_of(&own))
}

/// The one group that carries the signer's team and Atlas's name. A program that is let into any other one was
/// signed for something else than either kind of Atlas, so it is not taken for one without a group.
fn group_of(own: &CodeSignature) -> OwnGroup {
    let Some(groups) = &own.keychain_groups else {
        return OwnGroup::NotTold;
    };
    if groups.is_empty() {
        return OwnGroup::Without;
    }
    let team = own.team.as_deref();
    let ours = team
        .filter(|team| !team.is_empty() && Side::Atlas.is_named(&own.identifier))
        .map(|team| format!("{team}.{ATLAS}{OF_THE_CHOICES}"));
    ours.filter(|ours| groups.contains(ours))
        .map_or(OwnGroup::NotTold, OwnGroup::Named)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NotServed {
    /// This program has no certificate of its own.
    OwnSignature,
    /// The other one is gone, or is signed otherwise.
    Stranger,
}

/// Whether this program can be known to its other half at all. Without it the real helper serves
/// nobody, so there is no use in starting it.
pub fn is_signed_for_the_hand() -> bool {
    own_signature().is_some_and(|own| own.certificate.is_some() && own.is_closed_to_others)
}

/// What macOS says of this program itself. One that outlives its file, as over an update of Atlas, reads it as it
/// starts and goes by that.
#[derive(Debug)]
pub struct OwnSignature(CodeSignature);

impl OwnSignature {
    /// `None` where it cannot be read, which says nothing of whether there is a certificate.
    pub fn read() -> Option<Self> {
        own_signature().map(Self)
    }

    pub const fn has_a_certificate(&self) -> bool {
        self.0.certificate.is_some()
    }

    /// As [`SignedPeer::of`].
    ///
    /// # Errors
    /// As there.
    pub fn knows(&self, socket: &impl AsFd, side: Side) -> Result<SignedPeer, NotServed> {
        let token = peer_token(socket.as_fd()).ok_or(NotServed::Stranger)?;
        // A signature is read after the token, so it is that program's or, if it has gone, none.
        let its = signature_of(token).ok_or(NotServed::Stranger)?;
        judge(&self.0, &its, side).map(|()| SignedPeer(token))
    }
}

/// A program that was found to be the other half.
///
/// A socket can be handed on: a stranger may write to it and then start the real Atlas with it, so that
/// macOS names Atlas for bytes Atlas never wrote. Two rules close that. Whoever serves takes nothing
/// that was sent before [`SignedPeer::of`] answered, and asks [`SignedPeer::sent_this`] after each read.
#[derive(Debug)]
pub struct SignedPeer(AuditToken);

impl SignedPeer {
    /// # Errors
    /// The other end is not `side` of this same Atlas, and nothing may be told or done.
    pub fn of(socket: &impl AsFd, side: Side) -> Result<Self, NotServed> {
        let own = OwnSignature::read().ok_or(NotServed::OwnSignature)?;
        own.knows(socket, side)
    }

    /// Whether what was just read came from this program and from none it shares the socket with.
    pub fn sent_this(&self, socket: &impl AsFd) -> bool {
        peer_token(socket.as_fd()) == Some(self.0)
    }

    pub const fn pid(&self) -> u32 {
        self.0.pid()
    }
}

fn judge(own: &CodeSignature, its: &CodeSignature, side: Side) -> Result<(), NotServed> {
    let Some(certificate) = &own.certificate else {
        return Err(NotServed::OwnSignature);
    };
    let is_other_half = its.certificate.as_ref() == Some(certificate)
        && its.is_closed_to_others
        && side.is_named(&its.identifier);
    is_other_half.then_some(()).ok_or(NotServed::Stranger)
}

#[cfg(test)]
mod tests {
    use std::io::Read as _;
    use std::os::fd::OwnedFd;
    use std::os::unix::net::{UnixListener, UnixStream};
    use std::process::{Command, Stdio};

    use super::*;

    fn signed(identifier: &str, certificate: Option<&[u8]>) -> CodeSignature {
        CodeSignature {
            identifier: identifier.to_owned(),
            certificate: certificate.map(<[u8]>::to_vec),
            team: None,
            keychain_groups: Some(Vec::new()),
            is_closed_to_others: true,
        }
    }

    #[test]
    fn only_the_same_certificate_with_the_right_name_is_the_other_half() {
        let atlas = signed("dev.jinan.ontology-atlas", Some(b"ours"));
        let hand = signed("dev.jinan.ontology-atlas.hand", Some(b"ours"));
        assert_eq!(judge(&atlas, &hand, Side::Hand), Ok(()));
        assert_eq!(judge(&hand, &atlas, Side::Atlas), Ok(()));

        let holder = signed(HOLDER, Some(b"ours"));
        assert_eq!(judge(&atlas, &holder, Side::Holder), Ok(()));
        assert_eq!(judge(&holder, &atlas, Side::Atlas), Ok(()));

        let stranger = Err(NotServed::Stranger);
        assert_eq!(judge(&atlas, &hand, Side::Holder), stranger);
        assert_eq!(judge(&hand, &holder, Side::Atlas), stranger);
        assert_eq!(judge(&hand, &hand, Side::Atlas), stranger);
        assert_eq!(judge(&atlas, &atlas, Side::Hand), stranger);
        for name in ["dev.jinan.ontology-atlas.walk", "dev.jinan.other.hand", ""] {
            let named = signed(name, Some(b"ours"));
            assert_eq!(judge(&hand, &named, Side::Atlas), stranger, "{name}");
            assert_eq!(judge(&atlas, &named, Side::Hand), stranger, "{name}");
        }
        for certificate in [None, Some(&b"theirs"[..])] {
            let other = signed("dev.jinan.ontology-atlas", certificate);
            assert_eq!(judge(&hand, &other, Side::Atlas), stranger);
        }
        let open = CodeSignature {
            is_closed_to_others: false,
            ..atlas
        };
        assert_eq!(judge(&hand, &open, Side::Atlas), stranger);
    }

    #[test]
    fn only_the_group_of_its_own_team_and_name_is_atlass() {
        let of = |identifier: &str, team: Option<&str>, groups: &[&str]| {
            group_of(&CodeSignature {
                team: team.map(str::to_owned),
                keychain_groups: Some(groups.iter().map(|&group| group.to_owned()).collect()),
                ..signed(identifier, Some(b"ours"))
            })
        };
        let ours = "TEAM123456.dev.jinan.ontology-atlas.hand-choices";
        let team = Some("TEAM123456");
        assert_eq!(
            of(ATLAS, team, &["TEAM123456.other", ours]),
            OwnGroup::Named(ours.into())
        );
        assert_eq!(of(ATLAS, team, &[]), OwnGroup::Without);
        for groups in [
            &["TEAM123456.dev.jinan.ontology-atlas"],
            &["TEAM123456.*"],
            &["ANOTHER123.dev.jinan.ontology-atlas.hand-choices"],
        ] {
            assert_eq!(of(ATLAS, team, groups), OwnGroup::NotTold, "{groups:?}");
        }
        assert_eq!(of(ATLAS, None, &[ours]), OwnGroup::NotTold);
        assert_eq!(of("dev.jinan.other", team, &[ours]), OwnGroup::NotTold);
        let unreadable = CodeSignature {
            keychain_groups: None,
            ..signed(ATLAS, Some(b"ours"))
        };
        assert_eq!(group_of(&unreadable), OwnGroup::NotTold);
        // This test's own program is signed by its linker alone.
        assert_eq!(own_group(), OwnGroup::Without);
    }

    #[test]
    fn two_programs_without_a_certificate_are_not_each_others_half() {
        let hand = signed("dev.jinan.ontology-atlas.hand", None);
        let atlas = signed("dev.jinan.ontology-atlas", None);
        assert_eq!(
            judge(&hand, &atlas, Side::Atlas),
            Err(NotServed::OwnSignature)
        );
    }

    /// This test is signed ad hoc by its linker, which is what a local build without a certificate is.
    #[test]
    fn a_program_signed_ad_hoc_is_served_by_nobody() {
        let own = own_signature().expect("a program macOS runs is signed");
        assert_eq!(own.certificate, None);
        assert!(!is_signed_for_the_hand());
        let (here, _there) = UnixStream::pair().expect("a pair");
        for side in [Side::Atlas, Side::Hand] {
            assert_eq!(
                SignedPeer::of(&here, side).err(),
                Some(NotServed::OwnSignature)
            );
        }
    }

    /// A program of macOS stands in for one with a certificate.
    #[test]
    fn a_running_program_is_read_by_the_token_of_its_socket() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let place = folder.path().join("s");
        let listener = UnixListener::bind(&place).expect("a socket");
        let mut nc = Command::new("/usr/bin/nc")
            .arg("-U")
            .arg(&place)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .expect("nc");
        let (socket, _) = listener.accept().expect("nc connects");
        let token = peer_token(socket.as_fd()).expect("its token");
        assert_eq!(token.pid(), nc.id());
        let its = signature_of(token).expect("its signature");
        assert_eq!(its.identifier, "com.apple.nc");
        assert!(its.certificate.is_some_and(|one| one.len() > 100));
        nc.kill().expect("ends");
        nc.wait().expect("ended");
        assert_eq!(signature_of(token), None);
    }

    #[test]
    fn a_line_another_program_wrote_into_the_socket_is_not_the_peers() {
        let (mut here, there) = UnixStream::pair().expect("a pair");
        let peer = SignedPeer(peer_token(here.as_fd()).expect("this test"));
        assert_eq!(peer.pid(), std::process::id());
        assert!(peer.sent_this(&here));

        let shared = there.try_clone().expect("the same socket");
        let mut echo = Command::new("/bin/echo")
            .arg("press")
            .stdout(Stdio::from(OwnedFd::from(shared)))
            .spawn()
            .expect("echo");
        let mut read = [0; 6];
        here.read_exact(&mut read).expect("the line");
        assert_eq!(&read, b"press\n");
        assert!(!peer.sent_this(&here));
        echo.wait().expect("ended");
        assert!(!peer.sent_this(&here));
    }
}
