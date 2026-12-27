//! The helper "Atlas Hand". Atlas alone starts it and asks it; it decides nothing but what it refuses.
//!
//! `atlas-hand <socket>` connects to a socket Atlas listens on, looks who is there, says hello and
//! answers until nobody asks for a minute, the socket closes or it is told to end. On each of these ways
//! out it puts the windows it moved back first. `atlas-hand marks` draws the violet ring and pointer; the
//! helper starts that itself.
//!
//! What whoever starts it has to do:
//! - start it through LaunchServices by the path of the bundle, as a new instance that is not brought
//!   forward (`open -n -g <Atlas Hand.app> --args <socket>`), so that macOS holds it and not Atlas
//!   answerable. A child of Atlas would count as Atlas;
//! - accept one connection, take the socket's file away, and ask `SignedPeer::of` who it is, with
//!   `Side::Hand`; then ask `sent_this` after each read;
//! - write nothing before the hello has come, which it does within 10 s or not at all: this program
//!   ends when somebody spoke before it had looked who is there;
//! - see that `answerable_for(pid) == Some(pid)`, and otherwise end it;
//! - number each ask higher than the one before. One that is not ends the talk;
//! - ask something, a `permission` will do, more often than once a minute for as long as a call waits for
//!   a note: a helper nobody asks anything ends.
#![deny(unsafe_code)]

#[cfg(target_os = "macos")]
mod hands;
#[cfg(target_os = "macos")]
mod progress;
#[cfg(target_os = "macos")]
mod seen;
#[cfg(target_os = "macos")]
mod talk;

use std::process::ExitCode;

#[cfg(target_os = "macos")]
fn main() -> ExitCode {
    let mut words = std::env::args_os().skip(1);
    match (words.next(), words.next()) {
        (Some(word), None) if word == hands::MARKS => {
            quiet_hand::draw_marks(std::io::stdin());
            ExitCode::SUCCESS
        }
        (Some(socket), None) => match serve_atlas(socket.as_ref()) {
            Ok(()) => ExitCode::SUCCESS,
            Err(why) => {
                eprintln!("atlas-hand: {why}");
                ExitCode::FAILURE
            }
        },
        _ => {
            eprintln!("atlas-hand is started by Ontology Atlas");
            ExitCode::FAILURE
        }
    }
}

/// Atlas learns from macOS which process it has started. macOS tells it 0.3 s after a program has made
/// itself known like this, and 30 s after the start of one that never does.
#[cfg(target_os = "macos")]
fn tells_macos_it_has_started() {
    if let Some(main) = objc2::MainThreadMarker::new() {
        let _known = objc2_app_kit::NSApplication::sharedApplication(main);
    }
}

#[cfg(target_os = "macos")]
fn serve_atlas(socket: &std::path::Path) -> std::io::Result<()> {
    use std::io::{BufReader, Error, ErrorKind, Read as _};
    use std::os::unix::net::UnixStream;
    use std::sync::Arc;

    use machine_calls::signed_by::{Side, SignedPeer};

    tells_macos_it_has_started();
    let stream = UnixStream::connect(socket)?;
    let refused = || Error::new(ErrorKind::PermissionDenied, "not asked by this Atlas");
    let atlas = SignedPeer::of(&stream, Side::Atlas).map_err(|_| refused())?;
    // Whatever is here already may have been left by a program that became Atlas afterwards.
    stream.set_nonblocking(true)?;
    let nothing_yet = (&stream).read(&mut [0]);
    if !nothing_yet.is_err_and(|error| error.kind() == ErrorKind::WouldBlock) {
        return Err(refused());
    }
    stream.set_nonblocking(false)?;

    let progress = Arc::new(progress::Progress::default());
    let (input, looked_at) = (BufReader::new(stream.try_clone()?), stream.try_clone()?);
    let mut talk = talk::Talk::begin(input, stream, Arc::clone(&progress), move || {
        atlas.sent_this(&looked_at)
    })?;
    talk.ends_on_a_signal()?;
    talk.answer_all(&mut hands::Hands::new(progress.flags()), talk::RESTS_AFTER)
}

#[cfg(not(target_os = "macos"))]
fn main() -> ExitCode {
    eprintln!("atlas-hand is for macOS");
    ExitCode::FAILURE
}
